import type { CatalogProduct } from '@/schemas/profile.schema';
import type { BriefQuestionsJson } from '@/components/views/storefront/DynamicBriefQuestionsModal';

export interface PipelineBriefInput {
  businessName: string;
  segment: string;
  description: string;
  address: string;
  goalText: string;
  whatsapp: string;
  instagram?: string;
  pixKey: string;
  storefrontPhotoUrl?: string;
  logoUrl?: string;
  businessModel?: string;
  products: CatalogProduct[];
  answers: Record<string, unknown>;
  questionsJson: BriefQuestionsJson | null;
  extraPages: Array<{ slug: string; title: string; description?: string }>;
}

const EXTRA_IDS: Record<string, string> = {
  'campanha-natal': 'campanha_natal_presente',
  'campanha_natal_presente': 'campanha_natal_presente',
  'combo-vip-upsell': 'combo_vip_upsell',
  'combo_vip_upsell': 'combo_vip_upsell',
  'oferta-entrada-downsell': 'oferta_entrada_downsell',
  'oferta_entrada_downsell': 'oferta_entrada_downsell',
};

export function buildPipelineBrief(input: PipelineBriefInput) {
  const items: CatalogProduct[] = input.products.filter((p) => p.active !== false).slice(0, 500);
  const matrixQuestion = input.questionsJson?.questions.find((q) => q.type === 'service_price_matrix' || q.type === 'catalog_or_table_ingest');
  const matrixLines = String(matrixQuestion ? input.answers[matrixQuestion.id] || '' : '').split('\n').map((line) => line.trim()).filter(Boolean).slice(0, 500);
  const catalogOverrides = new Map(matrixLines.map((line) => {
    const [name, price, duration] = line.split('|').map((part) => part.trim());
    const numeric = price?.match(/(\d+(?:[.,]\d{2}))/);
    return [name?.toLocaleLowerCase('pt-BR'), { priceCents: numeric ? Math.round(Number(numeric[1].replace(',', '.')) * 100) : null, duration }] as const;
  }).filter(([name]) => Boolean(name)));
  const questionAnswers = Object.fromEntries(
    (input.questionsJson?.questions || []).map((q) => [q.title, input.answers[q.id] ?? '']),
  );
  const allAnswers = { ...questionAnswers, ...input.answers };
  const answerText = JSON.stringify(allAnswers);
  const segmentText = input.segment.toLocaleLowerCase('pt-BR');
  const architecture = /moda|roupa|joia|acess[oó]rio|boutique|alfaiataria/i.test(segmentText)
    ? 'moda_lookbook'
    : /pet|banho|tosa|animal/i.test(segmentText) || input.businessModel === 'hibrido'
      ? 'palco_duplo'
      : 'editorial_servicos';
  const qByType = (type: string) => input.questionsJson?.questions.find((q) => q.type === type);
  const answerForType = (type: string) => String(input.answers[qByType(type)?.id || ''] || '').trim();
  const teamRows = answerForType('team_roster').split('\n').map((line) => line.split('|').map((part) => part.trim())).filter((parts) => parts[0]);
  const proofText = answerForType('media_upload').replace(/\s*·\s*foto real anexada/i, '').trim();
  const mechanismText = `${input.goalText} ${answerText}`;
  const mechanismType = /malinha/i.test(mechanismText) ? 'malinha_em_casa'
    : /t[aá]xi.?dog/i.test(mechanismText) ? 'taxi_dog'
      : /agenda|agendar|consulta|hor[aá]rio/i.test(mechanismText) ? 'agendamento_whatsapp'
        : 'pedido_whatsapp';
  const pieces = mechanismText.match(/(?:at[eé]\s*)?(\d{1,2})\s*pe[çc]as/i);
  const pixDiscount = answerText.match(/(?:pix|desconto)[^\d]{0,28}(\d{1,2})\s*%/i);
  const names = items.map((p) => p.name);
  return {
    schema: 'companygen-architect-input/v1',
    schemaVersion: 'cg-storebrief/3.0',
    nichoArquitetura: architecture,
    businessModel: input.businessModel || 'produtos',
    dataAtualContexto: new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric' }).format(new Date()),
    mecanicaConversao: {
      tipo: mechanismType,
      ...(pieces ? { limitePecas: Math.min(30, Number(pieces[1])) } : {}),
      ctaPrincipal: mechanismType === 'agendamento_whatsapp' ? 'Agendar pelo WhatsApp' : 'Conversar pelo WhatsApp',
    },
    empresa: {
      nome: input.businessName.slice(0, 120),
      segmento: input.segment.slice(0, 160),
      cidade: (input.address.match(/(?:,|\/)\s*([^,/]+)(?:\/[A-Z]{2})?$/)?.[1] || '').trim().slice(0, 100),
      endereco: input.address.slice(0, 240),
      whatsapp: input.whatsapp,
      ...(teamRows.length ? { equipe: teamRows.slice(0, 20).map(([nome, funcao, sla]) => ({ nome: nome.slice(0, 120), ...(funcao ? { funcao: funcao.slice(0, 120) } : {}), ...(sla ? { sla: sla.slice(0, 120) } : {}) })) } : {}),
      ...(proofText ? { registroOuProva: proofText.slice(0, 500) } : {}),
      heroPhotoUrl: input.storefrontPhotoUrl || null,
      logoUrl: input.logoUrl || null,
      instagram: (input.instagram || '').slice(0, 80),
      sobreALoja: input.description.slice(0, 600),
      diferenciais: [input.goalText, ...Object.values(allAnswers).flatMap((v) => Array.isArray(v) ? v : [])]
        .map((v) => String(v).trim()).filter(Boolean).slice(0, 6).map((v) => v.slice(0, 160)),
    },
    pagamento: {
      aceitaPix: Boolean(input.pixKey),
      descontoPixPercent: pixDiscount ? Math.min(50, Number(pixDiscount[1])) : 0,
      aceitaCartao: /cart[aã]o|cr[eé]dito|parcel/i.test(answerText),
      parcelasSemJuros: 1,
      aceitaDinheiro: /dinheiro|esp[eé]cie/i.test(answerText),
    },
    entrega: {
      entregaHabilitada: /entrega|delivery|envio/i.test(`${input.description} ${answerText}`),
      retiradaHabilitada: /retirada|balc[aã]o|loja/i.test(`${input.description} ${answerText}`),
      prazoLabel: (String(allAnswers.q_5 || input.goalText || 'A combinar pelo WhatsApp')).slice(0, 120),
    },
    onboarding: {
      objetivoDaPagina: input.goalText.slice(0, 500),
      temFotosReais: Boolean(input.storefrontPhotoUrl || items.some((p) => p.imageUrl)),
      estiloVisual: input.questionsJson?.contextSummaryPt?.slice(0, 300) || '',
      respostasEspecificas: allAnswers,
    },
    catalogo: (items.length ? items : [{ sku: 'SERV-01', name: input.description || input.segment, category: input.segment, description: input.description, priceCents: 0, stock: 0, variation: 'Padrão', imageUrl: '', itensInclusosKit: [], prazoOuDuracao: '', trackStock: false }]).map((p, idx) => ({
      sku: String(p.sku || `ITEM-${idx + 1}`).slice(0, 64),
      nome: String(p.name || names[idx] || input.segment).slice(0, 200),
      categoria: String(p.category || 'Geral').slice(0, 80),
      descricao: String(p.description || '').slice(0, 600),
      especificacoes: (p.itensInclusosKit || []).slice(0, 5).map((s) => s.slice(0, 80)),
      precoCentavos: catalogOverrides.get(p.name.toLocaleLowerCase('pt-BR'))?.priceCents ?? (p.priceCents > 0 ? p.priceCents : null),
      unidadeVenda: String(catalogOverrides.get(p.name.toLocaleLowerCase('pt-BR'))?.duration || p.prazoOuDuracao || p.variation || 'unidade').slice(0, 40),
      estoque: p.trackStock ? p.stock : null,
      variacoes: [String(p.variation || 'Padrão').slice(0, 60)],
      fotoRealUrl: p.imageUrl || null,
      ...(p.variation && p.variation !== 'Padrão' ? { tamanhos: String(p.variation).split(/[,;/]/).map((v) => v.trim()).filter(Boolean).slice(0, 24) } : {}),
    })),
    paginasSolicitadas: [
      { id: 'vitrine', titulo: 'Vitrine Principal', objetivo: input.goalText.slice(0, 300) },
      ...input.extraPages.slice(0, 4).map((p) => ({ id: EXTRA_IDS[p.slug] || p.slug, titulo: p.title.slice(0, 80), objetivo: String(p.description || '').slice(0, 300) })),
    ],
  };
}

export function selectedPipelineExtraIds(pages: PipelineBriefInput['extraPages']): string[] {
  return pages.map((p) => EXTRA_IDS[p.slug] || p.slug);
}
