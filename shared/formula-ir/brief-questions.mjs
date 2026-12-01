import { z } from 'zod';
import { classifyBusinessArchetype } from './spreadsheet-intelligence.mjs';

/**
 * Motor de Perguntas Dinamicas em JSON (DOC 02).
 * O GLM analisa pedido + catalogo + Instagram e emite ate 5 perguntas ricas tipadas.
 * Cada pergunta carrega `mapsToTarget` indicando onde a resposta ancora na pagina final.
 */

export const BriefQuestionOptionSchema = z.object({
  id: z.string().min(1).max(64),
  label: z.string().min(1).max(80),
  hint: z.string().max(120).optional(),
  badge: z.string().max(32).optional(),
});

export const BriefQuestionItemSchema = z.object({
  id: z.string().min(2).max(64),
  order: z.number().int().min(1).max(5).default(1),
  type: z.enum([
    'single_choice_cards',
    'multi_select_chips',
    'short_text_input',
    'anchor_sku_picker',
    'metric_pair_input',
    'media_upload',
    'catalog_or_table_ingest',
    'service_price_matrix',
    'team_roster',
    'multi_chips',
  ]),
  maxSelections: z.number().int().min(1).max(6).optional(),
  title: z.string().min(6).max(320),
  helperText: z.string().max(220).default(''),
  placeholder: z.string().max(140).optional(),
  recommendedDefault: z.union([z.string(), z.array(z.string()), z.record(z.string(), z.string())]).optional(),
  options: z.array(BriefQuestionOptionSchema).max(8).optional(),
  optionsFromCatalog: z.boolean().optional(),
  fields: z
    .array(
      z.object({
        key: z.string().min(1).max(40),
        label: z.string().min(1).max(50),
        default: z.string().max(80).default(''),
      }),
    )
    .max(3)
    .optional(),
  rows: z.array(z.record(z.string(), z.unknown())).max(12).optional(),
  mapsToTarget: z.string().min(3).max(120),
});

export const BriefQuestionsJsonSchema = z.object({
  schemaVersion: z.string().default('1.0'),
  detectedNiche: z.string().min(2).max(80),
  recommendedCampaignTheme: z.enum(['evergreen', 'natal', 'black_friday', 'consultorio']).default('evergreen'),
  contextSummaryPt: z.string().min(10).max(320),
  businessCardPreview: z.object({ titulo: z.string().max(100).default('Ficha do Negócio'), pilares: z.array(z.string().max(120)).max(6).default([]) }).optional(),
  questions: z.array(BriefQuestionItemSchema).min(1).max(5),
});

const normalizeCatalogPhrase = (value) => String(value || '').normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().replace(/\s+/g, ' ');

function matchesCatalogName(content, name) {
  const normalized = normalizeCatalogPhrase(name);
  if (!normalized) return false;
  if (` ${content} `.includes(` ${normalized} `)) return true;
  const words = normalized.split(' ');
  const width = Math.min(3, words.length);
  if (width < 2) return false;
  for (let index = 0; index <= words.length - width; index += 1) {
    const phrase = words.slice(index, index + width).join(' ');
    if (` ${content} `.includes(` ${phrase} `)) return true;
  }
  return false;
}

export function inspectPersonalizedBriefQuestions(value, products = []) {
  const parsed = BriefQuestionsJsonSchema.safeParse(value);
  if (!parsed.success) return { ok: false, issues: ['JSON de perguntas inválido.'] };
  const questions = parsed.data.questions;
  const issues = [];
  if (questions.length !== 5 || new Set(questions.map((item) => item.id)).size !== 5) issues.push('A IA precisa entregar cinco perguntas distintas.');
  const text = JSON.stringify(parsed.data).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  if (/opcao contextual|pergunta especifica sobre|prefiro digitar um por um|espaco reservado/i.test(text)) issues.push('A IA copiou o esqueleto ou uma pergunta genérica.');
  const niche = String(parsed.data.detectedNiche || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const questionText = questions.map((item) => `${item.title} ${item.helperText || ''} ${(item.options || []).map((option) => option.label).join(' ')}`).join(' ').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  if (!/farmacia|drogaria/.test(niche) && /medicamento|receita medica/.test(questionText)) issues.push('As perguntas receberam detalhes de farmácia em outro nicho.');
  if (!/pet|animal|veterinar/.test(niche) && /taxi dog/.test(questionText)) issues.push('As perguntas receberam logística de pet shop em outro nicho.');
  if (!/advoc|juridic/.test(niche) && /\boab\b/.test(questionText)) issues.push('As perguntas receberam credencial jurídica em outro nicho.');
  const catalogEvidence = questions.map((question) => {
    const content = normalizeCatalogPhrase(`${question.title} ${question.helperText || ''} ${(question.options || []).map((option) => option.label).join(' ')}`);
    const matchedItems = products.filter((item) => matchesCatalogName(content, item?.nome || item?.name))
      .map((item) => String(item?.nome || item?.name)).slice(0, 3);
    const matchedCategories = [...new Set(products.map((item) => String(item?.categoria || item?.category || '').trim()))]
      .filter((category) => normalizeCatalogPhrase(category).length >= 5 && ` ${content} `.includes(` ${normalizeCatalogPhrase(category)} `)).slice(0, 3);
    return { questionId: question.id, matchedItems, matchedCategories };
  });
  if (products.length && catalogEvidence.filter((entry) => entry.matchedItems.length || entry.matchedCategories.length).length < 2) {
    issues.push('Menos de duas perguntas citam categorias ou itens reais do catálogo.');
  }
  return { ok: issues.length === 0, issues, questionsJson: parsed.data, catalogEvidence };
}

/**
 * Gera um .json contextualizado (1..5 perguntas) quando o GLM esta indisponivel ou como seed para o analisador.
 */
export function generateContextualBriefQuestions({
  profile = {},
  campaignTheme = 'evergreen',
  userPrompt = '',
  pageGoal = 'home',
} = {}) {
  const businessName = String(profile?.business?.name || 'Sua Loja').trim();
  const segment = String(profile?.business?.segment || '').trim();
  const products = Array.isArray(profile?.catalog?.products) ? profile.catalog.products.filter((p) => p?.active !== false) : [];
  const cats = Array.from(new Set(products.map((p) => String(p.category || '').trim()).filter(Boolean))).slice(0, 6);
  const firstSku = products[0];
  const inferredArchetype = classifyBusinessArchetype({ segment, storeName: businessName, products });
  const resolvedNiche =
    inferredArchetype.archetype !== 'varejo_geral'
      ? inferredArchetype.nicheLabel
      : segment || inferredArchetype.nicheLabel || 'Comércio Autoral';
  const isClinic =
    campaignTheme === 'consultorio' ||
    inferredArchetype.archetype === 'saude_clinica' ||
    (/fisio|clínic|clinica|estétic|estetica|odonto|psic|consult/i.test(`${segment} ${userPrompt} ${businessName}`) &&
      inferredArchetype.archetype !== 'farmacia_drogaria');
  const isChristmas = campaignTheme === 'natal' || /natal|fim de ano|dezembro|cesta/i.test(`${userPrompt} ${pageGoal}`);
  const isBlackFriday = campaignTheme === 'black_friday' || /black|drop|queima|lote/i.test(`${userPrompt} ${pageGoal}`);

  const detectedTheme = isClinic ? 'consultorio' : isChristmas ? 'natal' : isBlackFriday ? 'black_friday' : 'evergreen';

  if (isClinic) {
    const defaultAreas = cats.length >= 2 ? cats.slice(0, 4) : ['Joelho & Ligamentos', 'Coluna & Lombar', 'Ombro', 'Tornozelo'];
    return BriefQuestionsJsonSchema.parse({
      schemaVersion: '1.0',
      detectedNiche: segment || 'Atendimento Clínico & Especializado',
      recommendedCampaignTheme: 'consultorio',
      contextSummaryPt: `${businessName}: página consultiva com mapa interativo de queixas, especialistas e placar de resultados.`,
      questions: [
        {
          id: 'q_focus_areas',
          order: 1,
          type: 'multi_select_chips',
          maxSelections: 4,
          title: 'Quais 3 a 4 queixas ou áreas mais procuradas devem abrir o mapa interativo?',
          helperText: 'Cada chip selecionado vira uma região clicável com roteiro em 3 fases.',
          recommendedDefault: defaultAreas,
          options: defaultAreas.map((a, idx) => ({ id: `area_${idx + 1}`, label: a, badge: idx === 0 ? 'Principal' : undefined })),
          mapsToTarget: 'sections[clinic_symptom_map].tabs',
        },
        {
          id: 'q_hero_promise',
          order: 2,
          type: 'short_text_input',
          title: 'Qual promessa concreta diferencia o primeiro atendimento na clínica?',
          helperText: 'Substitui qualquer frase genérica no subtítulo de abertura e card de avaliação.',
          placeholder: 'Ex: 60 min de avaliação funcional com plano por escrito no mesmo dia',
          recommendedDefault: 'Avaliação funcional de 60 minutos com laudo claro e plano escrito em fases.',
          mapsToTarget: 'sections[hero].subheadline',
        },
        ...(products.length > 0
          ? [
              {
                id: 'q_anchor_service',
                order: 3,
                type: 'anchor_sku_picker',
                title: 'Qual atendimento abre no card escuro "Comece por aqui"?',
                helperText: 'Ficará em destaque tanto na Hero quanto na tabela de preços.',
                recommendedDefault: String(firstSku?.sku || firstSku?.id || ''),
                optionsFromCatalog: true,
                mapsToTarget: 'dossier.flagshipProduct',
              },
            ]
          : []),
        {
          id: 'q_case_numbers',
          order: products.length > 0 ? 4 : 3,
          type: 'metric_pair_input',
          title: 'Qual evolução real em números podemos destacar no placar Antes → Depois?',
          helperText: 'Ex.: amplitude de movimento, escala de dor ou taxa de retorno.',
          fields: [
            { key: 'beforeLabel', label: 'Antes', default: 'Dor 7/10 nos treinos' },
            { key: 'afterLabel', label: 'Depois', default: 'Retorno completo em 8 sem.' },
          ],
          mapsToTarget: 'sections[clinic_case_scoreboard].cases[0]',
        },
        {
          id: 'q_booking_policy',
          order: products.length > 0 ? 5 : 4,
          type: 'single_choice_cards',
          title: 'Qual facilidade de pagamento ou convênio destacar abaixo dos planos?',
          helperText: 'Alimenta o quadro 2×2 de garantias para eliminar objeção de preço.',
          recommendedDefault: 'nota_reembolso',
          options: [
            { id: 'nota_reembolso', label: 'Nota fiscal para reembolso no convênio', hint: 'Ideal para atendimentos particulares premium' },
            { id: 'pix_pacote', label: 'Desconto direto no Pix à vista', hint: 'Incentiva fechamento imediato do programa' },
            { id: 'remarcacao_livre', label: 'Remarcação flexível em até 24h', hint: 'Reduz hesitação no primeiro agendamento' },
          ],
          mapsToTarget: 'sections[clinic_pricing_tiers].guaranteeFocus',
        },
      ],
    });
  }

  const campaignNameLabel =
    detectedTheme === 'natal'
      ? 'Campanha de Natal & Fim de Ano'
      : detectedTheme === 'black_friday'
        ? 'Campanha Relâmpago'
        : 'Vitrine Principal';

  const topGroupNames = cats.slice(0, 3).join(', ') || 'catálogo principal';
  const isPharmacy = inferredArchetype.archetype === 'farmacia_drogaria';
  const firstProdName = String(firstSku?.name || 'item principal').trim();

  return BriefQuestionsJsonSchema.parse({
    schemaVersion: '1.0',
    detectedNiche: resolvedNiche,
    recommendedCampaignTheme: detectedTheme,
    contextSummaryPt: `${businessName} (${resolvedNiche}): ${products.length} itens em ${topGroupNames}.`,
    questions: [
      {
        id: 'q_campaign_angle',
        order: 1,
        type: 'single_choice_cards',
        title: isPharmacy
          ? `Dos ${products.length} itens, qual canal puxa mais pedido em ${businessName}?`
          : `Qual prioridade abre os ${products.length} itens de ${businessName}?`,
        helperText: 'Define o botão principal da capa sem duplicar caminhos.',
        recommendedDefault: 'beneficio_pix_prazo',
        options: isPharmacy
          ? [
              { id: 'beneficio_pix_prazo', label: 'Balcão e entrega rápida no WhatsApp', hint: 'Foco em giro diário com Pix direto' },
              { id: 'lote_limitado', label: 'Receita médica e atendimento assistido', hint: 'Orientação no WhatsApp antes do fechamento' },
              { id: 'presente_autoral', label: 'Kits de higiene, vitaminas e dermocosméticos', hint: 'Agrupa itens recorrentes por categoria' },
            ]
          : [
              { id: 'beneficio_pix_prazo', label: 'Pedido direto no WhatsApp com Pix', hint: 'Sacola rápida para decisão em 1 toque' },
              { id: 'lote_limitado', label: 'Destaques de giro com estoque real', hint: 'Mostra os itens que mais saem no topo' },
              { id: 'presente_autoral', label: 'Kits e combinações prontas', hint: 'Eleva o valor médio por pedido' },
            ],
        mapsToTarget: 'sections[hero].headlineAngle',
      },
      {
        id: 'q_layout_direction',
        order: 2,
        type: 'single_choice_cards',
        title: 'Quantas colunas prefere na grade principal da vitrine?',
        helperText: 'Define quantos produtos cabem na primeira dobra do celular.',
        recommendedDefault: products.length <= 6 ? 'centered_editorial' : 'split_showcase',
        options: [
          { id: 'split_showcase', label: 'Grade compacta com 2 colunas no celular', hint: 'Mostra mais itens de uma vez' },
          { id: 'centered_editorial', label: 'Capa em destaque com 3 colunas no desktop', hint: 'Equilibra leitura e amplitude' },
        ],
        mapsToTarget: 'sections[hero].direction.textAnchor',
      },
      ...(products.length > 0
        ? [
            {
              id: 'q_anchor_sku',
              order: 3,
              type: 'anchor_sku_picker',
              title: `Qual dos ${products.length} itens abrir primeiro na capa (${firstProdName})?`,
              helperText: 'O primeiro item lidera a capa da loja.',
              recommendedDefault: String(firstSku?.sku || firstSku?.id || ''),
              optionsFromCatalog: true,
              mapsToTarget: 'dossier.flagshipProduct',
            },
          ]
        : []),
      {
        id: 'q_promo_mechanic',
        order: products.length > 0 ? 4 : 3,
        type: 'metric_pair_input',
        title: 'Qual faixa de ticket médio e desconto no Pix deseja aplicar?',
        helperText: 'Define se a capa mostra item unitário ou combo.',
        fields: [
          { key: 'discountPercent', label: 'Desconto Pix (%)', default: '5' },
          { key: 'deadlineLabel', label: 'Prazo ou janela', default: isPharmacy ? 'Entrega hoje no bairro' : 'Condição da semana' },
        ],
        mapsToTarget: 'sections[promo].terms',
      },
      {
        id: 'q_main_objection',
        order: products.length > 0 ? 5 : 4,
        type: 'short_text_input',
        title: isPharmacy
          ? 'Qual orientação de balcão precisa aparecer logo na abertura?'
          : 'Qual informação evita dúvida antes de fechar no WhatsApp?',
        helperText: 'Entra em 1 linha abaixo da capa.',
        placeholder: isPharmacy ? 'Ex: Entrega rápida no bairro ou retirada no balcão' : 'Ex: Prazo de entrega e retirada no balcão',
        recommendedDefault: `Retirada no balcão ou entrega combinada pelo WhatsApp da ${businessName}.`,
        mapsToTarget: 'sections[hero].subheadline',
      },
    ],
  });
}

const VALID_Q_TYPES = new Set([
  'single_choice_cards',
  'multi_select_chips',
  'short_text_input',
  'anchor_sku_picker',
  'metric_pair_input',
  'media_upload',
  'catalog_or_table_ingest',
  'service_price_matrix',
  'team_roster',
  'multi_chips',
]);
const VALID_THEMES = new Set(['evergreen', 'natal', 'black_friday', 'consultorio']);

export function parseOrRepairBriefQuestionsJson(rawData, fallbackContext = {}) {
  const direct = BriefQuestionsJsonSchema.safeParse(rawData);
  if (direct.success) {
    return { valid: true, usedFallback: false, data: direct.data };
  }

  if (rawData && typeof rawData === 'object' && Array.isArray(rawData.questions) && rawData.questions.length > 0) {
    const cleanedQuestions = rawData.questions
      .slice(0, 5)
      .map((q, idx) => {
        if (!q || typeof q !== 'object') return null;
        const title = String(q.title || '').trim().slice(0, 320);
        if (title.length < 4) return null;
        const rawType = String(q.type || 'single_choice_cards').trim();
        const opts = Array.isArray(q.options)
          ? q.options
              .slice(0, 8)
              .map((o, oIdx) => {
                if (typeof o === 'string') {
                  const lbl = o.trim().slice(0, 80);
                  return lbl ? { id: `opt_${idx + 1}_${oIdx + 1}`, label: lbl } : null;
                }
                if (!o || typeof o !== 'object') return null;
                const label = String(o.label || o.title || o.id || '').trim().slice(0, 80);
                if (!label) return null;
                const optId = String(o.id || `opt_${idx + 1}_${oIdx + 1}`).trim().slice(0, 64) || `opt_${idx + 1}_${oIdx + 1}`;
                const hint = typeof o.hint === 'string' && o.hint.trim() ? o.hint.trim().slice(0, 120) : undefined;
                const badge = typeof o.badge === 'string' && o.badge.trim() ? o.badge.trim().slice(0, 32) : undefined;
                return { id: optId, label, ...(hint ? { hint } : {}), ...(badge ? { badge } : {}) };
              })
              .filter(Boolean)
          : [];
        const safeType = VALID_Q_TYPES.has(rawType)
          ? rawType
          : opts.length > 0
            ? 'single_choice_cards'
            : 'short_text_input';
        const qId = String(q.id || `glm_q_${idx + 1}`).trim().slice(0, 64);
        const mapsToTarget = String(q.mapsToTarget || 'hero.subtitle').trim().slice(0, 120);
        return {
          id: qId.length >= 2 ? qId : `glm_q_${idx + 1}`,
          order: Math.min(5, Math.max(1, Number.isInteger(q.order) ? q.order : idx + 1)),
          type: safeType,
          ...(q.maxSelections ? { maxSelections: Math.min(6, Math.max(1, Math.round(Number(q.maxSelections)))) } : {}),
          title: title.length >= 6 ? title : `${title} (?)`,
          helperText: String(q.helperText || '').trim().slice(0, 220),
          ...(typeof q.placeholder === 'string' && q.placeholder.trim() ? { placeholder: q.placeholder.trim().slice(0, 140) } : {}),
          ...(q.recommendedDefault !== undefined ? { recommendedDefault: q.recommendedDefault } : {}),
          ...(opts.length > 0 ? { options: opts } : {}),
          ...(Array.isArray(q.rows) ? { rows: q.rows.slice(0, 12) } : {}),
          ...(Array.isArray(q.fields) ? { fields: q.fields.slice(0, 3).map((field) => ({ key: String(field.key || 'item').slice(0, 40), label: String(field.label || 'Campo').slice(0, 50), default: String(field.default || '').slice(0, 80) })) } : {}),
          mapsToTarget: mapsToTarget.length >= 3 ? mapsToTarget : 'hero.subtitle',
        };
      })
      .filter(Boolean);

    if (cleanedQuestions.length > 0) {
      const storeLabel = String(fallbackContext?.profile?.business?.name || 'Loja').trim();
      const rawNiche = String(rawData.detectedNiche || fallbackContext?.profile?.business?.segment || 'Negócio Local').trim().slice(0, 80);
      const rawTheme = String(rawData.recommendedCampaignTheme || '').trim();
      const rawSummary = String(rawData.contextSummaryPt || '').trim().slice(0, 320);
      const repairedCandidate = {
        schemaVersion: '1.0',
        detectedNiche: rawNiche.length >= 2 ? rawNiche : 'Comércio Local',
        recommendedCampaignTheme: VALID_THEMES.has(rawTheme) ? rawTheme : 'evergreen',
        contextSummaryPt:
          rawSummary.length >= 10
            ? rawSummary
            : `Perguntas personalizadas para ${storeLabel} com foco em conversão.`,
        ...(rawData.businessCardPreview ? { businessCardPreview: rawData.businessCardPreview } : {}),
        questions: cleanedQuestions,
      };
      const repaired = BriefQuestionsJsonSchema.safeParse(repairedCandidate);
      if (repaired.success) {
        return { valid: true, usedFallback: false, data: repaired.data };
      }
    }
  }

  return {
    valid: false,
    usedFallback: true,
    data: generateContextualBriefQuestions(fallbackContext),
    issues: direct.error.issues.slice(0, 4),
  };
}

export function formatBriefAnswersForPrompt(answers = {}, questionsJson = null) {
  const entries = Object.entries(answers || {}).filter(([, val]) => {
    if (val === null || val === undefined) return false;
    if (typeof val === 'string') return val.trim().length > 0;
    if (Array.isArray(val)) return val.length > 0;
    if (typeof val === 'object') return Object.keys(val).length > 0;
    return true;
  });
  if (entries.length === 0) return '';

  const qById = new Map((questionsJson?.questions || []).map((q) => [q.id, q]));
  const lines = entries.map(([qId, val]) => {
    const q = qById.get(qId);
    const serialized = typeof val === 'string' ? val : JSON.stringify(val);
    return `  <answer id="${qId}" target="${q?.mapsToTarget || 'general'}">${serialized}</answer>`;
  });

  return `<enriched_merchant_brief>\n${lines.join('\n')}\n</enriched_merchant_brief>`;
}

export function parseBrlToCents(raw) {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw >= 0 ? Math.round(raw * 100) : null;
  }
  const clean = String(raw).trim();
  if (!clean) return null;
  const normalized = clean
    .replace(/R\$/gi, '')
    .replace(/\s+/g, '')
    .replace(/\.(?=\d{3}(?:[,.]|$))/g, '')
    .replace(',', '.');
  const num = Number(normalized.replace(/[^\d.-]/g, ''));
  if (!Number.isFinite(num) || num < 0) return null;
  return Math.round(num * 100);
}

export function evaluateCarouselCondition(rule, answers = {}, context = {}) {
  const productsCount = Number(context.productsCount || 0);
  const promotionsCount = Number(context.promotionsCount || 0);
  const channels = Array.isArray(answers?.cg1_channels) ? answers.cg1_channels : [];
  const hasPhysical = channels.some(
    (c) => String(c).toLowerCase().includes('físic') || String(c).toLowerCase().includes('physical'),
  );

  switch (rule) {
    case 'hasCatalogProducts':
      return productsCount > 0;
    case 'hasPromotions':
      return promotionsCount > 0;
    case 'channelIncludesPhysical':
      return hasPhysical;
    case 'always':
    default:
      return true;
  }
}

export function buildThreeScreenCarouselSeed({ catalogDoc = null, profile = {} } = {}) {
  const products = Array.isArray(catalogDoc?.products)
    ? catalogDoc.products
    : Array.isArray(profile?.catalog?.products)
      ? profile.catalog.products
      : [];
  const promotions = Array.isArray(catalogDoc?.promotions) ? catalogDoc.promotions : [];
  const firstProduct = products[0];
  const hasAddress = Boolean(String(profile?.business?.address || catalogDoc?.store?.location?.address || '').trim());

  const context = {
    productsCount: products.length,
    promotionsCount: promotions.length,
  };

  const storeTitle = String(profile?.business?.name || 'Sua Loja').trim();
  const isFarmacia = classifyBusinessArchetype({
    segment: profile?.business?.segment || '',
    storeName: storeTitle,
    products,
  }).archetype === 'farmacia_drogaria';
  const distinctGroups = Array.from(new Set(products.map((p) => String(p.category || p.categoryId || '').trim()).filter(Boolean))).slice(0, 3);
  const groupsSummary = distinctGroups.length > 0 ? distinctGroups.join(', ') : 'catálogo principal';

  const screens = [
    {
      screenNumber: 1,
      id: 'screen_1_intent',
      title: 'Paleta & Destaque da Capa',
      subtitle: `${storeTitle} · ${products.length || 0} itens (${groupsSummary}).`,
      questions: [
        {
          id: 'cg1_goals',
          screenNumber: 1,
          order: 1,
          type: 'multi_select_chips',
          maxSelections: 3,
          required: true,
          optional: false,
          conditionalRule: 'always',
          title: `O que a capa de ${storeTitle} precisa gerar primeiro?`,
          helperText: '3 caminhos MECE para não dividir a atenção.',
          recommendedDefault: ['Receber pedidos direto no WhatsApp'],
          options: [
            { id: 'catalog', label: 'Receber pedidos direto no WhatsApp' },
            { id: 'kits', label: 'Montar combos e kits' },
            { id: 'quote', label: 'Facilitar orçamentos rápidos' },
          ],
          mapsToTarget: 'briefInput.answers.goals',
        },
        {
          id: 'cg1_audiences',
          screenNumber: 1,
          order: 2,
          type: 'multi_select_chips',
          maxSelections: 3,
          required: true,
          optional: false,
          conditionalRule: 'always',
          title: isFarmacia
            ? 'Quem mais compra na farmácia hoje?'
            : 'Quem compra primeiro na loja?',
          helperText: 'Define o tom do título principal.',
          recommendedDefault: ['Clientes da cidade e bairro'],
          options: [
            { id: 'local', label: 'Clientes da cidade e bairro' },
            { id: 'empresas', label: 'Empresas e escritórios' },
            { id: 'familias', label: 'Famílias e reposição diária' },
          ],
          mapsToTarget: 'briefInput.answers.audiences',
        },
        {
          id: 'cg1_anchor_skus',
          screenNumber: 1,
          order: 3,
          type: 'anchor_sku_picker',
          maxSelections: 5,
          required: false,
          optional: true,
          conditionalRule: 'hasCatalogProducts',
          optionsFromCatalog: true,
          title: `Qual dos ${products.length} itens vai em 1º lugar na capa?`,
          helperText: 'O primeiro item puxa a decisão logo na abertura.',
          recommendedDefault: firstProduct ? [String(firstProduct.sku || firstProduct.id)] : [],
          mapsToTarget: 'briefInput.answers.anchorSkus',
        },
        {
          id: 'cg1_budget_band',
          screenNumber: 1,
          order: 4,
          type: 'metric_pair_input',
          required: false,
          optional: true,
          conditionalRule: 'always',
          title: 'Faixa de preço que mais gira no pedido:',
          helperText: 'Define se a capa mostra item unitário ou kit.',
          fields: [
            { key: 'minBrl', label: 'A partir de (R$)', default: '19,90' },
            { key: 'maxBrl', label: 'Até (R$)', default: '180,00' },
          ],
          mapsToTarget: 'briefInput.answers.budgetBandCents',
        },
        {
          id: 'cg1_promotions',
          screenNumber: 1,
          order: 5,
          type: 'single_choice_cards',
          required: false,
          optional: true,
          conditionalRule: 'hasPromotions',
          title: 'Como exibir ofertas da planilha?',
          helperText: 'Apenas valores confirmados entram na capa.',
          recommendedDefault: 'confirmed_only',
          options: [
            { id: 'confirmed_only', label: 'Mostrar apenas promoções já confirmadas na planilha', hint: 'Preços fiéis ao catálogo' },
            { id: 'bundle_consult', label: 'Montar sugestões de combos para fechar no WhatsApp', hint: 'Mantém preço unitário' },
          ],
          mapsToTarget: 'briefInput.answers.activePromotionIds',
        },
      ],
    },
    {
      screenNumber: 2,
      id: 'screen_2_operations',
      title: 'Quem Compra & Onde Atende',
      subtitle: 'Canal de fechamento e volume diário da operação.',
      questions: [
        {
          id: 'cg1_channels',
          screenNumber: 2,
          order: 1,
          type: 'multi_select_chips',
          maxSelections: 3,
          required: true,
          optional: false,
          conditionalRule: 'always',
          title: 'O cliente fecha no WhatsApp, no balcão ou no site?',
          helperText: 'Define o botão principal de cada cartão.',
          recommendedDefault: hasAddress
            ? ['WhatsApp direto', 'Loja física / Balcão']
            : ['WhatsApp direto'],
          options: [
            { id: 'whatsapp', label: 'WhatsApp direto' },
            { id: 'physical', label: 'Loja física / Balcão' },
            { id: 'online', label: 'Site e envio nacional' },
          ],
          mapsToTarget: 'briefInput.answers.channels',
        },
        {
          id: 'cg1_location',
          screenNumber: 2,
          order: 2,
          type: 'short_text_input',
          required: false,
          optional: true,
          conditionalRule: 'channelIncludesPhysical',
          title: 'Confirme bairro e cidade da loja física:',
          helperText: 'Alimenta o pin do mapa e a retirada no balcão.',
          placeholder: 'Ex: Setor Norte, Planaltina/GO',
          recommendedDefault: String(profile?.business?.address || ''),
          mapsToTarget: 'briefInput.catalogContext.store.location',
        },
        {
          id: 'cg1_commerce_mode',
          screenNumber: 2,
          order: 3,
          type: 'single_choice_cards',
          required: true,
          optional: false,
          conditionalRule: 'always',
          title: 'Como o pedido fecha no final?',
          helperText: 'Organiza a sacola e o botão de envio.',
          recommendedDefault: 'cart',
          options: [
            { id: 'cart', label: 'Sacola somada enviada ao WhatsApp', hint: 'Ideal para vários itens no pedido' },
            { id: 'direct', label: 'Conversar item por item no WhatsApp', hint: isFarmacia ? 'Melhor para receita e dúvidas de balcão' : 'Melhor para venda assistida' },
            { id: 'whatsapp_direct', label: 'Orçamento rápido em 1 clique', hint: 'Para pedidos sob medida' },
          ],
          mapsToTarget: 'briefInput.answers.commerceMode',
        },
        {
          id: 'cg1_delivery_lead_time',
          screenNumber: 2,
          order: 4,
          type: 'single_choice_cards',
          required: false,
          optional: true,
          conditionalRule: 'always',
          title: 'Prazo padrão de entrega ou retirada:',
          helperText: 'Evita dúvida de prazo antes do Pix.',
          recommendedDefault: 'Mesmo dia na cidade ou retirada rápida no balcão',
          options: [
            { id: 'same_day', label: 'Mesmo dia na cidade ou retirada rápida no balcão', hint: 'Mais conversão imediata' },
            { id: '1_to_3_days', label: 'Entrega combinada entre 1 e 3 dias úteis', hint: 'Agenda e rota planejada' },
            { id: 'scheduled', label: 'Sob encomenda ou horário marcado', hint: 'Produção ou atendimento local' },
          ],
          mapsToTarget: 'briefInput.answers.deliveryLeadTime',
        },
        {
          id: 'cg1_visual_tone',
          screenNumber: 2,
          order: 5,
          type: 'single_choice_cards',
          required: false,
          optional: true,
          conditionalRule: 'always',
          title: 'Ritmo visual da grade de produtos:',
          helperText: 'Fundo claro mantido com leitura rápida no celular.',
          recommendedDefault: 'Galeria clara editorial com foco em foto do produto',
          options: [
            { id: 'editorial', label: 'Galeria clara editorial com foco em foto do produto', hint: 'Limpo e sem poluição' },
            { id: 'compact', label: 'Catálogo ágil 2 colunas no celular para giro rápido', hint: 'Mais produtos visíveis' },
            { id: 'consultive', label: 'Vitrine com comparação técnica por item', hint: 'Ajuda em dosagem e variação' },
          ],
          mapsToTarget: 'briefInput.answers.visualTone',
        },
      ],
    },
    {
      screenNumber: 3,
      id: 'screen_3_media_extras',
      title: 'Fechamento & Imagens IA',
      subtitle: 'Regras visuais e páginas adicionais.',
      questions: [
        {
          id: 'cg1_image_policy',
          screenNumber: 3,
          order: 1,
          type: 'single_choice_cards',
          required: true,
          optional: false,
          conditionalRule: 'always',
          title: 'Quando gerar imagens com IA?',
          helperText: 'Nenhuma foto de produto nasce sem seu clique.',
          recommendedDefault: 'on_click',
          options: [
            { id: 'on_click', label: 'Só quando eu clicar em Gerar com IA no card', hint: 'Recomendado — controle total' },
            { id: 'auto_hero', label: 'Gerar a capa da loja e manter produtos sob clique', hint: 'Acelera abertura' },
          ],
          mapsToTarget: 'briefInput.answers.imagePolicy',
        },
        {
          id: 'cg1_image_rights',
          screenNumber: 3,
          order: 2,
          type: 'single_choice_cards',
          required: true,
          optional: false,
          conditionalRule: 'always',
          title: 'Autorização das fotos e logotipo:',
          helperText: 'Libera publicação pública imediata.',
          recommendedDefault: 'confirmed',
          options: [
            { id: 'confirmed', label: 'Confirmo autorização das fotos e marca enviadas', hint: 'Publicação direta' },
            { id: 'placeholder_only', label: 'Vou subir as fotos reais dos 5 campeões depois', hint: 'Espaços reservados proporcionais' },
          ],
          mapsToTarget: 'briefInput.answers.imageRightsConfirmed',
        },
        {
          id: 'cg1_do_not_include',
          screenNumber: 3,
          order: 3,
          type: 'short_text_input',
          required: false,
          optional: true,
          conditionalRule: 'always',
          title: isFarmacia
            ? 'Alguma restrição sobre receita ou entrega para bloquear?'
            : 'O que NÃO pode aparecer na vitrine?',
          helperText: 'Bloqueio aplicado na capa e nas mensagens.',
          placeholder: isFarmacia ? 'Ex: Nunca prometer medicamento controlado sem retenção de receita' : 'Ex: Nunca prometer frete grátis sem pedido mínimo',
          recommendedDefault: '',
          mapsToTarget: 'briefInput.answers.doNotInclude',
        },
        {
          id: 'cg1_page_interests',
          screenNumber: 3,
          order: 4,
          type: 'multi_select_chips',
          maxSelections: 3,
          required: false,
          optional: true,
          conditionalRule: 'always',
          title: 'Telas extras recomendadas para o plano:',
          helperText: 'Cada tela extra aparece no carrinho da etapa seguinte.',
          recommendedDefault: ['Monte seu Kit'],
          options: [
            { id: 'monte-seu-kit', label: 'Monte seu Kit' },
            { id: 'sazonal', label: 'Campanha Sazonal do Nicho' },
            { id: 'guia-de-escolha', label: 'Guia de Escolha e Dúvidas' },
          ],
          mapsToTarget: 'briefInput.answers.pageInterests',
        },
        {
          id: 'cg1_reference_notes',
          screenNumber: 3,
          order: 5,
          type: 'short_text_input',
          required: false,
          optional: true,
          conditionalRule: 'always',
          title: 'Instrução extra para a consultoria montar sua loja:',
          helperText: 'Opcional.',
          placeholder: 'Ex: Priorizar entrega no bairro e destaque nos 5 mais vendidos',
          recommendedDefault: '',
          mapsToTarget: 'briefInput.referenceNotes',
        },
      ],
    },
  ];

  return { screens, context };
}

export function filterVisibleCarouselQuestions(screens = [], answers = {}, context = {}) {
  return (Array.isArray(screens) ? screens : []).map((scr) => ({
    ...scr,
    visibleQuestions: (Array.isArray(scr.questions) ? scr.questions : []).filter((q) =>
      evaluateCarouselCondition(q.conditionalRule || 'always', answers, context),
    ),
  }));
}

export function normalizeCarouselAnswersToCg1(answers = {}, catalogProducts = [], customNotes = {}) {
  const goalMap = {
    'Receber pedidos direto no WhatsApp': 'catalog',
    'Montar combos e kits': 'kits',
    'Facilitar orçamentos rápidos': 'quote',
    'Agendar horários ou visitas': 'booking',
    'Recompra para clientes antigos': 'repeat',
    'Trazer pessoas para a loja física': 'physical_visit',
  };
  const channelMap = {
    'WhatsApp direto': 'whatsapp',
    'Loja física / Balcão': 'physical',
    'Site e envio nacional': 'online',
  };

  const validSkus = new Set((catalogProducts || []).map((p) => String(p.sku || p.id)).filter(Boolean));
  const rawAnchor = answers.cg1_anchor_skus;
  const anchorSkus = (Array.isArray(rawAnchor) ? rawAnchor : rawAnchor ? [rawAnchor] : [])
    .map((s) => String(s || '').trim())
    .filter((s) => validSkus.has(s));

  const rawGoals = Array.isArray(answers.cg1_goals) ? answers.cg1_goals : [];
  const goals = rawGoals
    .map((g) => goalMap[g] || g)
    .filter((g) => ['catalog', 'kits', 'quote', 'booking', 'repeat', 'physical_visit'].includes(g));

  const rawChannels = Array.isArray(answers.cg1_channels) ? answers.cg1_channels : [];
  const channels = rawChannels
    .map((c) => channelMap[c] || c)
    .filter((c) => ['whatsapp', 'physical', 'online'].includes(c));

  const budgetRaw = answers.cg1_budget_band && typeof answers.cg1_budget_band === 'object' ? answers.cg1_budget_band : {};
  const minCents = parseBrlToCents(budgetRaw.minBrl ?? budgetRaw.minCents);
  let maxCents = parseBrlToCents(budgetRaw.maxBrl ?? budgetRaw.maxCents);
  if (minCents !== null && maxCents !== null && maxCents < minCents) maxCents = minCents;

  const extraCustomNotes = Object.entries(customNotes || {})
    .map(([, val]) => String(val || '').trim())
    .filter(Boolean);
  const referenceNotes = [String(answers.cg1_reference_notes || '').trim(), ...extraCustomNotes]
    .filter(Boolean)
    .join(' · ')
    .slice(0, 1200);

  return {
    goals: goals.length > 0 ? goals : ['catalog'],
    audiences: Array.isArray(answers.cg1_audiences) ? answers.cg1_audiences : [],
    anchorSkus,
    activePromotionIds: [],
    imagePolicy: answers.cg1_image_policy === 'auto_hero' ? 'auto_hero' : 'on_click',
    imageRightsConfirmed: answers.cg1_image_rights !== 'placeholder_only',
    channels: channels.length > 0 ? channels : ['whatsapp'],
    pageInterests: Array.isArray(answers.cg1_page_interests) ? answers.cg1_page_interests : [],
    doNotInclude: String(answers.cg1_do_not_include || '')
      .split(/[,;\n]+/)
      .map((s) => s.trim())
      .filter(Boolean),
    budgetBandCents: { minCents, maxCents },
    commerceMode: ['cart', 'direct', 'whatsapp_direct'].includes(answers.cg1_commerce_mode)
      ? answers.cg1_commerce_mode
      : 'cart',
    deliveryLeadTime: String(answers.cg1_delivery_lead_time || '').trim(),
    visualTone: String(answers.cg1_visual_tone || '').trim(),
    locationHint: String(answers.cg1_location || '').trim(),
    referenceNotes,
  };
}
