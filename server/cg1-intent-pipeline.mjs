import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateCg1Artifact } from '../shared/schemas/cg1/validator.mjs';
import { classifyBusinessArchetype } from '../shared/formula-ir/spreadsheet-intelligence.mjs';
import { serializeCreditOp } from './access-and-checkout.mjs';
import { appendSessionTimelineEvent } from './crash-telemetry.mjs';
import { getStageModelConfig } from './lib/prompt-registry.mjs';
import { resolveAiProvider } from './lib/ai-provider-registry.mjs';

const PROMPT_PATH = fileURLToPath(new URL('../prompts/cg1/01-intent-compiler.md', import.meta.url));

function readIntentPromptText() {
  if (!existsSync(PROMPT_PATH)) {
    return 'Gere exclusivamente JSON válido proposal.schema.json com Brand DNA claro (L>=0.75), 5 páginas e presentation em 7 blocos.';
  }
  return readFileSync(PROMPT_PATH, 'utf8');
}

function stableHashHex(obj) {
  return createHash('sha256').update(JSON.stringify(obj)).digest('hex');
}

function safeId(raw, fallback = 'item') {
  const cleaned = String(raw || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9._:-]+/g, '_')
    .replace(/^[^a-z0-9]+/i, '')
    .slice(0, 120);
  return cleaned || fallback;
}

export function buildCg1BriefInput({
  storeId = 'store_local',
  catalogDoc = null,
  profile = {},
  idea = '',
  answersRaw = {},
  referenceNotes = '',
}) {
  const cleanStoreId = safeId(storeId, 'store_local');
  const rawProducts = Array.isArray(catalogDoc?.products)
    ? catalogDoc.products
    : Array.isArray(profile?.catalog?.products)
      ? profile.catalog.products
      : [];

  const products = rawProducts.map((p, i) => {
    const sku = String(p.sku || p.id || `SKU-${i + 1}`).trim().slice(0, 180) || `SKU-${i + 1}`;
    const catId = p.categoryId || p.category ? safeId(p.categoryId || p.category, 'geral') : 'geral';
    const priceCents =
      p.priceCents !== null && p.priceCents !== undefined && Number.isFinite(Number(p.priceCents)) && Number(p.priceCents) >= 0
        ? Math.round(Number(p.priceCents))
        : null;
    const stockQty =
      p.stockQty !== null && p.stockQty !== undefined && Number.isFinite(Number(p.stockQty ?? p.stock)) && Number(p.stockQty ?? p.stock) >= 0
        ? Math.round(Number(p.stockQty ?? p.stock))
        : null;
    const stockTracked = Boolean(p.stockTracked ?? stockQty !== null);

    return {
      sku,
      productId: safeId(p.productId || p.id || sku, `prod_${i + 1}`),
      name: String(p.name || 'Produto').trim().slice(0, 240) || 'Produto',
      categoryId: catId,
      brand: p.brand ? String(p.brand).trim().slice(0, 240) : null,
      description: p.description ? String(p.description).trim().slice(0, 3800) : null,
      attributes: Array.isArray(p.attributes) ? p.attributes.slice(0, 20) : [],
      variantLabel: p.variantLabel || p.variation ? String(p.variantLabel || p.variation).trim().slice(0, 240) : null,
      priceCents,
      priceStatus: priceCents !== null ? (p.priceStatus === 'estimated' ? 'estimated' : 'confirmed') : 'unknown',
      stockQty,
      stockTracked,
      coverAssetKey: safeId(p.coverAssetKey || `prod_${sku}`, `prod_cover_${i + 1}`),
      galleryAssetKeys: Array.isArray(p.galleryAssetKeys) ? p.galleryAssetKeys.slice(0, 10) : [],
      sourceRefs: Array.isArray(p.sourceRefs) && p.sourceRefs.length > 0
        ? p.sourceRefs
        : [{ fileId: 'catalog_source', sheet: 'principal', row: i + 1, column: 'sku' }],
    };
  });

  const allowedSkus = Array.from(new Set(products.map((p) => p.sku)));

  const categoryCountMap = new Map();
  for (const p of products) {
    const key = p.categoryId || 'geral';
    if (!categoryCountMap.has(key)) {
      categoryCountMap.set(key, { id: key, label: key, count: 0, anchorSkus: [] });
    }
    const entry = categoryCountMap.get(key);
    entry.count += 1;
    if (entry.anchorSkus.length < 4 && !entry.anchorSkus.includes(p.sku)) {
      entry.anchorSkus.push(p.sku);
    }
  }
  const categorySummaries = Array.from(categoryCountMap.values());

  const splitTextList = (raw) => {
    if (Array.isArray(raw)) {
      return raw.map((s) => String(s || '').trim().slice(0, 240)).filter(Boolean).slice(0, 12);
    }
    return String(raw || '')
      .split(/[,;\n]+/)
      .map((s) => s.trim().slice(0, 240))
      .filter(Boolean)
      .slice(0, 12);
  };

  const toBudgetRange = (val) => {
    if (!val || typeof val !== 'object') return null;
    const parseC = (v) => {
      if (v === null || v === undefined || String(v).trim() === '') return null;
      if (Number.isInteger(v) && v >= 0) return v;
      const num = Number(String(v).replace(/[^\d.,]/g, '').replace(',', '.'));
      if (!Number.isFinite(num) || num < 0) return null;
      return Math.round(num * 100);
    };
    const minCents = Number.isInteger(val.minCents) ? val.minCents : parseC(val.min ?? val.minBrl);
    let maxCents = Number.isInteger(val.maxCents) ? val.maxCents : parseC(val.max ?? val.maxBrl);
    if (minCents === null && maxCents === null) return null;
    const safeMin = minCents ?? 0;
    if (maxCents === null || maxCents < safeMin) maxCents = safeMin;
    return { minCents: safeMin, maxCents };
  };

  const validGoals = new Set(['catalog', 'kits', 'quote', 'booking', 'repeat', 'physical_visit']);
  const goalsRaw = Array.isArray(answersRaw.goals) ? Array.from(new Set(answersRaw.goals.filter((g) => validGoals.has(g)))) : [];

  const validChannels = new Set(['whatsapp', 'physical', 'online']);
  const channelsRaw = Array.isArray(answersRaw.channels)
    ? Array.from(new Set(answersRaw.channels.filter((c) => validChannels.has(c))))
    : [];

  const rawPhone = catalogDoc?.store?.phoneE164 || profile?.whatsapp?.phoneE164 || '';
  const digitsOnly = String(rawPhone || '').replace(/\D+/g, '');
  const normalizedPhone = /^\+[1-9][0-9]{7,14}$/.test(String(rawPhone).trim())
    ? String(rawPhone).trim()
    : digitsOnly.length >= 10 && digitsOnly.length <= 15
      ? `+${digitsOnly.startsWith('55') ? digitsOnly : `55${digitsOnly}`}`
      : '';
  const cleanPhoneE164 = /^\+[1-9][0-9]{7,14}$/.test(normalizedPhone) ? normalizedPhone : null;

  const rawStoreName = String(catalogDoc?.store?.name || profile?.business?.name || 'Minha Loja').trim().slice(0, 240) || 'Minha Loja';
  const rawSegment = String(catalogDoc?.store?.niche || profile?.business?.segment || '').trim();
  const inferredArch = classifyBusinessArchetype({
    segment: rawSegment,
    storeName: rawStoreName,
    products: rawProducts,
  });
  const resolvedNiche =
    inferredArch.archetype !== 'varejo_geral'
      ? inferredArch.nicheLabel
      : rawSegment && rawSegment.toLowerCase() !== 'geral'
        ? rawSegment
        : inferredArch.nicheLabel || 'Comércio Local';

  const incomingLoc =
    catalogDoc?.store?.location && typeof catalogDoc.store.location === 'object'
      ? catalogDoc.store.location
      : {};
  const addressStr = String(
    incomingLoc.address || answersRaw.locationHint || profile?.business?.address || '',
  ).trim().slice(0, 240) || null;
  const parsedCityState = addressStr?.match(/([^,/]+)\s*[/-]\s*([A-Za-z]{2})\s*$/);
  const resolvedCity =
    String(incomingLoc.city || '').trim() ||
    (parsedCityState ? parsedCityState[1].trim().slice(0, 120) : '') ||
    null;
  const resolvedState =
    String(incomingLoc.state || '').trim() ||
    (parsedCityState ? parsedCityState[2].trim().toUpperCase().slice(0, 16) : '') ||
    null;

  const locationObj = {
    mode: incomingLoc.mode || (addressStr ? 'physical' : channelsRaw.includes('physical') ? 'physical' : 'online'),
    address: addressStr,
    city: resolvedCity,
    state: resolvedState,
    postalCode: incomingLoc.postalCode ?? null,
    country: incomingLoc.country || 'BR',
    hours: Array.isArray(incomingLoc.hours)
      ? incomingLoc.hours
      : profile?.business?.hours
        ? [{ days: 'Atendimento', hours: String(profile.business.hours).slice(0, 240) }]
        : [],
    mapsUrl: incomingLoc.mapsUrl ?? null,
    coverage: Array.isArray(incomingLoc.coverage) ? incomingLoc.coverage : [],
    facadeAssetKey: incomingLoc.facadeAssetKey || 'store:facade:cover',
  };

  const refNotesList = Array.isArray(referenceNotes)
    ? referenceNotes.map((s) => String(s || '').trim().slice(0, 240)).filter(Boolean)
    : splitTextList(referenceNotes);

  const briefInput = {
    schemaVersion: 'cg/1.0',
    storeId: cleanStoreId,
    catalogRevision: catalogDoc?.revision && /^[a-f0-9]{64}$/.test(catalogDoc.revision)
      ? catalogDoc.revision
      : stableHashHex(products),
    idea: String(idea || profile?.business?.description || profile?.business?.name || 'Vitrine digital para atendimento no WhatsApp').trim().slice(0, 3900) || 'Vitrine digital',
    answers: {
      goals: goalsRaw.length > 0 ? goalsRaw : ['catalog'],
      audiences: splitTextList(answersRaw.audiences),
      anchorSkus: Array.from(
        new Set(
          (Array.isArray(answersRaw.anchorSkus) ? answersRaw.anchorSkus : [])
            .map((s) => String(s || '').trim())
            .filter((s) => allowedSkus.includes(s))
            .slice(0, 8),
        ),
      ),
      activePromotionIds: Array.isArray(answersRaw.activePromotionIds)
        ? Array.from(new Set(answersRaw.activePromotionIds.map((id) => safeId(id)).filter(Boolean)))
        : [],
      imagePolicy: answersRaw.imagePolicy === 'auto_hero' ? 'auto_hero' : 'on_click',
      imageRightsConfirmed: Boolean(answersRaw.imageRightsConfirmed),
      channels: channelsRaw.length > 0 ? channelsRaw : ['whatsapp'],
      pageInterests: splitTextList(answersRaw.pageInterests),
      commerceMode: answersRaw.commerceMode === 'whatsapp_direct' ? 'whatsapp_direct' : 'cart_whatsapp',
      budgetRange: toBudgetRange(answersRaw.budgetRange ?? answersRaw.budgetBandCents),
      brandNotes: String(answersRaw.brandNotes || answersRaw.deliveryLeadTime || '').trim().slice(0, 1000) || null,
      restrictions: splitTextList(answersRaw.restrictions ?? answersRaw.doNotInclude),
      allowExtraPages: answersRaw.allowExtraPages !== false,
      contactConsentPolicy:
        answersRaw.contactConsentPolicy === 'opt_in_followup' ? 'opt_in_followup' : 'inbound_only',
    },
    catalogContext: {
      categorySummaries,
      allowedSkus,
      products,
      promotions: Array.isArray(catalogDoc?.promotions) ? catalogDoc.promotions : [],
      store: {
        name: rawStoreName,
        niche: resolvedNiche.slice(0, 240),
        description: String(catalogDoc?.store?.description || profile?.business?.description || '').trim().slice(0, 3900) || null,
        phoneE164: cleanPhoneE164,
        location: locationObj,
        currency: 'BRL',
        timezone: 'America/Sao_Paulo',
        confirmedClaims: [],
        restrictions: splitTextList(answersRaw.restrictions ?? answersRaw.doNotInclude),
      },
    },
    referenceNotes: refNotesList,
  };

  return briefInput;
}

function makeSection(id, title, goal, topology, mechanic, selector, assetRoles, visual, action) {
  return { id, title, goal, topology, mechanic, selector, assetRoles, visual, action };
}

export function buildDeterministicProposalFallback(briefInput) {
  const storeName = briefInput.catalogContext.store.name;
  const niche = briefInput.catalogContext.store.niche;
  const isStationery = /papel|caderno|livr|escrit/i.test(`${niche} ${briefInput.idea}`);
  const sampleCats = (briefInput.catalogContext.categorySummaries || []).map((c) => c.id).slice(0, 4);
  const anchorSkus = briefInput.answers.anchorSkus.length > 0
    ? briefInput.answers.anchorSkus.slice(0, 4)
    : briefInput.catalogContext.allowedSkus.slice(0, 4);

  const primarySelector = anchorSkus.length > 0
    ? { kind: 'skus', ids: anchorSkus, limit: null }
    : sampleCats.length > 0
      ? { kind: 'category', ids: [sampleCats[0]], limit: 8 }
      : null;
  const allSelector = { kind: 'all', ids: [], limit: null };

  const buildHomeSections = () => [
    makeSection('sec_hero', `Capa ${storeName}`, 'Apresentar proposta principal da marca', 'hero', 'browse', null, ['hero'], 'Cena clara com recorte assimétrico', 'Explorar seleção'),
    makeSection('sec_action', 'Seleção guiada para compra', 'Facilitar escolha inicial por necessidade', 'workbench', 'kit', primarySelector, ['editorial'], 'Bancada limpa com seleção ativa', 'Montar pedido'),
    makeSection('sec_categories', 'Navegação por linhas reais', 'Direcionar cliente pela categoria certa', 'mosaic', 'browse', allSelector, ['category'], 'Mosaico equilibrado com fotos claras', 'Filtrar linhas'),
    makeSection('sec_anchors', 'Produtos em destaque', 'Evidenciar os itens principais do catálogo', 'spotlight', 'detail', primarySelector, ['product'], 'Cards alinhados com foto 1:1', 'Adicionar à sacola'),
    makeSection('sec_material', 'Detalhes físicos e acabamento', 'Valorizar materiais e textura reais', 'editorial', 'detail', null, ['editorial'], 'Close claro com legenda técnica', 'Ver detalhes'),
    makeSection('sec_kits', 'Combinações recomendadas', 'Aumentar clareza de itens complementares', 'kit', 'kit', primarySelector, ['product'], 'Grade combinada 2 colunas', 'Adicionar combinação'),
    makeSection('sec_story', `Por que escolher a ${storeName}`, 'Demonstrar diferenciais reais do negócio', 'editorial', 'contact', null, ['editorial'], 'Bloco tipográfico limpo + foto', 'Falar no WhatsApp'),
    makeSection('sec_collection', 'Seleção por ocasião de uso', 'Conectar uso prático ao catálogo', 'shelf', 'browse', allSelector, ['product'], 'Prateleira leve sobre fundo branco', 'Escolher item'),
    makeSection('sec_compare', 'Comparação rápida de opções', 'Ajudar na decisão sem dúvida técnica', 'comparison', 'compare', primarySelector, [], 'Tabela limpa alinhada à esquerda', 'Consultar modelo'),
    makeSection('sec_catalog', 'Catálogo completo da loja', 'Permitir compra direta de qualquer SKU', 'grid', 'browse', allSelector, ['product'], '2 colunas mobile / 4 desktop', 'Adicionar à sacola'),
    makeSection('sec_location', 'Atendimento e localização', 'Exibir canal real e horários', 'location', 'location', null, ['facade'], '56% imagem / 44% informações reais', 'Como chegar / WhatsApp'),
    makeSection('sec_faq', 'Dúvidas frequentes', 'Remover objeções reais antes do pedido', 'faq', 'quote', null, [], 'Lista limpa sem caixas pesadas', 'Abrir resposta'),
  ].map((s) => ({
    ...s,
    topology: s.topology === 'workbench' ? 'spotlight' : s.topology,
  }));

  const makeExtraSections = (prefix, titlePrefix, selector) =>
    Array.from({ length: 6 }, (_, i) =>
      makeSection(
        `${prefix}_sec_${i + 1}`,
        `${titlePrefix} — Parte ${i + 1}`,
        `Apoiar a jornada específica da página ${titlePrefix}`,
        i === 0 ? 'hero' : i === 2 ? 'grid' : 'editorial',
        i === 2 ? 'browse' : 'quote',
        i === 2 ? selector : null,
        i === 0 ? ['campaign'] : [],
        'Superfície clara LIGHT_ONLY',
        i === 2 ? 'Adicionar à sacola' : 'Continuar no WhatsApp',
      ),
    );

  const seasonalExtra = isStationery
    ? { id: 'volta_aulas', slug: 'volta-as-aulas', title: 'Volta às Aulas & Kits Escolares', why: 'Organiza listas e cadernos para início letivo.' }
    : { id: 'sazonal_nicho', slug: 'campanha-sazonal', title: `Campanha Sazonal · ${niche}`, why: 'Concentra itens sazonais com atendimento rápido.' };

  const pages = [
    {
      id: 'home',
      slug: 'home',
      kind: 'home',
      title: `${storeName} — Vitrine Principal`,
      purchaseJob: 'Descobrir, comparar e enviar pedido real no WhatsApp',
      audience: briefInput.answers.audiences[0] || 'Clientes buscando atendimento ágil',
      whyNow: 'Página inicial obrigatória da operação comercial',
      evidence: [
        `Catálogo com ${briefInput.catalogContext.products.length} item(ns) e canal ${briefInput.answers.channels.join(', ')}`,
      ],
      mechanic: 'browse',
      conversion: 'whatsapp',
      artDirection: 'Branco limpo, tipografia precisa e fotografia de produto fiel',
      sections: buildHomeSections(),
      offerReason: null,
      promotionIdeas: [],
    },
    {
      id: 'natal',
      slug: 'natal',
      kind: 'christmas',
      title: `Especial de Natal · ${storeName}`,
      purchaseJob: 'Escolher presentes e combinações de fim de ano',
      audience: 'Compradores de presentes e encomendas sazonais',
      whyNow: 'Página padrão de Natal sempre incluída no estúdio para edição antecipada',
      evidence: ['Campanha em preparação usando catálogo confirmado sem inventar desconto'],
      mechanic: 'kit',
      conversion: 'whatsapp',
      artDirection: 'Mesmo DNA da marca com acento festivo sutil sobre fundo claro',
      sections: makeExtraSections('natal', 'Especial de Natal', primarySelector),
      offerReason: 'Captura demanda de presentes sem depender de improviso de última hora',
      promotionIdeas: [
        { title: 'Seleção pronta de presentes por faixa de preço', selector: primarySelector, kind: 'collection', status: 'draft' },
      ],
    },
    {
      id: seasonalExtra.id,
      slug: seasonalExtra.slug,
      kind: 'seasonal',
      title: seasonalExtra.title,
      purchaseJob: 'Aproveitar oportunidade sazonal específica do segmento',
      audience: 'Clientes comprando para data específica ou reposição sazonal',
      whyNow: seasonalExtra.why,
      evidence: [`Aderente ao nicho ${niche} e categorias cadastradas`],
      mechanic: 'checklist',
      conversion: 'whatsapp',
      artDirection: 'Superfície leve e divisórias claras por categoria',
      sections: makeExtraSections(seasonalExtra.id, seasonalExtra.title, primarySelector),
      offerReason: seasonalExtra.why,
      promotionIdeas: [],
    },
    {
      id: 'montador_kits',
      slug: 'monte-seu-kit',
      kind: 'experience',
      title: 'Monte seu Kit / Seleção Personalizada',
      purchaseJob: 'Combinar itens compatíveis sem errar na escolha',
      audience: 'Compradores de múltiplos itens ou presentes sob medida',
      whyNow: 'Facilita ticket maior combinando itens complementares do catálogo',
      evidence: [`Baseado nos SKUs reais da ${storeName}`],
      mechanic: 'kit',
      conversion: 'whatsapp',
      artDirection: 'Bancada de comparação limpa',
      sections: makeExtraSections('kit', 'Montador de Seleção', allSelector),
      offerReason: 'Aumenta conversão em compras combinadas sem confundir o cliente',
      promotionIdeas: [],
    },
    {
      id: 'guia_atendimento',
      slug: 'guia-de-escolha',
      kind: 'experience',
      title: 'Guia de Escolha & Dúvidas Técnicas',
      purchaseJob: 'Resolver insegurança antes do contato comercial',
      audience: 'Clientes com dúvidas sobre variações, medidas ou uso',
      whyNow: 'Reduz perguntas repetitivas e prepara pedido pronto no WhatsApp',
      evidence: ['Estruturado sobre especificações reais e perguntas frequentes'],
      mechanic: 'compare',
      conversion: 'quote',
      artDirection: 'Editorial claro com leitura à esquerda',
      sections: makeExtraSections('guia', 'Guia de Escolha', primarySelector),
      offerReason: 'Filtra clientes curiosos e acelera fechamento no WhatsApp',
      promotionIdeas: [],
    },
  ];

  const hypMechanics = ['browse', 'kit', 'checklist', 'kit', 'compare', 'detail', 'quote', 'contact'];
  const hypotheses = Array.from({ length: 8 }, (_, idx) => ({
    id: `hyp_${idx + 1}`,
    title: idx < 5 ? pages[idx].title : `Hipótese complementar ${idx + 1} para ${niche}`,
    mechanic: hypMechanics[idx],
    evidence: [`${briefInput.catalogContext.products.length} SKUs ativos em ${niche}`],
    scores: {
      niche: 5 - (idx % 2),
      intent: 4,
      data: briefInput.catalogContext.products.length > 0 ? 4 : 2,
      utility: 5 - (idx > 4 ? 2 : 0),
      difference: 4,
      season: idx === 1 || idx === 2 ? 5 : 3,
    },
    selectedPageId: idx < 5 ? pages[idx].id : null,
  }));

  const prodList = briefInput.catalogContext.products || [];
  const pricedCents = prodList
    .map((p) => Number(p.priceCents))
    .filter((v) => Number.isFinite(v) && v > 0)
    .sort((a, b) => a - b);
  const fmtBrl = (c) => `R$ ${(c / 100).toFixed(2).replace('.', ',')}`;
  const priceSpanText =
    pricedCents.length >= 2
      ? `${fmtBrl(pricedCents[0])} a ${fmtBrl(pricedCents[pricedCents.length - 1])}`
      : pricedCents.length === 1
        ? fmtBrl(pricedCents[0])
        : 'preços do catálogo';
  const catCount = Math.max(1, briefInput.catalogContext.categorySummaries.length);
  const missingPhotosCount = prodList.filter(
    (p) => !p.imageUrl && !(Array.isArray(p.galleryAssetKeys) && p.galleryAssetKeys.length > 0),
  ).length;

  const missingInfo = [];
  if (!briefInput.catalogContext.store.phoneE164) {
    missingInfo.push('WhatsApp comercial ainda não informado para publicar pedidos.');
  }
  if (prodList.length === 0) {
    missingInfo.push('Nenhum SKU cadastrado no catálogo; importe sua planilha antes de publicar.');
  } else if (missingPhotosCount > 0) {
    missingInfo.push(
      `${prodList.length} itens, ${missingPhotosCount} sem foto — suba a foto dos 5 mais vendidos primeiro.`,
    );
  }

  return {
    schemaVersion: 'cg/1.0',
    storeId: briefInput.storeId,
    catalogRevision: briefInput.catalogRevision,
    confirmedFacts: [
      `Marca: ${storeName} (${niche})`,
      `${prodList.length} item(ns) em ${catCount} grupo(s), faixa ${priceSpanText}`,
    ],
    inferences: [
      `Canal principal em ${briefInput.answers.commerceMode === 'whatsapp_direct' ? 'fechamento direto no WhatsApp' : 'sacola enviada ao WhatsApp'}`,
    ],
    brandDNA: {
      material: isStationery ? 'Papel encorpado e acabamento fosco' : 'Superfície clara de galeria comercial',
      physicalMetaphor: 'Vitrine organizada por giro de balcão e atendimento',
      shapeGrammar: ['Cantos 12px', 'Bordas finas 1px'],
      surface: '#FFFFFF',
      accent: '#0B4DB8',
      ink: '#0F172A',
      typography: 'Inter com títulos nítidos e preços tabulares',
      spacing: 'Ritmo aberto entre blocos',
      radius: '8px em controles, 12px em cartões',
      stroke: '1px neutro claro',
      shadow: 'Sombra discreta em camadas flutuantes',
      photoDirection: 'Fundo claro mantendo o produto em foco',
      motionCharacter: 'Transições curtas (160ms a 300ms)',
      copyVoice: 'Direta, comercial e com números reais',
    },
    hypotheses,
    pages,
    missingInformation: missingInfo,
    requiredAssetRoles: ['logo', 'hero', 'product', ...(briefInput.catalogContext.store.location.mode === 'physical' ? ['facade'] : [])],
    presentation: {
      understanding: [
        `${storeName} (${niche}): ${prodList.length} item(ns) em ${catCount} grupo(s), de ${priceSpanText}.`,
        missingPhotosCount > 0 && prodList.length > 0
          ? `Gap: ${prodList.length} itens e ${missingPhotosCount} sem foto. Suba as fotos dos 5 itens de maior saída primeiro.`
          : `Catálogo pronto com ${anchorSkus.length || Math.min(5, prodList.length)} item(ns) âncora priorizados na capa.`,
      ],
      mainExperience: `${storeName} abre com os ${Math.min(5, prodList.length) || 5} itens de maior saída e fecha o pedido no WhatsApp sem etapas soltas.`,
      sections: [
        { title: 'Capa', description: `${storeName} com produto âncora, faixa ${priceSpanText} e botão de pedido.`, benefit: 'Abertura imediata com âncora real' },
        { title: 'Grade de Produtos', description: `${prodList.length} item(ns) distribuídos em ${catCount} grupo(s) com filtro rápido.`, benefit: 'Leitura clara por categoria' },
        { title: 'Ofertas & Combos', description: `Destaques e kits para aumentar o valor médio no balcão e WhatsApp.`, benefit: 'Aumento de ticket por pedido' },
        { title: 'Fechamento & Pix', description: `Sacola com soma em reais, chave Pix confirmada e envio no WhatsApp.`, benefit: 'Pedido fechado sem fricção' },
        { title: 'Rodapé & Localização', description: `Endereço, horário de atendimento e canal oficial da loja.`, benefit: 'Confiança de loja local' },
      ],
      recommendations: [
        {
          title: 'Priorizar fotos dos 5 mais vendidos',
          description: missingPhotosCount > 0 && prodList.length > 0
            ? `Subir primeiro as fotos reais dos ${Math.min(5, prodList.length)} itens de maior saída entre os ${prodList.length} cadastrados.`
            : `Manter os ${Math.min(5, prodList.length) || 5} itens de maior saída no topo da capa.`,
          why: 'O topo da capa concentra os primeiros cliques do cliente.',
        },
        {
          title: 'Destacar combos por categoria',
          description: `Agrupar os ${prodList.length || 1} item(ns) nos ${catCount} grupo(s) da planilha para aumentar itens por sacola.`,
          why: 'Kits organizados elevam o valor médio por pedido.',
        },
        {
          title: 'Fechamento direto no WhatsApp',
          description: `Direcionar o botão principal de ${storeName} para confirmação de pedido e Pix em 1 toque.`,
          why: 'Menos etapas reduzem abandono antes do envio.',
        },
      ],
      visual: 'Fundo claro minimalista, contraste escuro para leitura e uma única cor de acento reservada aos botões de ação.',
      extras: pages.slice(1).map((pg) => ({
        pageId: pg.id,
        title: pg.title,
        description: pg.purchaseJob,
        why: pg.offerReason || pg.whyNow,
      })),
      approvalActions: ['approve', 'select_extras', 'revise'],
    },
  };
}

export async function compileIntentProposal({
  briefInput,
  fetchImpl = globalThis.fetch,
  skipGlm = false,
}) {
  const choice = getStageModelConfig('understanding');
  const provider = resolveAiProvider(choice.provider);
  const apiKey = String(provider.apiKey || '').trim();
  const base = String(provider.baseUrl || '').replace(/\/+$/, '');
  const endpointUrl = /\/chat\/completions$/i.test(base) ? base : `${base}/chat/completions`;
  const model = choice.model;
  if (!skipGlm && choice.provider === 'deepseek' && !apiKey) throw new Error('DEEPSEEK_API_KEY ausente para entendimento do negócio.');

  let candidate = null;
  let usedFallback = true;
  let modelUsed = 'deterministic-intent-compiler';

  if (!skipGlm && apiKey && endpointUrl && typeof fetchImpl === 'function') {
    try {
      const resp = await fetchImpl(endpointUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          temperature: 0.25,
          max_tokens: 2600,
          thinking: { type: 'disabled' },
          messages: [
            { role: 'system', content: readIntentPromptText() },
            { role: 'user', content: JSON.stringify(briefInput) },
          ],
        }),
        signal: AbortSignal.timeout(14_000),
      });
      if (resp.ok) {
        const payload = await resp.json().catch(() => null);
        const raw = String(payload?.choices?.[0]?.message?.content || '').trim();
        const cleaned = raw.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
        const parsed = JSON.parse(cleaned);
        if (validateCg1Artifact('proposal', parsed).ok) {
          candidate = parsed;
          usedFallback = false;
          modelUsed = model;
        }
      }
    } catch {
      // Fall back to deterministic validated proposal
    }
  }

  if (!candidate) {
    candidate = buildDeterministicProposalFallback(briefInput);
  }

  const check = validateCg1Artifact('proposal', candidate);
  if (!check.ok) {
    throw new Error(`Proposta CG/1.0 inválida: ${check.errors[0]?.message || 'erro de schema'}`);
  }

  return {
    ok: true,
    usedFallback,
    modelUsed,
    proposal: candidate,
  };
}

export async function approveProposalBrief({
  storeId = 'store_local',
  catalogRevision,
  proposal,
  answers,
  authorizedPageIds = ['home'],
  requestedChanges = [],
  directory,
  atomicWriteJson,
}) {
  const uniqueAuthorized = Array.from(new Set(['home', ...(Array.isArray(authorizedPageIds) ? authorizedPageIds : [])]));
  const extras = (proposal?.pages || []).slice(1, 5);
  const serviceOffers = extras.map((pg) => {
    const isAuthorized = uniqueAuthorized.includes(String(pg.id)) || uniqueAuthorized.includes(String(pg.slug));
    return {
      pageId: String(pg.id),
      priceCents: null,
      status: isAuthorized ? 'authorized' : 'quote',
    };
  });

  const cleanChanges = Array.isArray(requestedChanges)
    ? requestedChanges.map((s) => String(s || '').trim().slice(0, 240)).filter(Boolean)
    : requestedChanges
      ? [String(requestedChanges).trim().slice(0, 240)].filter(Boolean)
      : [];

  const briefRevision = stableHashHex({ proposal, answers, uniqueAuthorized });
  const approved = {
    schemaVersion: 'cg/1.0',
    storeId,
    catalogRevision: catalogRevision || proposal.catalogRevision,
    briefRevision,
    proposal,
    answers,
    approval: {
      status: 'approved',
      approvedAt: new Date().toISOString(),
      authorizedPageIds: uniqueAuthorized.slice(0, 5),
      requestedChanges: cleanChanges,
    },
    serviceOffers,
  };

  const check = validateCg1Artifact('approved-brief', approved);
  if (!check.ok) {
    throw new Error(`Aprovação CG/1.0 inválida: ${check.errors[0]?.message || 'erro de schema'}`);
  }

  if (directory && atomicWriteJson) {
    const outPath = path.join(directory, 'approved-brief.json');
    await serializeCreditOp(outPath, async () => {
      await atomicWriteJson(outPath, approved);
    });
  }

  return {
    ok: true,
    approvedBrief: approved,
  };
}

export async function handleCg1IntentRoutes(
  req,
  res,
  { root, user, directory, readJson, send, ApiError, loadProfileState, readJsonFile, atomicWriteJson, fetchImpl },
) {
  const url = new URL(req.url || '/', 'http://localhost');
  const pathname = url.pathname;
  if (!pathname.startsWith('/api/onboarding/cg1-')) return false;

  const sessionId = String(req.headers['x-cg-session-id'] || '').trim();
  const correlationId = String(req.headers['x-cg-correlation-id'] || '').trim();

  if (req.method === 'POST' && pathname === '/api/onboarding/cg1-proposal') {
    const body = await readJson(req, 4 * 1024 * 1024);
    const snap = await loadProfileState(user, directory).catch(() => null);
    const diskCatalogDoc = await readJsonFile(path.join(directory, 'catalog.json'), null);
    const baseProfile = snap?.current?.data || {};
    const storeProf = body?.storeProfile && typeof body.storeProfile === 'object' ? body.storeProfile : {};
    const liveProducts = Array.isArray(body?.catalogProducts) && body.catalogProducts.length > 0
      ? body.catalogProducts
      : Array.isArray(body?.catalogDoc?.products) && body.catalogDoc.products.length > 0
        ? body.catalogDoc.products
        : null;

    const mergedProfile = {
      ...baseProfile,
      business: {
        ...(baseProfile.business || {}),
        ...(storeProf.name ? { name: String(storeProf.name).trim() } : {}),
        ...(storeProf.segment ? { segment: String(storeProf.segment).trim() } : {}),
        ...(storeProf.description ? { description: String(storeProf.description).trim() } : {}),
        ...(storeProf.address ? { address: String(storeProf.address).trim() } : {}),
      },
      whatsapp: {
        ...(baseProfile.whatsapp || {}),
        ...(storeProf.phoneE164 ? { phoneE164: String(storeProf.phoneE164).trim() } : {}),
      },
      payment: {
        ...(baseProfile.payment || {}),
        ...(storeProf.pixKey ? { pixKey: String(storeProf.pixKey).trim() } : {}),
      },
      catalog: {
        ...(baseProfile.catalog || {}),
        products: liveProducts || baseProfile?.catalog?.products || [],
      },
    };

    const mergedCatalogDoc = {
      ...(diskCatalogDoc || {}),
      ...(body?.catalogDoc || {}),
      products: liveProducts || diskCatalogDoc?.products || mergedProfile.catalog.products || [],
      store: {
        ...(diskCatalogDoc?.store || {}),
        ...(storeProf.name ? { name: String(storeProf.name).trim() } : {}),
        ...(storeProf.segment ? { niche: String(storeProf.segment).trim() } : {}),
        ...(storeProf.description ? { description: String(storeProf.description).trim() } : {}),
        ...(storeProf.phoneE164 ? { phoneE164: String(storeProf.phoneE164).trim() } : {}),
        location: {
          ...(diskCatalogDoc?.store?.location || {}),
          ...(storeProf.address
            ? { mode: 'physical', address: String(storeProf.address).trim() }
            : {}),
        },
      },
    };

    const briefInput = buildCg1BriefInput({
      storeId: user.id,
      catalogDoc: mergedCatalogDoc,
      profile: mergedProfile,
      idea: body?.idea || '',
      answersRaw: body?.answers || {},
      referenceNotes: body?.referenceNotes || '',
    });

    const inputValid = validateCg1Artifact('brief-input', briefInput);
    if (!inputValid.ok) {
      throw new ApiError(400, `Brief inválido: ${inputValid.errors[0]?.message || 'campos incompletos'}`);
    }

    const compiled = await compileIntentProposal({
      briefInput,
      fetchImpl,
      skipGlm: Boolean(body?.skipGlm),
    });

    await atomicWriteJson(path.join(directory, 'brief-input.json'), briefInput);
    await atomicWriteJson(path.join(directory, 'proposal.json'), compiled.proposal);

    if (sessionId) {
      await appendSessionTimelineEvent({
        root,
        userId: user.id,
        sessionId,
        correlationId,
        actor: 'merchant',
        phase: 'F1_INTENT_PROPOSAL',
        event: 'proposal_compiled',
        status: 200,
        revisions: { catalogRevision: briefInput.catalogRevision },
        details: { modelUsed: compiled.modelUsed, pagesCount: compiled.proposal.pages.length },
      });
    }

    return send(res, 200, {
      ok: true,
      briefInput,
      ...compiled,
    });
  }

  if (req.method === 'POST' && pathname === '/api/onboarding/cg1-approve') {
    const body = await readJson(req, 1024 * 1024);
    const storedProposal = await readJsonFile(path.join(directory, 'proposal.json'), null);
    const storedBriefInput = await readJsonFile(path.join(directory, 'brief-input.json'), null);
    const proposal = body?.proposal || storedProposal;
    const answers = body?.answers || storedBriefInput?.answers;
    if (!proposal || !answers) {
      throw new ApiError(400, 'Gere a proposta da loja antes de aprovar.');
    }

    const approvedRes = await approveProposalBrief({
      storeId: user.id,
      catalogRevision: body?.catalogRevision || storedBriefInput?.catalogRevision || proposal.catalogRevision,
      proposal,
      answers,
      authorizedPageIds: Array.isArray(body?.authorizedPageIds) ? body.authorizedPageIds : ['home'],
      requestedChanges: body?.requestedChanges || [],
      directory,
      atomicWriteJson,
    });

    if (sessionId) {
      await appendSessionTimelineEvent({
        root,
        userId: user.id,
        sessionId,
        correlationId,
        actor: 'merchant',
        phase: 'F1_INTENT_PROPOSAL',
        event: 'proposal_approved_by_merchant',
        status: 200,
        revisions: {
          catalogRevision: approvedRes.approvedBrief.catalogRevision,
          briefRevision: approvedRes.approvedBrief.briefRevision,
        },
        details: { authorizedPageIds: approvedRes.approvedBrief.approval.authorizedPageIds },
      });
    }

    return send(res, 200, approvedRes);
  }

  return false;
}
