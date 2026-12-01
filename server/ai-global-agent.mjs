import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { callGlmCompletion } from './lib/store-pipeline.mjs';
import { parseStrictJsonFromLlm } from '../shared/store-brief/store-brief-schema.mjs';
import { getCreditBalance, debitCredits, refundCredits } from './access-and-checkout.mjs';
import { DEFAULT_SOFIA_BRAIN } from './whatsapp/brain-defaults.mjs';
import { normalizeBrainConfig } from './whatsapp/normalize-brain.mjs';
import { buildGlobalAiSystemPrompt } from '../shared/global-ai-actions.mjs';

function cleanStr(v, max = 200) {
  return String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
}

function normText(v) {
  return String(v || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function buildStoreReadinessReport(profile = {}, brain = {}) {
  const products = Array.isArray(profile?.catalog?.products) ? profile.catalog.products.filter((p) => p && p.active !== false) : [];
  const missingPhotos = products.filter((p) => !String(p.imageUrl || '').trim()).length;
  const hasPix = Boolean(String(profile?.payment?.pixKey || '').trim());
  const hasWhatsapp = Boolean(String(profile?.whatsapp?.phoneE164 || '').trim());
  const isPublished = Boolean(profile?.publishedStore?.published);
  const issues = [];
  if (products.length === 0) issues.push('Nenhum produto ativo no catálogo');
  if (missingPhotos > 0) issues.push(`${missingPhotos} produto(s) sem foto na vitrine`);
  if (!hasPix) issues.push('Chave Pix ainda não configurada');
  if (!hasWhatsapp) issues.push('WhatsApp da loja não informado');
  if (!isPublished) issues.push('Vitrine ainda não publicada');
  const antiBanStatus = brain?.antiBan?.enabled !== false ? 'Anti-Ban ativo' : 'Anti-Ban desligado';
  if (issues.length === 0) {
    return `Diagnóstico 100% pronto: ${products.length} item(ns) com foto, Pix configurado, vitrine publicada e ${antiBanStatus}.`;
  }
  return `Diagnóstico (${products.length} item(ns) ativos · ${antiBanStatus}): pendências encontradas -> ${issues.join('; ')}.`;
}

/**
 * Executa scripts instantâneos de UI, navegação e diagnóstico local sem gastar chamadas LLM.
 */
function matchInstantScriptCommand(prompt, profile, brain) {
  const n = normText(prompt);
  if (!n) return null;

  if (/(diagnostico|auditoria|check|como esta minha loja|o que falta)/.test(n) && n.length < 120) {
    return {
      assistantMessage: buildStoreReadinessReport(profile, brain),
      actions: [{ type: 'audit_store_readiness' }],
    };
  }
  if (/^(?:mudar|alterar|alternar|trocar|colocar|ativar).*(?:tema|modo)\s*(escuro|dark|claro|light)?/.test(n) || /^modo\s+(escuro|claro)/.test(n)) {
    const theme = /(escuro|dark)/.test(n) && !/(claro|light)/.test(n) ? 'dark' : /(claro|light)/.test(n) && !/(escuro|dark)/.test(n) ? 'light' : 'toggle';
    return {
      assistantMessage: theme === 'dark' ? 'Tema alterado para modo Escuro.' : theme === 'light' ? 'Tema alterado para modo Claro.' : 'Tema claro/escuro alternado.',
      actions: [{ type: 'toggle_theme', theme }],
    };
  }
  if (/abrir.*(?:previa|vitrine)|ver vitrine/.test(n) && n.length < 80) {
    return {
      assistantMessage: 'Abrindo a prévia da sua vitrine agora.',
      actions: [{ type: 'open_preview' }],
    };
  }
  if (/copiar.*link|link publico/.test(n) && n.length < 80) {
    return {
      assistantMessage: 'Link público da vitrine copiado!',
      actions: [{ type: 'copy_store_link' }],
    };
  }
  if (/(baixar|exportar).*\.?zip/.test(n) && n.length < 90) {
    return {
      assistantMessage: 'Iniciando geração e download do pacote .ZIP público da sua loja.',
      actions: [{ type: 'trigger_zip_download' }],
    };
  }
  if (/abrir.*(?:simulador|anti-?ban|antiban|cerebro|fila humana|biblioteca|mensagens rapidas|conexao)/.test(n) && n.length < 90) {
    const modalId = /anti-?ban|antiban/.test(n)
      ? 'antiban'
      : /cerebro|instru/.test(n)
        ? 'brain'
        : /fila/.test(n)
          ? 'human_queue'
          : /biblioteca|arquivo|rapidas|fluxo/.test(n)
            ? 'docs'
            : /conexao|qr|status/.test(n)
                ? 'connection'
                : 'simulator';
    return {
      assistantMessage: `Abrindo o painel ${modalId} na pílula do WhatsApp.`,
      actions: [{ type: 'open_whatsapp_tool', modalId }],
    };
  }
  if (/^(?:ir para|abrir)\s+(?:a\s+)?(?:aba\s+|tela\s+)?(?:de\s+)?(whatsapp|minha loja|loja|ajustes|configuracoes)$/.test(n)) {
    const tab = /whatsapp/.test(n) ? 'whatsapp' : /ajustes|configuracoes/.test(n) ? 'settings' : 'store';
    return {
      assistantMessage: `Navegando para ${tab === 'whatsapp' ? 'WhatsApp' : tab === 'settings' ? 'Ajustes' : 'Minha Loja'}.`,
      actions: [{ type: 'navigate_tab', tab }],
    };
  }
  return null;
}

const MUTATION_ACTION_TYPES = new Set([
  'upsert_catalog_item',
  'delete_catalog_item',
  'bulk_update_prices',
  'upsert_coupon',
  'update_store_settings',
  'create_store_page',
  'update_whatsapp_brain',
  'update_whatsapp_antiban',
]);

export async function handleGlobalAiRoutes(req, res, ctx) {
  const url = new URL(req.url, 'http://127.0.0.1');
  if (url.pathname !== '/api/ai/global-command') return false;
  if (req.method !== 'POST') throw new ctx.ApiError(405, 'Método indisponível.');

  const { user, directory, readJson, send, ApiError, loadProfileState, saveProfileState, readJsonFile, atomicWriteJson } = ctx;
  const body = await readJson(req, 2 * 1024 * 1024);
  const prompt = cleanStr(body?.prompt, 1200);
  const activeTab = cleanStr(body?.activeTab || 'store', 40);
  const attachments = Array.isArray(body?.attachments)
    ? body.attachments.slice(0, 4).map((a) => ({
        name: cleanStr(a?.name || 'anexo', 80),
        textSnippet: cleanStr(a?.textSnippet || '', 1200),
      }))
    : [];
  if (!prompt && attachments.length === 0) throw new ApiError(400, 'Digite o comando ou dúvida para a IA.');

  const snap = await loadProfileState(user, directory);
  const profile = snap?.current?.data || {};
  const brainPath = path.join(directory, 'sofia_brain.json');
  const currentBrain = normalizeBrainConfig(await readJsonFile(brainPath, DEFAULT_SOFIA_BRAIN));

  const catalogSummary = (profile?.catalog?.products || []).slice(0, 15).map((p) => ({
    id: p.id,
    sku: p.sku,
    name: p.name,
    category: p.category,
    priceCents: p.priceCents,
    stockQty: p.stockQty ?? p.stock ?? 0,
  }));

  const instant = attachments.length === 0 ? matchInstantScriptCommand(prompt, profile, currentBrain) : null;
  let assistantMessage = instant?.assistantMessage || '';
  let actions = instant?.actions || [];
  let modelError = '';

  if (!instant) {
    let glm;
    try {
      const response = await callGlmCompletion({
        systemPrompt: buildGlobalAiSystemPrompt(),
        stage: 'global_ai',
        userId: user?.id,
        userContent: JSON.stringify({
        storeContextRevision: snap?.current?.revision || 0,
        storeName: profile?.business?.name || '',
        segment: profile?.business?.segment || '',
        address: profile?.business?.address || '',
        hours: profile?.business?.hours || '',
        whatsapp: profile?.whatsapp?.phoneE164 || '',
        pixKey: profile?.payment?.pixKey || '',
        catalogCount: (profile?.catalog?.products || []).filter((item) => item?.active !== false).length,
        catalog: (profile?.catalog?.products || []).filter((item) => item?.active !== false).map((item) => ({
          sku: item.sku, name: item.name, category: item.category, description: item.description,
          priceCents: item.priceCents, stock: item.trackStock ? item.stock : null,
          photoRef: /^https?:\/\//.test(String(item.imageUrl || '')) ? item.imageUrl : null,
        })),
        activeTab,
        antiBan: currentBrain.antiBan,
        replyAudioOnVoice: currentBrain.replyAudioOnVoice,
        extraPages: Array.isArray(profile?.extraPages) ? profile.extraPages.map((pg) => pg.title || pg.slug) : [],
        attachments,
        userCommand: prompt || 'Analise o arquivo anexo e sugira ou execute a melhor ação.',
        }),
        maxTokens: 1200,
        enableThinking: false,
        timeoutMs: 24000,
      });
      await atomicWriteJson(path.join(directory, 'global-ai-last-usage.json'), {
        at: new Date().toISOString(), stage: 'global_ai', provider: response.provider, model: response.model,
        storeContextRevision: snap?.current?.revision || 0, usage: response.usageSummary, elapsedMs: response.elapsedMs,
      });
      glm = { ok: true, data: parseStrictJsonFromLlm(response.content) };
    } catch (error) {
      modelError = String(error?.message || '');
      glm = { ok: false, data: null };
    }

    if (!glm.ok || !glm.data || typeof glm.data !== 'object') {
      if (modelError.includes('DEEPSEEK_API_KEY')) {
        assistantMessage = 'Configure DEEPSEEK_API_KEY para usar a IA configurada nesta etapa.';
        actions = [];
      } else {
      const storeName = cleanStr(profile?.business?.name || 'sua loja', 60);
      const totalItems = Array.isArray(profile?.catalog?.products) ? profile.catalog.products.length : 0;
      assistantMessage =
        `Resumo rápido de ${storeName} (modo contingência local · 0 cr): ` +
        `você possui ${totalItems} item(ns) no catálogo${profile?.whatsapp?.phoneE164 ? ` e WhatsApp ${profile.whatsapp.phoneE164}` : ''}. ` +
        `Você pode editar itens direto em Minha Loja ou reenviar seu comando em instantes.`;
      actions = [];
      }
    } else {
      assistantMessage = cleanStr(glm.data.assistantMessage || 'Comando processado com sucesso.', 900);
      actions = Array.isArray(glm.data.actions) ? glm.data.actions.slice(0, 12) : [];
    }
  }

  const mutatesPersistedData = actions.some((a) => MUTATION_ACTION_TYPES.has(String(a?.type || '')));
  const debitAmount = mutatesPersistedData ? 0.5 : 0;

  let debitRef = null;
  let balanceAfter = undefined;
  if (debitAmount > 0) {
    const bal = await getCreditBalance({ user, bearer: user?.bearer, directory, readJsonFile });
    if (bal < debitAmount) {
      return send(res, 402, {
        ok: false,
        status: 402,
        error: 'CREDITS_INSUFFICIENT',
        message: `Saldo insuficiente (${bal} cr disponíveis, necessário ${debitAmount} cr).`,
        balance: bal,
        required: debitAmount,
      });
    }
    const debited = await debitCredits({
      user,
      bearer: user?.bearer,
      directory,
      action: 'patch_micro',
      amount: debitAmount,
      metadata: { source: 'global_ai_agent', prompt: prompt.slice(0, 80) },
      readJsonFile,
      atomicWriteJson,
    });
    if (!debited?.ok) {
      return send(res, 402, { ok: false, error: debited?.error || 'CREDITS_INSUFFICIENT', balance: bal, required: debitAmount });
    }
    debitRef = debited.entry?.id || null;
    balanceAfter = debited.balanceAfter;
  }

  const clientEvents = [];
  const stepsExecuted = [];
  let profileUpdated = false;
  let brainUpdated = false;

  try {
    let nextProfile = JSON.parse(JSON.stringify(profile));
    let nextBrain = JSON.parse(JSON.stringify(currentBrain));

    for (const act of actions) {
      const t = String(act?.type || '');
      if (t === 'fill_onboarding') {
        const products = Array.isArray(act.products)
          ? act.products.slice(0, 12).map((p, idx) => ({
              id: `ai_onb_${Date.now().toString(36)}_${idx}`,
              sku: `IA-${String(idx + 1).padStart(3, '0')}`,
              name: cleanStr(p?.name || `Item ${idx + 1}`, 80),
              category: cleanStr(p?.category || 'Geral', 48),
              description: cleanStr(p?.description || '', 220),
              priceCents: Math.max(0, Math.round(Number(p?.priceCents || 0))),
              variation: 'Padrão',
              stock: 15,
              stockQty: 15,
              trackStock: true,
              active: true,
              approvedAsset: false,
              itemType: 'produto_fisico',
            }))
          : undefined;
        clientEvents.push({
          type: 'onboarding-fill',
          payload: {
            ...(act.businessName ? { businessName: cleanStr(act.businessName, 90) } : {}),
            ...(act.description ? { description: cleanStr(act.description, 420) } : {}),
            ...(act.goalText ? { goalText: cleanStr(act.goalText, 240) } : {}),
            ...(act.address ? { address: cleanStr(act.address, 220) } : {}),
            ...(act.whatsapp ? { whatsapp: cleanStr(act.whatsapp, 32) } : {}),
            ...(act.pixKey !== undefined ? { pixKey: cleanStr(act.pixKey, 120) } : {}),
            ...(products ? { products } : {}),
          },
        });
        stepsExecuted.push('Campos do Onboarding preenchidos');
      } else if (t === 'upsert_catalog_item') {
        const itemName = cleanStr(act.name, 80);
        if (itemName) {
          nextProfile.catalog = nextProfile.catalog || { products: [] };
          const list = Array.isArray(nextProfile.catalog.products) ? [...nextProfile.catalog.products] : [];
          const existingIdx = list.findIndex((p) => String(p?.name || '').toLowerCase() === itemName.toLowerCase());
          const newProd = {
            id: existingIdx >= 0 ? list[existingIdx].id : `prod_${randomUUID().slice(0, 8)}`,
            sku: existingIdx >= 0 ? list[existingIdx].sku : `SKU-${Date.now().toString(36).toUpperCase().slice(-4)}`,
            name: itemName,
            category: cleanStr(act.category || list[existingIdx]?.category || 'Geral', 48),
            description: cleanStr(act.description || list[existingIdx]?.description || `${itemName} disponível pelo WhatsApp.`, 240),
            priceCents: Number.isFinite(Number(act.priceCents)) ? Math.max(0, Math.round(Number(act.priceCents))) : Number(list[existingIdx]?.priceCents || 0),
            variation: existingIdx >= 0 ? list[existingIdx].variation || 'Padrão' : 'Padrão',
            stock: Number.isFinite(Number(act.stockQty)) ? Math.max(0, Math.round(Number(act.stockQty))) : Number(list[existingIdx]?.stockQty ?? 10),
            stockQty: Number.isFinite(Number(act.stockQty)) ? Math.max(0, Math.round(Number(act.stockQty))) : Number(list[existingIdx]?.stockQty ?? 10),
            trackStock: true,
            active: true,
            imageUrl: existingIdx >= 0 ? list[existingIdx].imageUrl || '' : '',
            updatedAt: new Date().toISOString(),
          };
          if (existingIdx >= 0) list[existingIdx] = newProd;
          else list.unshift(newProd);
          nextProfile.catalog.products = list;
          profileUpdated = true;
          stepsExecuted.push(`Item "${itemName}" atualizado no catálogo`);
        }
      } else if (t === 'delete_catalog_item') {
        const target = normText(act.nameOrSku || act.name || '');
        if (target && Array.isArray(nextProfile?.catalog?.products)) {
          const before = nextProfile.catalog.products.length;
          nextProfile.catalog.products = nextProfile.catalog.products.filter(
            (p) => !normText(p?.name).includes(target) && normText(p?.sku) !== target,
          );
          const removed = before - nextProfile.catalog.products.length;
          if (removed > 0) {
            profileUpdated = true;
            stepsExecuted.push(`Removido(s) ${removed} item(ns) do catálogo`);
          }
        }
      } else if (t === 'bulk_update_prices') {
        const deltaPct = Math.max(-80, Math.min(200, Number(act.percentDelta || 0)));
        const catFilter = normText(act.categoryFilter || '');
        if (deltaPct !== 0 && Array.isArray(nextProfile?.catalog?.products)) {
          let changed = 0;
          nextProfile.catalog.products = nextProfile.catalog.products.map((p) => {
            if (!p || (catFilter && !normText(p.category).includes(catFilter))) return p;
            const prev = Number(p.priceCents || 0);
            if (prev <= 0) return p;
            changed += 1;
            return { ...p, priceCents: Math.max(100, Math.round(prev * (1 + deltaPct / 100))), updatedAt: new Date().toISOString() };
          });
          if (changed > 0) {
            profileUpdated = true;
            stepsExecuted.push(`Preços ajustados em ${deltaPct > 0 ? `+${deltaPct}%` : `${deltaPct}%`} (${changed} itens)`);
          }
        }
      } else if (t === 'upsert_coupon') {
        const code = cleanStr(act.code, 24).toUpperCase().replace(/[^A-Z0-9_-]/g, '');
        const pct = Math.max(1, Math.min(80, Math.round(Number(act.discountPercent || 10))));
        if (code) {
          nextProfile.payment = nextProfile.payment || {};
          const prevCoupons = Array.isArray(nextProfile.payment.coupons) ? [...nextProfile.payment.coupons] : [];
          const idx = prevCoupons.findIndex((c) => String(c?.code || '').toUpperCase() === code);
          const couponObj = { code, discountPercent: pct, active: act.active !== false };
          if (idx >= 0) prevCoupons[idx] = couponObj;
          else prevCoupons.unshift(couponObj);
          nextProfile.payment.coupons = prevCoupons.slice(0, 20);
          profileUpdated = true;
          stepsExecuted.push(`Cupom ${code} (${pct}% OFF) ativado`);
        }
      } else if (t === 'update_store_settings') {
        nextProfile.business = nextProfile.business || {};
        nextProfile.payment = nextProfile.payment || {};
        if (act.name) nextProfile.business.name = cleanStr(act.name, 90);
        if (act.description) nextProfile.business.description = cleanStr(act.description, 420);
        if (act.address) nextProfile.business.address = cleanStr(act.address, 220);
        if (act.hours) nextProfile.business.hours = cleanStr(act.hours, 120);
        if (act.pixKey !== undefined) nextProfile.payment.pixKey = cleanStr(act.pixKey, 120);
        profileUpdated = true;
        stepsExecuted.push('Configurações da loja e Pix salvas');
      } else if (t === 'create_store_page') {
        const title = cleanStr(act.title, 48);
        if (title) {
          const slug = cleanStr(act.slug || normText(title).replace(/[^a-z0-9]+/g, '-'), 40) || 'nova-tela';
          const prevExtra = Array.isArray(nextProfile.extraPages) ? [...nextProfile.extraPages] : [];
          if (!prevExtra.some((pg) => String(pg?.slug || '').toLowerCase() === slug.toLowerCase())) {
            prevExtra.push({
              slug,
              title,
              description: cleanStr(act.description || `Página ${title} da vitrine`, 200),
              campaignTheme: cleanStr(act.campaignTheme || '', 80),
            });
            nextProfile.extraPages = prevExtra.slice(0, 12);
            profileUpdated = true;
            stepsExecuted.push(`Página "${title}" adicionada à vitrine`);
          }
        }
      } else if (t === 'update_whatsapp_brain') {
        if (typeof act.enabled === 'boolean') nextBrain.enabled = act.enabled;
        if (typeof act.systemPrompt === 'string' && act.systemPrompt.trim()) nextBrain.systemPrompt = cleanStr(act.systemPrompt, 900);
        if (typeof act.replyAudioOnVoice === 'boolean') nextBrain.replyAudioOnVoice = act.replyAudioOnVoice;
        if (typeof act.safeTestMode === 'boolean') nextBrain.safeTestMode = act.safeTestMode;
        if (['sugestao', 'misto', 'autonomo'].includes(String(act.autonomyMode || ''))) nextBrain.autonomyMode = act.autonomyMode;
        brainUpdated = true;
        stepsExecuted.push('Cérebro IA & Voz do WhatsApp atualizado');
      } else if (t === 'update_whatsapp_antiban') {
        nextBrain.antiBan = {
          ...(nextBrain.antiBan || {}),
          ...(typeof act.enabled === 'boolean' ? { enabled: act.enabled } : {}),
          ...(act.maxRepliesPer15s ? { maxRepliesPer15s: Math.max(1, Math.min(8, Number(act.maxRepliesPer15s))) } : {}),
          ...(act.maxRepliesPerMinute ? { maxRepliesPerMinute: Math.max(3, Math.min(25, Number(act.maxRepliesPerMinute))) } : {}),
          ...(act.minReadDelayMs ? { minReadDelayMs: Math.max(500, Math.min(6000, Number(act.minReadDelayMs))) } : {}),
          ...(act.maxReadDelayMs ? { maxReadDelayMs: Math.max(1500, Math.min(9000, Number(act.maxReadDelayMs))) } : {}),
          ...(act.maxBubbles ? { maxBubbles: Math.max(1, Math.min(3, Number(act.maxBubbles))) } : {}),
        };
        brainUpdated = true;
        stepsExecuted.push('Parâmetros Anti-Ban atualizados');
      } else if (t === 'navigate_tab') {
        const tab = cleanStr(act.tab, 24);
        if (['store', 'whatsapp', 'settings'].includes(tab)) {
          clientEvents.push({ type: 'navigate-tab', tab });
          stepsExecuted.push(`Navegou para ${tab}`);
        }
      } else if (t === 'open_whatsapp_tool') {
        const modalId = cleanStr(act.modalId || 'simulator', 32);
        clientEvents.push({ type: 'open-whatsapp-tool', modalId });
        stepsExecuted.push(`Aberto modal "${modalId}" no WhatsApp`);
      } else if (t === 'open_preview') {
        clientEvents.push({ type: 'open-preview' });
        stepsExecuted.push('Prévia da vitrine aberta');
      } else if (t === 'copy_store_link') {
        clientEvents.push({ type: 'copy-store-link' });
        stepsExecuted.push('Link público copiado');
      } else if (t === 'trigger_zip_download') {
        clientEvents.push({ type: 'trigger-zip-download' });
        stepsExecuted.push('Exportação .ZIP iniciada');
      } else if (t === 'toggle_theme') {
        clientEvents.push({ type: 'toggle-theme', theme: cleanStr(act.theme || 'toggle', 16) });
        stepsExecuted.push('Tema do aplicativo atualizado');
      } else if (t === 'open_support') {
        clientEvents.push({ type: 'open-support' });
        stepsExecuted.push('Painel de suporte aberto');
      } else if (t === 'audit_store_readiness') {
        stepsExecuted.push('Auditoria local da loja concluída');
      }
    }

    if (profileUpdated) {
      await saveProfileState(user, directory, nextProfile, { source: 'global_ai_agent' });
      clientEvents.push({ type: 'refresh-profile' });
    }
    if (brainUpdated) {
      await atomicWriteJson(brainPath, normalizeBrainConfig(nextBrain));
      clientEvents.push({ type: 'refresh-profile' });
    }
  } catch (err) {
    if (debitAmount > 0 && debitRef) {
      await refundCredits({
        user,
        directory,
        action: 'patch_micro',
        amount: debitAmount,
        metadata: { reason: 'global_ai_exec_error', referenceId: debitRef },
        readJsonFile,
        atomicWriteJson,
      }).catch(() => null);
    }
    throw err;
  }

  return send(res, 200, {
    ok: true,
    assistantMessage: assistantMessage || 'Comando executado com sucesso!',
    debited: debitAmount,
    balanceAfter,
    stepsExecuted,
    clientEvents,
  });
}
