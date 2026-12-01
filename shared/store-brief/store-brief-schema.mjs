import { z } from 'zod';

// A resposta estruturada da IA usa null para fatos opcionais desconhecidos.
// Para campos que ja possuem default, trate null como ausencia do dado.
const unknownUsesDefault = (schema) => z.preprocess((value) => value === null ? undefined : value, schema);

export const ExtractedProductSchema = z.object({
  sku: z.string().min(1).max(64),
  nome: z.string().min(1).max(200),
  marca: z.string().max(100).optional(),
  apresentacao: z.string().max(100).optional(),
  classeVenda: z.enum(['mip', 'prescricao', 'nao_medicamento', 'desconhecido']).optional(),
  categoria: z.string().min(1).max(80).default('Geral'),
  descricao: z.string().max(600).default(''),
  especificacoes: z.array(z.string().max(80)).max(5).default([]),
  precoCentavos: z.number().int().nonnegative().nullable(),
  unidadeVenda: z.string().max(40).default('unidade'),
  estoque: z.number().int().nonnegative().nullable().default(null),
  variacoes: z.array(z.string().max(60)).min(1).max(12).default(['Padrão']),
  fotoRealUrl: z.string().nullable().default(null),
  destaque: z.string().max(160).optional(),
  tamanhos: z.array(z.string().max(40)).max(24).optional(),
  papel: z.enum(['entrada', 'alta_margem', 'recorrente', 'principal']).optional(),
  avaliacao: z
    .object({
      nota: z.number().min(1).max(5),
      totalAvaliacoes: z.number().int().nonnegative(),
      depoimentoDestaque: z.string().max(300).optional(),
    })
    .optional(),
});

export const ExtractedCatalogSchema = z.object({
  schema: z.string().default('companygen-catalog-extracted/v1'),
  totalItens: z.number().int().nonnegative(),
  categoriasDetectadas: z.array(z.string()).default([]),
  itensSemPreco: z.number().int().nonnegative().default(0),
  catalogo: z.array(ExtractedProductSchema).min(1).max(500),
});

export const StoreBriefSchema = z.object({
  schema: z.string().default('companygen-architect-input/v1'),
  schemaVersion: z.string().default('cg-storebrief/3.0'),
  nichoArquitetura: z.string().max(80).optional(),
  businessModel: z.string().max(40).optional(),
  dataAtualContexto: z.string().default(''),
  empresa: z.object({
    nome: z.string().min(1).max(120),
    segmento: z.string().min(1).max(160),
    cidade: unknownUsesDefault(z.string().max(100).default('')),
    endereco: unknownUsesDefault(z.string().max(240).default('')),
    googleMapsUrl: unknownUsesDefault(z.string().max(400).default('')),
    horario: unknownUsesDefault(z.string().max(120).default('')),
    whatsapp: z.string().min(8).max(24),
    equipe: z.union([
      z.string().max(500),
      z.array(z.object({ nome: z.string().max(120), funcao: z.string().max(120).optional(), sla: z.string().max(120).optional() })).max(20),
    ]).optional(),
    registroOuProva: z.string().max(500).optional(),
    heroPhotoUrl: z.string().max(3_000_000).nullable().optional(),
    logoUrl: z.string().max(3_000_000).nullable().optional(),
    instagram: z.string().max(80).optional(),
    sobreALoja: unknownUsesDefault(z.string().max(600).default('')),
    diferenciais: unknownUsesDefault(z.array(z.string().max(160)).max(6).default([])),
    faq: unknownUsesDefault(
      z.array(z.object({ q: z.string().max(200), a: z.string().max(400) }))
        .max(8)
        .default([]),
    ),
  }),
  mecanicaConversao: z.object({
    tipo: z.string().min(1).max(80),
    limitePecas: z.number().int().nonnegative().max(30).optional(),
    ctaPrincipal: z.string().max(160).optional(),
  }).passthrough().optional(),
  pagamento: z.object({
    aceitaPix: unknownUsesDefault(z.boolean().default(false)),
    descontoPixPercent: unknownUsesDefault(z.number().min(0).max(50).default(0)),
    aceitaCartao: unknownUsesDefault(z.boolean().default(false)),
    parcelasSemJuros: unknownUsesDefault(z.number().int().min(1).max(24).default(1)),
    aceitaDinheiro: unknownUsesDefault(z.boolean().default(false)),
  }).prefault({}),
  entrega: z.object({
    entregaHabilitada: unknownUsesDefault(z.boolean().default(false)),
    retiradaHabilitada: unknownUsesDefault(z.boolean().default(false)),
    taxaPadraoCentavos: unknownUsesDefault(z.number().int().nonnegative().default(0)),
    freteGratisAcimaCentavos: unknownUsesDefault(z.number().int().nonnegative().default(0)),
    prazoLabel: unknownUsesDefault(z.string().max(120).default('')),
  }).prefault({}),
  onboarding: z.object({
    comoClienteCompra: unknownUsesDefault(z.string().max(120).default('contato_whatsapp')),
    mecanicaPromocional: unknownUsesDefault(z.string().max(80).default('nenhuma_confirmada')),
    permiteAssinatura: unknownUsesDefault(z.boolean().default(false)),
    objetivoDaPagina: unknownUsesDefault(z.string().max(500).default('')),
    temFotosReais: unknownUsesDefault(z.boolean().default(false)),
    estiloVisual: unknownUsesDefault(z.string().max(300).default('')),
    respostasEspecificas: unknownUsesDefault(z.record(z.string(), z.unknown()).default({})),
  }).prefault({}),
  catalogo: z.array(ExtractedProductSchema).min(1).max(500),
  paginasSolicitadas: z
    .array(
      z.object({
        id: z.string().min(1).max(64),
        titulo: z.string().min(1).max(80),
        objetivo: z.string().max(300),
      }),
    )
    .min(1)
    .max(5)
    .prefault([{ id: 'vitrine', titulo: 'Vitrine Principal', objetivo: 'Apresentar ofertas reais e facilitar o contato pelo WhatsApp' }]),
});

export const WhatsappMoldeItemSchema = z.object({
  id: z.string().min(1).max(80),
  gatilho: z.string().max(240).optional(),
  objecaoCliente: z.string().max(240).optional(),
  baloes: z.array(z.string().min(1).max(320)).min(1).max(3),
  midiaSku: z.string().nullable().default(null),
  link: z.string().nullable().default(null),
  funcao: z.string().min(1).max(64),
});

export const WhatsappPack30Schema = z.object({
  schema: z.string().default('companygen-whatsapp-pack/v2'),
  empresa: z.string().min(1),
  padroes: z.array(WhatsappMoldeItemSchema).length(10),
  especificasDaPagina: z.array(WhatsappMoldeItemSchema).length(10),
  objecoes: z.array(WhatsappMoldeItemSchema).length(10),
});

export function parseStrictJsonFromLlm(rawText = '') {
  const raw = String(rawText || '').trim();
  if (!raw) return null;
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : raw;
  const start = candidate.indexOf('{');
  if (start < 0) return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let index = start; index < candidate.length; index += 1) {
    const char = candidate[index];
    if (inString) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') inString = false;
    } else if (char === '"') inString = true;
    else if (char === '{') depth += 1;
    else if (char === '}' && --depth === 0) return JSON.parse(candidate.slice(start, index + 1));
  }
  return null;
}
