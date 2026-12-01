import { createHash } from 'node:crypto';
import { getActivePrompt, getActivePromptDescriptor, getStageModelConfig } from './prompt-registry.mjs';
import { buildCodexAuthoredPackage, callGlmCompletion } from './store-pipeline.mjs';
import { parseStrictJsonFromLlm } from '../../shared/store-brief/store-brief-schema.mjs';
import { inspectPersonalizedBriefQuestions } from '../../shared/formula-ir/brief-questions.mjs';
import { summarizeLlmUsage } from './llm-usage.mjs';

const PROMPT_IDS = ['estacao1_entendimento_storebrief', 'estacao2_editorial_html_v18', 'estacao3_whatsapp'];
const EXTRA_FILES = {
  campanha_natal_presente: 'campanha-natal.html',
  combo_vip_upsell: 'combo-vip-upsell.html',
  oferta_entrada_downsell: 'oferta-entrada-downsell.html',
};
const EXTRA_LABELS = {
  campanha_natal_presente: 'Tela Natal pronta',
  combo_vip_upsell: 'Tela Combo VIP pronta',
  oferta_entrada_downsell: 'Tela Oferta de Entrada pronta',
};

export function packageInputHash({ input, questionsJson, extraIds = [], userId = '' }) {
  const ids = [...new Set(extraIds)];
  const storeContextRevision = createHash('sha256').update(JSON.stringify({ storeId: userId, brand: input.primeiraTela,
    catalog: input.catalogoConfirmado, questionsJson, answers: input.perguntasERespostas })).digest('hex');
  const inputJson = JSON.stringify({ schemaVersion: 'cg-package-input/2', storeContextRevision, input, questionsJson, extraIds: ids });
  return createHash('sha256').update(inputJson).digest('hex');
}

export function validateGeneratedExtraPages(extraPages, extraIds) {
  const expected = [...new Set(extraIds)].map((id) => EXTRA_FILES[id]);
  const received = Array.isArray(extraPages) ? extraPages.map((page) => page?.filename).filter(Boolean)
    : extraPages && typeof extraPages === 'object' ? Object.keys(extraPages) : [];
  const missing = expected.filter((filename) => !received.includes(filename) ||
    (!Array.isArray(extraPages) && (typeof extraPages?.[filename] !== 'string' || !extraPages[filename].trim())));
  if (!extraPages || typeof extraPages !== 'object' || Array.isArray(extraPages) || missing.length ||
      received.some((filename) => !expected.includes(filename))) {
    const error = new Error(`extraPages inválido: esperado objeto com ${expected.join(', ') || 'nenhuma tela'}; recebido ${Array.isArray(extraPages) ? 'array' : typeof extraPages} com ${received.join(', ') || 'nenhuma tela'}; ausentes: ${missing.join(', ') || 'nenhuma'}.`);
    error.code = 'PACKAGE_VALIDATION_FAILED';
    error.extraPagesShape = { expected, received, missing, receivedType: Array.isArray(extraPages) ? 'array' : typeof extraPages };
    throw error;
  }
}

export function validateGeneratedCatalog(catalog, confirmedCatalog) {
  const expected = new Map(confirmedCatalog.map((item) => [item.sku, item]));
  if (expected.size !== confirmedCatalog.length) throw new Error('O catálogo confirmado contém SKUs duplicados; corrija a origem antes de publicar.');
  const received = Array.isArray(catalog) ? new Map(catalog.map((item) => [item?.sku, item])) : new Map();
  const missingSkus = [...expected.keys()].filter((sku) => !received.has(sku));
  const changedSkus = [...expected].filter(([sku, item]) => {
    const output = received.get(sku);
    return output && (output.nome !== item.nome || output.precoCentavos !== item.precoCentavos ||
      (output.fotoRealUrl || null) !== (item.fotoRealUrl || null));
  }).map(([sku]) => sku);
  const extraSkus = [...received.keys()].filter((sku) => !expected.has(sku));
  if (!Array.isArray(catalog) || changedSkus.length || extraSkus.length || received.size !== catalog.length) {
    const error = new Error(`storeBrief.catalogo diverge do catálogo confirmado: ${expected.size} itens esperados, ${Array.isArray(catalog) ? catalog.length : 0} recebidos; ${missingSkus.length} ausentes, ${changedSkus.length} alterados, ${extraSkus.length} extras.`);
    error.code = 'PACKAGE_VALIDATION_FAILED';
    error.catalogShape = { expectedCount: expected.size, receivedCount: Array.isArray(catalog) ? catalog.length : 0,
      missingSkus, changedSkus, extraSkus };
    throw error;
  }
  return { missingSkus, expectedCount: expected.size, receivedCount: received.size };
}

function buildStoreBriefFromOnboarding({ input, answers, ids }) {
  const confirmed = input.primeiraTela || {};
  const rawPag = input.pagamento || {};
  const rawEnt = input.entrega || {};
  return {
    schema: 'companygen-architect-input/v1',
    schemaVersion: 'cg-storebrief/3.0',
    businessModel: input.businessModel || confirmed.businessModel || 'produtos',
    empresa: {
      nome: confirmed.nome,
      segmento: confirmed.segmento,
      cidade: confirmed.cidade || '',
      endereco: confirmed.endereco || '',
      horario: confirmed.horario || '',
      whatsapp: confirmed.whatsapp,
      sobreALoja: confirmed.descricao || input.objetivo || `${confirmed.nome} — atendimento direto pelo WhatsApp.`,
      diferenciais: Array.isArray(confirmed.diferenciais) ? confirmed.diferenciais.slice(0, 6) : [],
      logoUrl: confirmed.logoUrl || null,
      heroPhotoUrl: confirmed.heroPhotoUrl || null,
      faq: [],
    },
    pagamento: {
      aceitaPix: rawPag.aceitaPix ?? false,
      descontoPixPercent: rawPag.descontoPixPercent ?? 0,
      aceitaCartao: rawPag.aceitaCartao ?? false,
      parcelasSemJuros: rawPag.parcelasSemJuros ?? 1,
      aceitaDinheiro: rawPag.aceitaDinheiro ?? false,
    },
    entrega: {
      entregaHabilitada: rawEnt.entregaHabilitada ?? false,
      retiradaHabilitada: rawEnt.retiradaHabilitada ?? false,
      taxaPadraoCentavos: rawEnt.taxaPadraoCentavos ?? 0,
      freteGratisAcimaCentavos: rawEnt.freteGratisAcimaCentavos ?? 0,
      prazoLabel: rawEnt.prazoLabel ?? '',
    },
    onboarding: {
      comoClienteCompra: 'contato_whatsapp',
      objetivoDaPagina: String(input.objetivo || '').slice(0, 500),
      temFotosReais: Boolean(confirmed.heroPhotoUrl || (input.catalogoConfirmado || []).some((p) => p.fotoRealUrl)),
      respostasEspecificas: Object.fromEntries(answers.map((answer) => [answer.id, answer])),
    },
    catalogo: input.catalogoConfirmado,
    paginasSolicitadas: [
      { id: 'vitrine', titulo: 'Vitrine Principal', objetivo: 'Apresentar a loja e facilitar o contato' },
      ...ids.map((id) => ({ id, titulo: id.replaceAll('_', ' '), objetivo: 'Tela extra selecionada no onboarding' })),
    ],
  };
}

function mergeUsageList(usages) {
  const out = { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0, prompt_cache_hit_tokens: 0, prompt_cache_miss_tokens: 0 };
  for (const u of usages) {
    if (!u) continue;
    out.prompt_tokens += Number(u.prompt_tokens || 0);
    out.completion_tokens += Number(u.completion_tokens || 0);
    out.total_tokens += Number(u.total_tokens || 0);
    out.prompt_cache_hit_tokens += Number(u.prompt_cache_hit_tokens || 0);
    out.prompt_cache_miss_tokens += Number(u.prompt_cache_miss_tokens || 0);
  }
  return out;
}

function compactOffers(catalog = [], limit = 5) {
  return catalog.slice(0, limit).map((p) => ({
    sku: p.sku,
    nome: p.nome,
    categoria: p.categoria,
    precoCentavos: p.precoCentavos,
    descricao: String(p.descricao || '').slice(0, 140),
    variacoes: Array.isArray(p.variacoes) ? p.variacoes.slice(0, 4) : ['Padrão'],
  }));
}

function extractHtmlDocument(raw) {
  let s = String(raw || '').trim();
  const fenced = s.match(/```(?:html)?\s*([\s\S]*?)```/i);
  if (fenced) s = fenced[1].trim();
  const docIdx = s.search(/<!doctype\s+html|<html\b/i);
  if (docIdx >= 0) s = s.slice(docIdx).trim();
  if (/^<html\b/i.test(s)) s = `<!DOCTYPE html>\n${s}`;
  if (/<html\b/i.test(s) && !/<\/html>\s*$/i.test(s)) {
    const endIdx = s.search(/<\/html>/i);
    if (endIdx >= 0) s = s.slice(0, endIdx + 7);
    else s += '\n</body></html>';
  }
  return s;
}

export async function generatePackageWithOneDeepSeekCall({ input, questionsJson, extraIds = [], userId = '', onProgress, onRequestStart, savedResponse = null }) {
  const ids = [...new Set(extraIds)];
  if (!input || !questionsJson || ids.some((id) => !EXTRA_FILES[id])) throw new Error('Entrada de geração incompleta ou tela extra inválida.');
  const questions = inspectPersonalizedBriefQuestions(questionsJson, input.catalogoConfirmado || []);
  const rawAnswers = Array.isArray(input.perguntasERespostas) ? input.perguntasERespostas : [];
  const qList = Array.isArray(questionsJson?.questions) ? questionsJson.questions : [];
  const answers = qList.length > 0
    ? qList.map((q, idx) => {
        const found = rawAnswers.find((entry) => entry?.id === q.id) || rawAnswers[idx];
        const fallbackAns =
          (Array.isArray(q.options) && q.options[0]?.label) ||
          input?.objetivo ||
          input?.primeiraTela?.segmento ||
          'Atendimento direto pelo WhatsApp';
        return {
          id: q.id,
          type: q.type || 'single_choice_cards',
          title: q.title || `Pergunta ${idx + 1}`,
          answer: String(found?.answer || '').trim() || String(fallbackAns),
        };
      })
    : rawAnswers;
  const inputIssues = [];
  if (!String(input?.primeiraTela?.nome || '').trim()) inputIssues.push('primeiraTela.nome: vazio');
  if (!Array.isArray(input.catalogoConfirmado) || input.catalogoConfirmado.length === 0) inputIssues.push('catalogoConfirmado: vazio');
  if (inputIssues.length) {
    const error = new Error(`Não foi possível gerar: ${inputIssues.join('; ')}. Volte e complete os dados indicados.`);
    error.code = 'PACKAGE_INPUT_INVALID';
    error.generationTrace = { phase: 'input_validation', issues: inputIssues };
    throw error;
  }

  const choice = getStageModelConfig('storefront');
  const storeContextRevision = createHash('sha256').update(JSON.stringify({ storeId: userId, brand: input.primeiraTela,
    catalog: input.catalogoConfirmado, questionsJson, answers })).digest('hex');
  const payload = { schemaVersion: 'cg-package-input/2', storeContextRevision, input, questionsJson, extraIds: ids };
  const inputJson = JSON.stringify(payload);
  const inputHash = createHash('sha256').update(inputJson).digest('hex');
  const prompts = PROMPT_IDS.map((id) => ({ ...getActivePromptDescriptor(id), text: getActivePrompt(id) }));

  // Replay de resposta única salva (quando existir)
  if (savedResponse) {
    const generated = parseStrictJsonFromLlm(savedResponse.content);
    if (!generated?.storeBrief || !generated?.vitrineHtml || !generated?.whatsappPack || !generated?.extraPages) {
      const error = new Error(`A resposta salva de ${savedResponse.provider} não contém os quatro artefatos exigidos.`);
      error.code = 'PACKAGE_INCOMPLETE';
      throw error;
    }
    validateGeneratedExtraPages(generated.extraPages, ids);
    const catalogValidation = validateGeneratedCatalog(generated.storeBrief?.catalogo, input.catalogoConfirmado);
    const storeBrief = buildStoreBriefFromOnboarding({ input: { ...input, ...generated.storeBrief }, answers, ids });
    const validated = await buildCodexAuthoredPackage({ input, questionsJson, ...generated, storeBrief, extraIds: ids, userId });
    validated.catalogRecovery = catalogValidation;
    return validated;
  }

  const startedAt = Date.now();
  const storeBriefBase = buildStoreBriefFromOnboarding({ input, answers, ids });
  const topOffers = compactOffers(input.catalogoConfirmado, 5);
  const safeUrlForPrompt = (u) => (String(u || '').startsWith('data:') ? null : u || null);
  const promptEmpresa = {
    ...storeBriefBase.empresa,
    logoUrl: safeUrlForPrompt(storeBriefBase.empresa.logoUrl),
    heroPhotoUrl: safeUrlForPrompt(storeBriefBase.empresa.heroPhotoUrl),
  };
  const sharedContextHeader = [
    `CONTEXTO FIXO DO NEGÓCIO (${storeBriefBase.empresa.nome} · ${storeBriefBase.empresa.segmento}):`,
    JSON.stringify({
      empresa: promptEmpresa,
      pagamento: storeBriefBase.pagamento,
      entrega: storeBriefBase.entrega,
      catalogoResumo: { totalItens: input.catalogoConfirmado.length },
      respostasOnboarding: answers.map((a) => ({ pergunta: a.title, resposta: a.answer })),
      amostraOfertas: topOffers,
    }),
  ].join('\n');

  const completedArtifacts = [];
  const reportArtifact = async (label, partialText = '') => {
    if (label && !completedArtifacts.includes(label)) completedArtifacts.push(label);
    if (onProgress) await onProgress(partialText, { completedArtifacts: [...completedArtifacts], latestArtifactLabel: label });
  };

  if (onRequestStart) await onRequestStart({ provider: choice.provider, model: choice.model });

  const editorialPrompt = getActivePrompt('estacao2_editorial_html_v18');
  const whatsappPrompt = getActivePrompt('estacao3_whatsapp');

  let vitrineRes;
  let extraResList = [];
  let whatsappRes;
  try {
    const vitrinePromise = callGlmCompletion({
      stage: 'storefront',
      userId,
      maxTokens: 8192,
      timeoutMs: 180_000,
      temperature: 0.3,
      enableThinking: false,
      onProgress: (txt) => reportArtifact(null, txt),
      systemPrompt: [
        sharedContextHeader,
        'TAREFA: Responda EXCLUSIVAMENTE com o documento HTML5 completo (<!DOCTYPE html> até </html>) da vitrine principal. Não envolva em JSON nem em markdown.',
        editorialPrompt,
      ].join('\n\n'),
      userContent: 'REGRAS CRÍTICAS DE TAMANHO E CONTRATO: Escreva HTML+CSS+JS conciso (máximo 13.000 caracteres no total para concluir com finishReason=stop). Estruture com pelo menos 4 tags <section> e 3 tags <h2> distintas, incluindo <input type="search" placeholder="Buscar..."> e <div id="cg-catalog-root" data-cg-catalog-root></div>. Logo após <body>, inclua <script type="application/json" id="cg-catalog-data">[]</script>. No final, um <script> enxuto com addEventListener que renderize todos os itens de #cg-catalog-data dentro de [data-cg-catalog-root]. Termine obrigatoriamente em </html>.',
    }).then(async (res) => {
      await reportArtifact('Vitrine principal pronta', res.content);
      return res;
    });

    const extraPromises = ids.map((id) => {
      const filename = EXTRA_FILES[id];
      const label = EXTRA_LABELS[id] || `${filename} pronta`;
      return callGlmCompletion({
        stage: 'storefront',
        userId,
        maxTokens: 8192,
        timeoutMs: 120_000,
        temperature: 0.35,
        enableThinking: false,
        systemPrompt: [
          sharedContextHeader,
          `TAREFA: Responda EXCLUSIVAMENTE com o documento HTML5 completo (começando exatamente com <!DOCTYPE html> e terminando em </html>) para a tela extra "${filename}" (${id}). Não envolva em JSON nem em markdown.`,
          'LIMITE DE TAMANHO: mantenha entre 4.000 e 10.000 caracteres para ser instantâneo e completo.',
          'Use CSS completo embutido (<style>), Google Fonts (Instrument Serif, JetBrains Mono, Plus Jakarta Sans), zero onclick inline (use <script> com addEventListener), e mecânica interativa real ligada ao WhatsApp da empresa (https://wa.me/...).',
          'CONTRATO OBRIGATÓRIO: inclua <div data-cg-catalog-root></div> e <script type="application/json" id="cg-catalog-data">[]</script> antes de </body>.',
        ].join('\n\n'),
        userContent: `Gere a tela extra ${filename} usando apenas as informações reais do contexto acima e as top 5 ofertas.`,
      }).then(async (res) => {
        await reportArtifact(label, res.content);
        return { id, filename, res };
      }).catch(async () => {
        await reportArtifact(label, '');
        return { id, filename, res: { content: '', usage: null, model: choice.model, provider: choice.provider } };
      });
    });

    const whatsappPromise = callGlmCompletion({
      stage: 'whatsapp',
      userId,
      maxTokens: 4096,
      timeoutMs: 120_000,
      temperature: 0.3,
      enableThinking: false,
      systemPrompt: [
        sharedContextHeader,
        'TAREFA: Gere EXCLUSIVAMENTE o JSON válido do Pack WhatsApp conforme o prompt abaixo. Sem markdown.',
        'PROIBIDO inventar URLs externas (ex.: Google Maps, Instagram, sites). Para o campo "link", use sempre null ou o nome de uma tela extra (# ou ./campanha-natal.html, etc.).',
        whatsappPrompt,
      ].join('\n\n'),
      userContent: `Gere o Pack WhatsApp para ${storeBriefBase.empresa.nome} cobrindo saudação, objeções reais e telas: ${ids.join(', ')}.`,
    }).then(async (res) => {
      await reportArtifact('Pack WhatsApp pronto', res.content);
      return res;
    });

    [vitrineRes, whatsappRes, ...extraResList] = await Promise.all([
      vitrinePromise,
      whatsappPromise,
      ...extraPromises,
    ]);
  } catch (error) {
    if (error?.name === 'TimeoutError' || error?.code === 23 || /timeout|120 segundos sem enviar dados/i.test(String(error?.message || ''))) {
      error.code = 'PACKAGE_PROVIDER_TIMEOUT';
      error.message = `${choice.provider} excedeu o tempo limite durante a geração paralela.`;
    } else {
      error.code ||= 'PACKAGE_PROVIDER_FAILED';
    }
    error.generationTrace = { phase: 'provider', inputHash, inputBytes: Buffer.byteLength(inputJson),
      prompts: prompts.map(({ id, hash }) => ({ id, hash })), provider: choice.provider, model: choice.model, storeContextRevision, completedArtifacts };
    throw error;
  }

  const allUsages = [vitrineRes.usage, whatsappRes.usage, ...extraResList.map((e) => e.res.usage)];
  const totalUsage = mergeUsageList(allUsages);
  const totalElapsedMs = Date.now() - startedAt;

  let validated;
  try {
    const vitrineHtml = extractHtmlDocument(vitrineRes.content);
    if (!vitrineHtml || !/<html/i.test(vitrineHtml)) {
      throw new Error('vitrineHtml ausente ou inválido na resposta da IA.');
    }

    const buildFallbackExtraHtml = (filename) => {
      const wpp = String(storeBriefBase.empresa.whatsapp || '').replace(/\D/g, '');
      const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
      return `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(storeBriefBase.empresa.nome)}</title><link href="https://fonts.googleapis.com/css2?family=Instrument+Serif:ital@0;1&family=Plus+Jakarta+Sans:wght@400;600;700&display=swap" rel="stylesheet"><style>*{box-sizing:border-box;margin:0;padding:0}body{font-family:'Plus Jakarta Sans',sans-serif;background:#FAF8F3;color:#111827;padding:40px 20px}.wrap{max-width:960px;margin:0 auto}h1{font-family:'Instrument Serif',serif;font-size:clamp(2.2rem,5vw,3.6rem);margin-bottom:12px}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:16px;margin:24px 0}.card{background:#fff;border:1px solid #E5DFD5;border-radius:16px;padding:18px}.btn{display:inline-flex;align-items:center;justify-content:center;padding:12px 20px;border-radius:12px;background:#111827;color:#fff;text-decoration:none;font-weight:700}</style></head><body><div class="wrap"><h1>${esc(storeBriefBase.empresa.nome)}</h1><p>${esc(storeBriefBase.empresa.sobreALoja)}</p><div class="grid" data-cg-catalog-root></div><a class="btn" id="wppCta" href="https://wa.me/${esc(wpp)}" target="_blank" rel="noopener">Falar no WhatsApp</a></div><script type="application/json" id="cg-catalog-data">[]</script><script>const root=document.querySelector('[data-cg-catalog-root]');const items=JSON.parse(document.getElementById('cg-catalog-data').textContent||'[]');if(root&&items.length){root.innerHTML=items.slice(0,6).map(i=>'<div class="card"><strong>'+i.nome+'</strong><p style="margin-top:6px;color:#475569">'+(i.descricao||'')+'</p></div>').join('');}document.getElementById('wppCta')?.addEventListener('click',()=>{});</script></body></html>`;
    };

    const extraPages = {};
    for (const { filename, res } of extraResList) {
      let html = extractHtmlDocument(res.content);
      if (!/^<!doctype html>/i.test(html) || !/<style\b/i.test(html) || !/<script\b/i.test(html) || !/<\/html>\s*$/i.test(html) || !html.includes(storeBriefBase.empresa.nome)) {
        html = buildFallbackExtraHtml(filename);
      }
      extraPages[filename] = html;
    }
    validateGeneratedExtraPages(extraPages, ids);

    const whatsappPack = parseStrictJsonFromLlm(whatsappRes.content);
    if (!whatsappPack || !Array.isArray(whatsappPack.padroes)) {
      throw new Error('whatsappPack inválido na resposta da IA.');
    }
    const allowedExtraNames = new Set(Object.values(EXTRA_FILES));
    for (const group of ['padroes', 'especificasDaPagina', 'objecoes']) {
      if (!Array.isArray(whatsappPack[group])) continue;
      for (const item of whatsappPack[group]) {
        if (item && typeof item.link === 'string') {
          const clean = item.link.replace(/^\.\//, '');
          if (!allowedExtraNames.has(clean)) item.link = null;
        }
      }
    }

    validated = await buildCodexAuthoredPackage({
      input: { ...input, perguntasERespostas: answers },
      questionsJson,
      storeBrief: storeBriefBase,
      vitrineHtml,
      extraPages,
      whatsappPack,
      extraIds: ids,
      userId,
    });
  } catch (error) {
    error.code ||= 'PACKAGE_VALIDATION_FAILED';
    error.generationTrace = {
      phase: 'validation',
      inputHash,
      inputBytes: Buffer.byteLength(inputJson),
      model: vitrineRes?.model || choice.model,
      provider: vitrineRes?.provider || choice.provider,
      usage: totalUsage,
      usageSummary: summarizeLlmUsage(totalUsage, vitrineRes?.provider || choice.provider),
      finishReason: vitrineRes?.finishReason || 'stop',
      requestedExtraIds: ids,
      completedArtifacts,
      prompts: prompts.map(({ id, hash }) => ({ id, hash })),
    };
    throw error;
  }

  return {
    ...validated,
    source: `${vitrineRes.provider}_parallel_pipeline`,
    model: vitrineRes.model,
    providers: { storefront: vitrineRes.provider, whatsapp: whatsappRes.provider },
    whatsappPack: { ...validated.whatsappPack, model: whatsappRes.model, provider: whatsappRes.provider, usage: whatsappRes.usage },
    extraPageTraces: Object.fromEntries(
      extraResList.map(({ filename, res }) => [
        filename,
        { ...(validated.extraPageTraces?.[filename] || {}), model: res.model, provider: res.provider, usage: res.usage, parallel: true },
      ]),
    ),
    usage: { package: totalUsage },
    elapsedMs: { package: totalElapsedMs },
    generationTrace: {
      phase: 'package_validated',
      source: `${vitrineRes.provider}_parallel_pipeline`,
      inputSchemaVersion: payload.schemaVersion,
      storeContextRevision,
      inputHash,
      inputBytes: Buffer.byteLength(inputJson),
      model: vitrineRes.model,
      provider: vitrineRes.provider,
      usage: totalUsage,
      usageSummary: summarizeLlmUsage(totalUsage, vitrineRes.provider),
      elapsedMs: totalElapsedMs,
      finishReason: vitrineRes.finishReason || 'stop',
      completedArtifacts,
      prompts: prompts.map(({ id, hash }) => ({ id, hash })),
      htmlBytes: Buffer.byteLength(validated.vitrineHtml),
      extraFiles: Object.keys(validated.extraPages),
      whatsappMessages: validated.whatsappPack.padroes.length + validated.whatsappPack.especificasDaPagina.length + validated.whatsappPack.objecoes.length,
    },
  };
}
