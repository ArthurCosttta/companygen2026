import { createHash } from 'node:crypto';
import { getActivePrompt, getActivePromptDescriptor, getStageModelConfig } from './prompt-registry.mjs';
import { resolveAiProvider } from './ai-provider-registry.mjs';
import { summarizeLlmUsage } from './llm-usage.mjs';
import { inspectEditorialHtmlQuality, repairEditorialHeroReadability, embedEditorialBrandLogo, repairEditorialCatalogInterpolation, syncEditorialCatalogSummary } from './editorial-html-quality.mjs';
import { readEditorialCatalogData } from './editorial-catalog-data.mjs';
import { patchEditorialCatalogData } from './editorial-catalog-data.mjs';
import { repairWhatsappMaterialGeneralizations } from './whatsapp-pack-quality.mjs';
import { assessGenerationReadiness, assessGeneratedStorefront, summarizeGenerationContext } from './pipeline-generation-audit.mjs';
import {
  ExtractedCatalogSchema,
  StoreBriefSchema,
  WhatsappPack30Schema,
  parseStrictJsonFromLlm,
} from '../../shared/store-brief/store-brief-schema.mjs';
import { inspectPersonalizedBriefQuestions } from '../../shared/formula-ir/brief-questions.mjs';

export async function callGlmCompletion({
  systemPrompt,
  userContent,
  stage = 'default',
  userId = '',
  maxTokens = 4500,
  temperature = 0.35,
  timeoutMs = 150_000,
  enableThinking = false,
  onProgress,
  onRequestStart,
  fetchImpl = globalThis.fetch,
  forceProvider,
  forceModel,
}) {
  const stageConfig = getStageModelConfig(String(stage).toLowerCase());
  const provider = String(forceProvider || stageConfig.provider || 'deepseek').toLowerCase();
  if (provider !== 'deepseek') throw new Error(`Provedor ${provider} desativado. Somente DeepSeek é permitido.`);
  const selected = resolveAiProvider(provider);
  if (!selected.capabilities.includes('text')) throw new Error(`IA ${provider} não aceita texto.`);
  if (!selected.configured) throw new Error(provider === 'deepseek' ? 'DEEPSEEK_API_KEY ausente. Configure a chave antes de usar esta etapa.' : `IA ${provider} sem credencial configurada.`);
  const baseUrl = String(selected.baseUrl || '').replace(/\/+$/, '');
  if (new URL(baseUrl).hostname !== 'api.deepseek.com') throw new Error('O endpoint de texto deve ser a API oficial do DeepSeek.');
  const endpointUrl = selected.kind === 'ollama' ? `${baseUrl}/api/chat` : /\/chat\/completions$/i.test(baseUrl) ? baseUrl : `${baseUrl}/chat/completions`;
  const cfg = { endpointUrl, apiKey: selected.apiKey, model: String(forceModel || (forceProvider ? selected.defaultModel : stageConfig.model) || selected.defaultModel).trim() };
  const startedAt = Date.now();
  if (onRequestStart) await onRequestStart({ provider, model: cfg.model, endpointUrl: cfg.endpointUrl });
  const idleController = new AbortController();
  let idleTimer;
  const resetIdleTimer = () => {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => idleController.abort(new Error(`${provider} ficou 120 segundos sem enviar dados.`)), 120_000);
    idleTimer.unref?.();
  };
  resetIdleTimer();
  try {
  const resp = await fetchImpl(cfg.endpointUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(selected.kind === 'ollama' ? {} : { Authorization: `Bearer ${cfg.apiKey}` }),
    },
    body: JSON.stringify(selected.kind === 'ollama' ? {
      model: cfg.model,
      stream: false,
      think: Boolean(enableThinking),
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: typeof userContent === 'string' ? userContent : JSON.stringify(userContent) },
      ],
      options: { temperature, num_predict: maxTokens, ...(process.env.CG_LOCAL_CPU_ONLY === '1' ? { num_gpu: 0 } : {}) },
    } : {
      model: cfg.model,
      temperature,
      max_tokens: cfg.model === 'deepseek-chat' ? Math.min(8192, maxTokens) : maxTokens,
      stream: true,
      stream_options: { include_usage: true },
      ...(provider === 'deepseek' ? { thinking: { type: enableThinking ? 'enabled' : 'disabled' } } : {}),
      ...(provider === 'deepseek' && userId ? { user_id: `cg_${createHash('sha256').update(String(userId)).digest('hex').slice(0, 32)}` } : {}),
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: typeof userContent === 'string' ? userContent : JSON.stringify(userContent) },
      ],
    }),
    signal: AbortSignal.any([AbortSignal.timeout(Math.max(30_000, timeoutMs)), idleController.signal]),
  });

  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    throw new Error(`${provider} HTTP ${resp.status}: ${errText.slice(0, 300)}`);
  }

  let content = '';
  let usage = null;
  let finishReason = '';
  const ctype = String(resp.headers?.get?.('content-type') || '');
  if (ctype.includes('text/event-stream') && resp.body?.getReader) {
    const reader = resp.body.getReader();
    const decoder = new TextDecoder();
    let buf = '';
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      const lines = buf.split('\n');
      buf = lines.pop() || '';
      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line || !line.startsWith('data:')) continue;
        const payload = line.slice(5).trim();
        if (payload === '[DONE]') continue;
        try {
          const evt = JSON.parse(payload);
          const delta = evt?.choices?.[0]?.delta;
          if (typeof delta?.content === 'string' && delta.content.length > 0) {
            resetIdleTimer();
            content += delta.content;
            if (content.length % 1000 < delta.content.length) {
              console.log(`[DeepSeek stream] ${content.length} chars (${Math.round((Date.now() - startedAt) / 1000)}s)`);
              if (onProgress) await onProgress(content);
            }
          }
          if (evt?.usage) usage = evt.usage;
          if (evt?.choices?.[0]?.finish_reason) finishReason = String(evt.choices[0].finish_reason);
        } catch {
          // ignore partial SSE chunks
        }
      }
    }
  } else {
    const raw = await resp.json();
    content = String(selected.kind === 'ollama' ? raw?.message?.content || '' : raw?.choices?.[0]?.message?.content || '');
    usage = raw?.usage || null;
    finishReason = String(raw?.choices?.[0]?.finish_reason || '');
  }

  if (onProgress && content) await onProgress(content);

  return {
    content: content.trim(),
    usage,
    finishReason,
    model: cfg.model,
    provider,
    elapsedMs: Date.now() - startedAt,
    usageSummary: summarizeLlmUsage(usage, provider),
  };
  } finally {
    clearTimeout(idleTimer);
  }
}

const LARGE_CATALOG_PROMPT_SAMPLE = 24;

export function catalogPromptSummary(catalogo) {
  const groups = new Map();
  for (const item of catalogo) {
    const category = item.categoria || 'Geral';
    if (!groups.has(category)) groups.set(category, []);
    groups.get(category).push(item);
  }
  const selected = new Map([...groups.keys()].map((category) => [category, 0]));
  const picked = [];
  // First show every category. This keeps the ten-item understanding sample representative.
  for (const [category, items] of groups) {
    if (picked.length >= LARGE_CATALOG_PROMPT_SAMPLE) break;
    picked.push(items[0]);
    selected.set(category, 1);
  }
  // Then allocate remaining slots in proportion to category size, without letting the
  // catalog's original ordering make the prompt look like a single-category store.
  while (picked.length < Math.min(LARGE_CATALOG_PROMPT_SAMPLE, catalogo.length)) {
    const next = [...groups].filter(([category, items]) => selected.get(category) < items.length)
      .sort(([a, itemsA], [b, itemsB]) => itemsB.length / (selected.get(b) + 1) - itemsA.length / (selected.get(a) + 1))[0];
    if (!next) break;
    const [category, items] = next;
    picked.push(items[selected.get(category)]);
    selected.set(category, selected.get(category) + 1);
  }
  return { totalItens: catalogo.length, categorias: [...groups].map(([nome, items]) => ({ nome, total: items.length })), amostra: picked };
}

export async function extractCatalogWithGlm({ rawText, storeName = '' }) {
  const systemPrompt = getActivePrompt('estacao0_catalogo', { storeName: storeName || 'loja' });

  const res = await callGlmCompletion({
    systemPrompt,
    stage: 'catalog',
    userContent: String(rawText || '').slice(0, 18000),
    maxTokens: 4500,
    temperature: 0.2,
    timeoutMs: 90_000,
  });
  const parsed = parseStrictJsonFromLlm(res.content);
  const validated = ExtractedCatalogSchema.parse(parsed);
  return { ...validated, elapsedMs: res.elapsedMs, usage: res.usage };
}

export async function generateOnboardingQuestionsWithGlm({ parte1, completionFn = callGlmCompletion }) {
  const systemPrompt = getActivePrompt('desktop_onboarding_perguntas');

  const res = await completionFn({
    systemPrompt,
    stage: 'onboarding',
    userContent: JSON.stringify(parte1),
    maxTokens: 4000,
    temperature: 0.3,
    timeoutMs: 180_000,
  });
  const quality = inspectPersonalizedBriefQuestions(parseStrictJsonFromLlm(res.content), parte1?.catalogo || parte1?.catalogSample || []);
  if (!quality.ok) throw new Error(`Perguntas reprovadas: ${quality.issues.join(' ')}`);
  const descriptor = getActivePromptDescriptor('desktop_onboarding_perguntas');
  return { questionsJson: quality.questionsJson, promptId: descriptor.id, promptHash: descriptor.hash, model: res.model, provider: res.provider, elapsedMs: res.elapsedMs, usage: res.usage };
}

export async function understandBusinessWithGlm({ input, userId = '', completionFn = callGlmCompletion }) {
  const inputReadiness = assessGenerationReadiness({
    nichoArquitetura: input?.primeiraTela?.segmento,
    empresa: { nome: input?.primeiraTela?.nome, segmento: input?.primeiraTela?.segmento, logoUrl: input?.primeiraTela?.logoUrl },
    catalogo: input?.catalogoConfirmado || [],
  });
  if (!inputReadiness.ok) return {
    status: 'needs_input',
    missingFields: inputReadiness.issues.map((issue) => issue.code),
    questionToMerchant: inputReadiness.issues.map((issue) => issue.message).join(' '),
    generationTrace: { phase: 'preflight_before_llm', ...inputReadiness },
  };
  const systemPrompt = getActivePrompt('estacao1_entendimento_storebrief');
  const confirmedCatalog = input?.catalogoConfirmado || [];
  const largeCatalog = confirmedCatalog.length > LARGE_CATALOG_PROMPT_SAMPLE;
  const catalogSummary = largeCatalog ? catalogPromptSummary(confirmedCatalog) : null;
  const modelInput = largeCatalog
    ? { ...input, catalogoConfirmado: catalogSummary.amostra.slice(0, 10), catalogoResumo: { totalItens: catalogSummary.totalItens, categorias: catalogSummary.categorias }, instrucaoCatalogo: 'Interprete o negócio e retorne catalogo:[]; os 200+ itens confirmados serão anexados integralmente pelo pipeline. Não repita os itens da amostra.' }
    : input;
  const response = await completionFn({
    systemPrompt,
    stage: 'understanding',
    userId,
    userContent: JSON.stringify(modelInput),
    maxTokens: largeCatalog ? 4500 : 9000,
    temperature: 0.2,
    timeoutMs: largeCatalog ? 300_000 : 180_000,
  });
  const parsed = parseStrictJsonFromLlm(response.content);
  if (parsed?.status === 'needs_input') {
    return { status: 'needs_input', missingFields: Array.isArray(parsed.missingFields) ? parsed.missingFields : [], questionToMerchant: String(parsed.questionToMerchant || '') };
  }
  if (parsed?.status !== 'ready' || !parsed.storeBrief) throw new Error('O entendimento do negócio não retornou um StoreBrief válido.');
  const confirmed = input?.primeiraTela || {};
  const rawBrief = { ...parsed.storeBrief, empresa: { ...(parsed.storeBrief.empresa || {}) } };
  if (Array.isArray(rawBrief.empresa.faq)) {
    rawBrief.empresa.faq = rawBrief.empresa.faq.map((entry) => ({ q: entry.q ?? entry.pergunta, a: entry.a ?? entry.resposta }));
  }
  for (const field of ['equipe', 'registroOuProva', 'heroPhotoUrl', 'logoUrl']) {
    if (confirmed[field] != null && confirmed[field] !== '') rawBrief.empresa[field] = confirmed[field];
  }
  if (confirmed.mecanicaConversao) rawBrief.mecanicaConversao = confirmed.mecanicaConversao;
  if (largeCatalog) {
    const known = new Set(confirmedCatalog.map((item) => String(item.sku)));
    if (Array.isArray(rawBrief.catalogo) && rawBrief.catalogo.some((item) => !known.has(String(item.sku)))) throw new Error('O entendimento inventou um SKU fora do catálogo confirmado.');
    rawBrief.catalogo = confirmedCatalog;
  }
  const storeBrief = StoreBriefSchema.parse(rawBrief);
  const actualItems = new Map((input?.catalogoConfirmado || []).map((item) => [String(item.sku), item]));
  if (storeBrief.catalogo.length !== actualItems.size || storeBrief.catalogo.some((item) => !actualItems.has(item.sku))) throw new Error('O entendimento retornou um item fora do catálogo confirmado.');
  for (const item of storeBrief.catalogo) {
    const source = actualItems.get(item.sku);
    if (item.nome !== source.nome || item.precoCentavos !== source.precoCentavos || (item.fotoRealUrl ?? null) !== (source.fotoRealUrl ?? null) || (item.estoque ?? null) !== (source.estoque ?? null) || JSON.stringify(item.variacoes) !== JSON.stringify(source.variacoes)) throw new Error(`O entendimento alterou dados confirmados do SKU ${item.sku}.`);
  }
  if (storeBrief.empresa.whatsapp.replace(/\D/g, '') !== String(input?.primeiraTela?.whatsapp || '').replace(/\D/g, '')) throw new Error('O entendimento alterou o WhatsApp confirmado.');
  return { status: 'ready', storeBrief, usage: response.usage, elapsedMs: response.elapsedMs, model: response.model, provider: response.provider, promptId: 'estacao1_entendimento_storebrief', promptHash: createHash('sha256').update(systemPrompt).digest('hex') };
}

export async function generateEditorialStorefrontHtmlWithGlm({ storeBrief, userId = '', completionFn = callGlmCompletion, validateEditorialQuality = true }) {
  const validBrief = StoreBriefSchema.parse(storeBrief);
  const readiness = assessGenerationReadiness(validBrief);
  if (!readiness.ok) {
    const error = new Error(`Contexto insuficiente para uma vitrine publicável: ${readiness.issues.map((issue) => issue.message).join(' ')}`);
    error.code = 'GENERATION_NOT_READY';
    error.generationTrace = { phase: 'preflight', ...readiness };
    throw error;
  }
  const systemPrompt = getActivePrompt('estacao2_editorial_html_v18');
  const promptHash = createHash('sha256').update(systemPrompt).digest('hex');
  const largeCatalog = validBrief.catalogo.length > LARGE_CATALOG_PROMPT_SAMPLE;
  const catalogSummary = largeCatalog ? catalogPromptSummary(validBrief.catalogo) : null;
  const photoAssets = new Map();
  const photoForPrompt = (url, id) => {
    if (!String(url || '').startsWith('data:image/')) return url;
    const token = `https://assets.companygen.local/inline/${id}`;
    photoAssets.set(token, url);
    return token;
  };
  const promptBrief = {
    ...validBrief,
    empresa: { ...validBrief.empresa, heroPhotoUrl: photoForPrompt(validBrief.empresa.heroPhotoUrl, 'hero'), logoUrl: photoForPrompt(validBrief.empresa.logoUrl, 'logo') },
    catalogo: (catalogSummary?.amostra || validBrief.catalogo).map((item, index) => ({ ...item, fotoRealUrl: photoForPrompt(item.fotoRealUrl, `product-${index + 1}`) })),
    ...(catalogSummary ? { catalogoResumo: { totalItens: catalogSummary.totalItens, categorias: catalogSummary.categorias }, instrucaoCatalogo: 'Crie busca, filtro de categoria e paginação ou carregamento progressivo. O script cg-catalog-data deve ser a única fonte de itens. O pipeline substituirá a amostra pelos 200+ SKUs confirmados após a geração; não fixe o total nem limite a renderização à amostra. Use a logoUrl da empresa no cabeçalho.' } : {}),
  };
  const promptInput = JSON.stringify(promptBrief);
  const promptInputSummary = {
    fullCatalogItems: validBrief.catalogo.length,
    sampleItems: promptBrief.catalogo.length,
    sampleSkus: promptBrief.catalogo.map((item) => item.sku),
    sampleCategories: [...new Set(promptBrief.catalogo.map((item) => item.categoria))].map((name) => ({ name, count: promptBrief.catalogo.filter((item) => item.categoria === name).length })),
    opaquePhotoTokens: photoAssets.size,
    inputSha256: createHash('sha256').update(promptInput).digest('hex'),
    inputCharacters: promptInput.length,
  };
  let res;
  try { res = await completionFn({
    systemPrompt,
    stage: 'storefront',
    userId,
    userContent: promptInput,
    maxTokens: 24_000,
    temperature: 0.35,
    timeoutMs: 1_200_000,
    enableThinking: false,
  }); } catch (error) {
    error.generationTrace = { phase: 'llm_request_failed', prompt: getActivePromptDescriptor('estacao2_editorial_html_v18'), input: promptInputSummary, context: readiness.context, message: String(error?.message || error) };
    throw error;
  }
  let html = res.content.replace(/^```(?:html)?\s*/i, '').replace(/\s*```$/, '').trim();
  for (const [token, url] of photoAssets) html = html.replaceAll(token, url);
  const readability = repairEditorialHeroReadability(html);
  html = readability.html;
  const logo = embedEditorialBrandLogo(html, validBrief.empresa.logoUrl, validBrief.empresa.nome);
  html = logo.html;
  const catalogEscaping = repairEditorialCatalogInterpolation(html);
  html = catalogEscaping.html;
  const patched = patchEditorialCatalogData({ html, storeBrief: validBrief, catalogo: validBrief.catalogo });
  if (!patched.patched) throw new Error(`A vitrine não recebeu o catálogo completo: ${patched.reason}`);
  html = patched.html;
  const summarySync = syncEditorialCatalogSummary(html, validBrief.catalogo);
  html = summarySync.html;
  const nicheQuality = assessGeneratedStorefront(html, validBrief);
  if (validateEditorialQuality && !nicheQuality.ok) {
    const error = new Error(`A página não passou na revisão do nicho: ${nicheQuality.issues.map((issue) => issue.message).join(' ')}`);
    error.code = 'NICHE_VISUAL_QUALITY_FAILED';
    error.generationTrace = { phase: 'output_review', context: readiness.context, prompt: getActivePromptDescriptor('estacao2_editorial_html_v18'), input: promptInputSummary, output: nicheQuality, outputCharacters: html.length, model: res.model, provider: res.provider, usage: res.usage };
    throw error;
  }
  if (!/^<!doctype html>/i.test(html) || !/<style\b/i.test(html) || !/<script\b/i.test(html) || !/<\/html>\s*$/i.test(html)) {
    throw new Error('O modelo não retornou HTML5 completo com CSS e JavaScript. O pacote não foi publicado.');
  }
  const contentForIdentityCheck = html.replace(/&amp;/gi, '&').replace(/&quot;/gi, '"').replace(/&#39;|&#x27;/gi, "'").replace(/&lt;/gi, '<').replace(/&gt;/gi, '>');
  if (!contentForIdentityCheck.includes(validBrief.empresa.nome) || !validBrief.catalogo.some((item) => contentForIdentityCheck.includes(item.nome))) {
    throw new Error('O HTML retornado não corresponde à empresa ou ao catálogo informado.');
  }
  if (validateEditorialQuality) {
    const quality = inspectEditorialHtmlQuality(html, { requireCatalogPatchContract: true });
    if (!quality.ok) throw new Error(`O HTML não passou na revisão editorial: ${quality.issues.join(' ')}`);
    const embeddedCatalog = readEditorialCatalogData(html);
    const embeddedBySku = new Map((embeddedCatalog || []).map((item) => [item.sku, item]));
    if (embeddedBySku.size !== validBrief.catalogo.length || validBrief.catalogo.some((item) => {
      const embedded = embeddedBySku.get(item.sku);
      return !embedded || embedded.nome !== item.nome || embedded.precoCentavos !== item.precoCentavos || embedded.fotoRealUrl !== item.fotoRealUrl || embedded.estoque !== item.estoque || JSON.stringify(embedded.variacoes) !== JSON.stringify(item.variacoes);
    })) {
      throw new Error('O catálogo embutido no HTML não corresponde aos SKUs, preços, estoque, variações e fotos confirmados.');
    }
  }
  return {
    html,
    blueprint: null,
    bridge: { imageJobs: [], sofiaPlaybook: [] },
    storeBrief: validBrief,
    rendererMode: 'editorial_html_v18',
    promptId: 'estacao2_editorial_html_v18',
    promptHash,
    promptInputSummary,
    qualityRepairs: [...readability.repairs, ...logo.repairs, ...catalogEscaping.repairs, ...summarySync.repairs],
    nicheQuality,
    elapsedMs: res.elapsedMs,
    usage: res.usage,
    model: res.model,
    provider: res.provider,
  };
}

export async function generateWhatsappPackWithGlm({ storeBrief, paginaGerada, userId = '', completionFn = callGlmCompletion }) {
  const validBrief = StoreBriefSchema.parse(storeBrief);
  const catalogSummary = validBrief.catalogo.length > LARGE_CATALOG_PROMPT_SAMPLE ? catalogPromptSummary(validBrief.catalogo) : null;
  const promptBrief = { ...validBrief, empresa: { ...validBrief.empresa, logoUrl: validBrief.empresa.logoUrl?.startsWith('data:') ? '[logo anexada]' : validBrief.empresa.logoUrl }, catalogo: (catalogSummary?.amostra || validBrief.catalogo).map((item) => ({ ...item, fotoRealUrl: item.fotoRealUrl?.startsWith('data:') ? '[foto real anexada]' : item.fotoRealUrl })), ...(catalogSummary ? { catalogoResumo: { totalItens: catalogSummary.totalItens, categorias: catalogSummary.categorias } } : {}) };
  const systemPrompt = getActivePrompt('estacao3_whatsapp');
  const promptHash = createHash('sha256').update(systemPrompt).digest('hex');

  const res = await completionFn({
    systemPrompt,
    stage: 'whatsapp_pack',
    userId,
    userContent: JSON.stringify({ storeBrief: promptBrief, paginaGerada }),
    maxTokens: 6000,
    temperature: 0.3,
    timeoutMs: 420_000,
  });
  const parsed = parseStrictJsonFromLlm(res.content);
  const validated = WhatsappPack30Schema.parse(parsed);
  if (validated.empresa !== validBrief.empresa.nome) throw new Error('O Pack WhatsApp alterou o nome da empresa.');
  const allowedSkus = new Set(validBrief.catalogo.map((item) => item.sku));
  const allowedLinks = new Set([
    ...(paginaGerada?.rotas || []),
    ...(paginaGerada?.acoesVisiveis || []).map((action) => action.href),
    validBrief.empresa.googleMapsUrl,
  ].filter(Boolean));
  const allMessages = [...validated.padroes, ...validated.especificasDaPagina, ...validated.objecoes];
  const messageIds = new Set();
  for (const item of allMessages) {
    if (messageIds.has(item.id)) throw new Error(`O Pack WhatsApp repetiu o ID ${item.id}.`);
    messageIds.add(item.id);
    if (item.midiaSku && !allowedSkus.has(item.midiaSku)) throw new Error(`O Pack WhatsApp inventou o SKU ${item.midiaSku}.`);
    if (item.link && !allowedLinks.has(item.link)) throw new Error(`O Pack WhatsApp inventou o link ${item.link}.`);
  }
  const reviewed = repairWhatsappMaterialGeneralizations(validated, validBrief);
  return { ...reviewed.pack, factualRepairs: reviewed.repairs, elapsedMs: res.elapsedMs, usage: res.usage, model: res.model, provider: res.provider, promptId: 'estacao3_whatsapp', promptHash };
}

export function extractPageContext({ html, extraPages = {}, storeBrief }) {
  const clean = (value) => String(value || '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
  const headings = [...String(html || '').matchAll(/<h[1-3]\b[^>]*>([\s\S]*?)<\/h[1-3]>/gi)].map((m) => clean(m[1])).filter(Boolean).slice(0, 24);
  const links = [...String(html || '').matchAll(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)].map((m) => ({ href: m[1], label: clean(m[2]).slice(0, 120) })).filter((item) => item.label).slice(0, 60);
  const allCatalog = storeBrief?.catalogo || [];
  const catalogo = (allCatalog.length > LARGE_CATALOG_PROMPT_SAMPLE ? catalogPromptSummary(allCatalog).amostra : allCatalog).map((item) => ({ sku: item.sku, nome: item.nome, precoCentavos: item.precoCentavos, apareceNoHtml: String(html || '').includes(item.nome) || String(html || '').includes(item.sku) }));
  return {
    rotas: ['vitrine.html', ...Object.keys(extraPages)],
    tituloVitrine: headings[0] || storeBrief?.empresa?.nome || '',
    titulosVisiveis: headings,
    acoesVisiveis: links,
    itens: catalogo,
    totalItens: allCatalog.length,
    telasExtras: Object.entries(extraPages).map(([filename, pageHtml]) => ({ filename, titulos: [...pageHtml.matchAll(/<h[1-3]\b[^>]*>([\s\S]*?)<\/h[1-3]>/gi)].map((m) => clean(m[1])).filter(Boolean).slice(0, 8) })),
  };
}

export async function recommendPagesAndContentWithGlm({ storeBrief }) {
  const validBrief = StoreBriefSchema.parse(storeBrief);
  const systemPrompt = getActivePrompt('estacao4_paginas');

  const res = await callGlmCompletion({
    systemPrompt,
    stage: 'pages',
    userContent: JSON.stringify(validBrief),
    maxTokens: 3000,
    temperature: 0.45,
    timeoutMs: 90_000,
  });
  return { text: res.content, elapsedMs: res.elapsedMs, usage: res.usage };
}

export async function autofillOnboardingStepWithGlm({
  rawText = '',
  attachmentName = '',
  questionTitle = '',
  questionType = '',
  options = [],
  skipGlm = false,
}) {
  const cleanText = String(rawText || '').trim();
  const safeOpts = Array.isArray(options) ? options : [];
  if (!cleanText && !attachmentName) {
    throw new Error('Descreva o negócio ou anexe um arquivo para preencher com IA.');
  }

  if (!skipGlm) {
    try {
      const systemPrompt = [
        'Você é o assistente de preenchimento rápido do CompanyGen.',
        'Leia o texto enviado pelo dono do negócio e a pergunta atual do onboarding.',
        'Verifique primeiro se o texto realmente responde à pergunta. Se não responder, marque answerable=false e peça o dado faltante; nunca copie texto irrelevante nem invente nomes, preços ou prazos.',
        'Se houver options, escolha apenas uma opção sustentada pelo texto. Para team_roster, answerText deve conter somente pessoas, funções e prazos informados, uma por linha. Para outros tipos, preserve fatos concretos.',
        'Responda EXCLUSIVAMENTE JSON válido: { "answerable": true|false, "clarification": "string", "selectedOptionId": "string|null", "customNote": "string", "answerText": "string" }',
      ].join('\n');
      const res = await callGlmCompletion({
        systemPrompt,
        stage: 'autofill',
        userContent: JSON.stringify({ questionTitle, questionType, options: safeOpts, rawText: cleanText.slice(0, 4000), attachmentName }),
        maxTokens: 450,
        temperature: 0.2,
        timeoutMs: 30_000,
      });
      const parsed = parseStrictJsonFromLlm(res.content);
      if (parsed && typeof parsed === 'object') {
        if (parsed.answerable === false) {
          return { answerable: false, clarification: String(parsed.clarification || 'O texto não contém os dados pedidos nesta pergunta.').slice(0, 220), selectedOptionId: null, selectedLabel: null, customNote: '', answerText: '', source: 'glm', elapsedMs: res.elapsedMs };
        }
        const selected = safeOpts.find((option) => option?.id && option.id === parsed.selectedOptionId) || null;
        const answerText = String(parsed.answerText || parsed.customNote || '').trim().slice(0, 2000);
        if (!selected && !answerText) {
          return { answerable: false, clarification: 'A IA não encontrou uma resposta confirmada para esta pergunta.', selectedOptionId: null, selectedLabel: null, customNote: '', answerText: '', source: 'glm', elapsedMs: res.elapsedMs };
        }
        return {
          answerable: true,
          selectedOptionId: selected?.id || null,
          selectedLabel: selected?.label || null,
          customNote: String(parsed.customNote || '').trim().slice(0, 180),
          answerText,
          source: 'glm',
          elapsedMs: res.elapsedMs,
        };
      }
    } catch (error) {
      return { answerable: false, clarification: `Não foi possível interpretar esta resposta com IA: ${error instanceof Error ? error.message : 'erro do provedor'}`.slice(0, 220), selectedOptionId: null, selectedLabel: null, customNote: '', answerText: '', source: 'provider_error', elapsedMs: 0 };
    }
    return { answerable: false, clarification: 'A IA devolveu uma resposta inválida. Preencha manualmente ou tente novamente.', selectedOptionId: null, selectedLabel: null, customNote: '', answerText: '', source: 'invalid_response', elapsedMs: 0 };
  }

  const lower = cleanText.toLowerCase();
  const matched =
    safeOpts.find((o) => {
      const words = String(o?.label || '').toLowerCase().split(/\s+/).filter((w) => w.length > 3);
      return words.some((w) => lower.includes(w));
    }) || safeOpts[0] || null;
  const noteParts = [];
  if (cleanText) noteParts.push(cleanText.slice(0, 180));
  if (attachmentName) noteParts.push(`Anexo: ${attachmentName}`);
  return {
    answerable: true,
    selectedOptionId: matched?.id || null,
    selectedLabel: matched?.label || null,
    customNote: noteParts.join(' · ').slice(0, 220),
    answerText: cleanText,
    source: 'deterministic_fallback',
    elapsedMs: 1,
  };
}

const EXTRA_EDITORIAL_PAGES = {
  campanha_natal_presente: { filename: 'campanha-natal.html', title: 'Campanha de Natal e Vale-Presente' },
  combo_vip_upsell: { filename: 'combo-vip-upsell.html', title: 'Combo VIP e oferta de maior valor' },
  oferta_entrada_downsell: { filename: 'oferta-entrada-downsell.html', title: 'Oferta de entrada e triagem' },
};

export async function generateEditorialExtraPages({ storeBrief, extraIds = [], pageRequests = {}, vitrineHtml, userId = '', completionFn = callGlmCompletion, validateEditorialQuality = true }) {
  const pages = {};
  const traces = {};
  const prompt = getActivePrompt('estacao2_editorial_html_v18');
  const promptHash = createHash('sha256').update(prompt).digest('hex');
  const summary = storeBrief.catalogo.length > LARGE_CATALOG_PROMPT_SAMPLE ? catalogPromptSummary(storeBrief.catalogo) : null;
  const selectedCatalog = summary?.amostra || storeBrief.catalogo;
  for (const id of [...new Set(extraIds)]) {
    const request = pageRequests[id];
    const safeId = /^[a-z0-9][a-z0-9_-]{1,60}$/.test(id);
    const spec = EXTRA_EDITORIAL_PAGES[id] || (safeId && request ? { filename: `${id}.html`, title: String(request.title || id).slice(0, 100) } : null);
    if (!spec) throw new Error(`Tela extra desconhecida: ${id}`);
    const selected = storeBrief.paginasSolicitadas?.find((page) => page.id === id);
    const input = {
      storeBrief: { ...storeBrief, catalogo: selectedCatalog, ...(summary ? { catalogoResumo: { totalItens: summary.totalItens, categorias: summary.categorias } } : {}) },
      paginaSolicitada: { id, filename: spec.filename, titulo: String(request?.title || selected?.titulo || spec.title).slice(0, 100), objetivo: String(request?.objective || selected?.objetivo || spec.title).slice(0, 700), respostasDoLojista: request?.answers || {} },
      vitrineReferencia: String(vitrineHtml || '').slice(0, 9000),
      instrucao: 'Gere apenas esta tela extra como HTML5 autossuficiente, com CSS e JavaScript próprios. Preserve a identidade visual da vitrine, use somente fatos do StoreBrief e links reais para o WhatsApp. Não devolva a vitrine principal.',
    };
    const result = await completionFn({
      systemPrompt: prompt,
      stage: 'extra_page',
      userId,
      userContent: JSON.stringify(input),
      maxTokens: 24_000,
      temperature: 0.35,
      timeoutMs: 1_200_000,
      enableThinking: false,
    });
    let html = String(result.content || '').replace(/^```(?:html)?\s*/i, '').replace(/\s*```$/, '').trim();
    html = embedEditorialBrandLogo(html, storeBrief.empresa.logoUrl, storeBrief.empresa.nome).html;
    if (!/^<!doctype html>/i.test(html) || !/<style\b/i.test(html) || !/<script\b/i.test(html) || !/<\/html>\s*$/i.test(html)) throw new Error(`${spec.filename}: IA não entregou HTML completo.`);
    if (!html.includes(storeBrief.empresa.nome)) throw new Error(`${spec.filename}: nome da loja ausente.`);
    if (validateEditorialQuality && (/Espaço reservado para foto|Lorem ipsum/i.test(html) || !/wa\.me|api\.whatsapp\.com/i.test(html))) throw new Error(`${spec.filename}: página sem conversão real ou com placeholder.`);
    pages[spec.filename] = html;
    traces[spec.filename] = { promptId: 'estacao2_editorial_html_v18', promptHash, model: result.model, provider: result.provider, usage: result.usage || null, elapsedMs: result.elapsedMs || 0, inputHash: createHash('sha256').update(JSON.stringify(input)).digest('hex') };
  }
  return { pages, traces };
}

export async function buildCompletePackage({ storeBrief, extraIds = [], skipGlm = false, rendererMode = 'editorial_html_v18', userId = '', completionFn = callGlmCompletion, validateEditorialQuality = true }) {
  if (skipGlm) throw new Error('Geração sem prompt editorial foi removida. Use um completionFn de teste com HTML editorial validável.');
  if (rendererMode !== 'editorial_html_v18') {
    throw new Error('O pacote publicável exige o prompt editorial da Seção 2.');
  }
  const validBrief = StoreBriefSchema.parse(storeBrief);
  const readiness = assessGenerationReadiness(validBrief);
  if (!readiness.ok) {
    const error = new Error(`Contexto insuficiente para gerar a página: ${readiness.issues.map((issue) => issue.message).join(' ')}`);
    error.code = 'GENERATION_NOT_READY';
    error.generationTrace = { phase: 'preflight', ...readiness };
    throw error;
  }
  const vitrineResult = await generateEditorialStorefrontHtmlWithGlm({ storeBrief: validBrief, userId, completionFn, validateEditorialQuality });

  const extra = await generateEditorialExtraPages({ storeBrief: validBrief, extraIds, vitrineHtml: vitrineResult.html, userId, completionFn, validateEditorialQuality });
  const extraPages = extra.pages;
  const whatsappPack = await generateWhatsappPackWithGlm({ storeBrief: validBrief, userId, completionFn, paginaGerada: extractPageContext({ html: vitrineResult.html, extraPages, storeBrief: validBrief }) });

  return {
    storeBrief: validBrief,
    vitrineHtml: vitrineResult.html,
    extraPages,
    extraPageTraces: extra.traces,
    whatsappPack,
    blueprint: vitrineResult.blueprint,
    rendererMode: vitrineResult.rendererMode,
    promptId: vitrineResult.promptId,
    promptHashes: { storefront: vitrineResult.promptHash || null, whatsapp: whatsappPack?.promptHash || null },
    qualityRepairs: vitrineResult.qualityRepairs || [],
    generationTrace: { phase: 'package_built', context: summarizeGenerationContext(validBrief), prompt: getActivePromptDescriptor('estacao2_editorial_html_v18'), promptInput: vitrineResult.promptInputSummary || null, model: vitrineResult.model, provider: vitrineResult.provider, usage: vitrineResult.usage || null, nicheQuality: vitrineResult.nicheQuality || null, htmlLength: vitrineResult.html.length, extraFiles: Object.keys(extraPages), whatsappMessages: whatsappPack ? whatsappPack.padroes.length + whatsappPack.especificasDaPagina.length + whatsappPack.objecoes.length : 0 },
    model: vitrineResult.model,
    providers: { storefront: vitrineResult.provider, whatsapp: whatsappPack?.provider },
    usage: { storefront: vitrineResult.usage || null, whatsapp: whatsappPack?.usage || null },
    elapsedMs: { storefront: vitrineResult.elapsedMs || 0, whatsapp: whatsappPack?.elapsedMs || 0 },
  };
}

export async function buildCodexAuthoredPackage({ input, questionsJson, storeBrief, vitrineHtml, extraPages = {}, whatsappPack, extraIds = [], userId = '' }) {
  const quality = inspectPersonalizedBriefQuestions(questionsJson, input?.catalogoConfirmado || []);
  if (!quality.ok) throw new Error(`Cinco perguntas autorais inválidas: ${quality.issues.join(' ')}`);
  const suppliedAnswers = Array.isArray(input?.perguntasERespostas) ? input.perguntasERespostas : [];
  if (suppliedAnswers.length !== 5 || quality.questionsJson.questions.some((question) => {
    const answer = suppliedAnswers.find((item) => item.id === question.id);
    return !answer || answer.title !== question.title || answer.type !== question.type || !String(answer.answer || '').trim();
  })) throw new Error('As cinco respostas precisam corresponder às perguntas autorais.');
  const authoredCompletion = async (request) => {
    let content;
    if (request.stage === 'understanding') content = JSON.stringify({ status: 'ready', storeBrief });
    else if (request.stage === 'storefront') content = String(vitrineHtml || '');
    else if (request.stage === 'extra_page') {
      const filename = JSON.parse(request.userContent)?.paginaSolicitada?.filename;
      content = String(extraPages?.[filename] || '');
      if (!content) throw new Error(`Tela extra autoral ausente: ${filename}`);
    } else if (request.stage === 'whatsapp_pack') content = JSON.stringify(whatsappPack);
    else throw new Error(`Etapa autoral inesperada: ${request.stage}`);
    return { content, model: 'codex-author', provider: 'codex-author', elapsedMs: 0, usage: null };
  };
  const understood = await understandBusinessWithGlm({ input, userId, completionFn: authoredCompletion });
  if (understood.status !== 'ready') throw new Error(understood.questionToMerchant || 'Entendimento autoral incompleto.');
  const pkg = await buildCompletePackage({ storeBrief: understood.storeBrief, extraIds, userId, completionFn: authoredCompletion });
  return {
    ...pkg,
    source: 'codex_author_internal',
    understanding: { storeBrief: understood.storeBrief, promptId: understood.promptId, promptHash: understood.promptHash },
    generationTrace: { ...pkg.generationTrace, source: 'codex_author_internal', publishableModelOutput: false },
  };
}
