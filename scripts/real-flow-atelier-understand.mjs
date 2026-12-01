import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { callGlmCompletion, understandBusinessWithGlm } from '../server/lib/store-pipeline.mjs';
import { StoreBriefSchema } from '../shared/store-brief/store-brief-schema.mjs';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const artifactDir = path.join(repo, 'scratch', 'real-flow-atelier');
const [example, questions] = await Promise.all([
  readFile(path.join(artifactDir, 'source-section1.json'), 'utf8').then(JSON.parse),
  readFile(path.join(artifactDir, 'questions.json'), 'utf8').then(JSON.parse),
]);
const catalogoConfirmado = example.catalogo.map((item) => ({
  sku: item.sku, nome: item.nome, categoria: 'Moda Feminina', descricao: item.descricao,
  especificacoes: [], precoCentavos: item.precoCentavos, unidadeVenda: 'peça', estoque: null,
  variacoes: item.tamanhos, fotoRealUrl: item.fotoRealUrl,
  ...(item.destaque ? { destaque: item.destaque } : {}), tamanhos: item.tamanhos,
}));
StoreBriefSchema.parse({ empresa: example.empresa, catalogo: catalogoConfirmado });
const answers = {
  q_1: 'Foto real da coleção: URL enviada no catálogo. Há medidas reais do P ao GG e primeira troca grátis. Fotos da fachada/ambiente e registro da empresa não foram informados; não criar espaços reservados.',
  q_2: 'Conjunto Alfaiataria Linho | R$ 299,00 | P, M, G, GG; Vestido Midi Linho | R$ 239,00 | P, M, G; Camisa Oversized Algodão Egípcio | R$ 189,00 | P, M, G, GG. A camisa é a opção de menor preço. Margem de lucro não informada; não afirmar qual peça dá mais lucro.',
  q_3: 'A dúvida principal é acertar o tamanho sem provar. A malinha em casa sem taxa permite escolher até 4 peças. Primeira troca grátis em até 7 dias. Medidas reais do P ao GG.',
  q_4: 'Camila Duarte e Bia Martins são os nomes informados da equipe. Funções, especialidades e tempo de resposta no WhatsApp não foram informados; não inventar.',
  q_5: 'Malinha em casa sem taxa em Goiânia, até 4 peças. Primeira troca grátis em até 7 dias. WhatsApp 5562999990000. Pix, cartão, parcelamento, ajuste e prazo de entrega não foram confirmados; omitir essas condições.',
};
const input = {
  primeiraTela: {
    businessModel: 'produtos', nome: example.empresa.nome, segmento: example.empresa.segmento,
    descricao: 'Moda feminina em linho e alfaiataria, com malinha em casa sem taxa em Goiânia.',
    objetivo: 'Apresentar a coleção real e receber pedidos de malinha pelo WhatsApp.',
    endereco: `${example.empresa.endereco}, ${example.empresa.cidade}`, whatsapp: example.empresa.whatsapp,
    heroPhotoUrl: example.empresa.heroPhotoUrl,
    equipe: example.empresa.equipe,
    registroOuProva: example.empresa.registroOuProva,
    diferenciais: example.empresa.diferenciais,
    mecanicaConversao: example.mecanicaConversao,
  },
  catalogoConfirmado,
  perguntasERespostas: questions.questions.map((question) => ({ id: question.id, type: question.type, title: question.title, answer: answers[question.id] })),
  telasEscolhidas: [
    { id: 'vitrine', titulo: 'Vitrine Principal', objetivo: 'Apresentar a coleção de linho e receber pedidos de malinha pelo WhatsApp.' },
    { id: 'campanha_natal_presente', titulo: 'Vale-Presente', objetivo: 'Oferecer presente com itens reais do catálogo.' },
    { id: 'combo_vip_upsell', titulo: 'Combo VIP', objetivo: 'Comparar compra avulsa e combinação de peças sem inventar desconto.' },
    { id: 'oferta_entrada_downsell', titulo: 'Oferta de Entrada', objetivo: 'Começar pela peça de menor preço, sem alterar seu valor.' },
  ],
};
if (input.perguntasERespostas.length !== 5 || input.perguntasERespostas.some((q) => !q.answer)) throw new Error('Faltam respostas.');
await writeFile(path.join(artifactDir, 'understanding-input.json'), JSON.stringify(input, null, 2));
if (process.argv.includes('--preflight')) {
  console.log(JSON.stringify({ ok: true, name: input.primeiraTela.nome, questions: input.perguntasERespostas.length, skus: input.catalogoConfirmado.map((item) => item.sku), extras: input.telasEscolhidas.map((page) => page.id) }));
  process.exit(0);
}
const result = await understandBusinessWithGlm({ input, userId: 'real-flow-atelier', completionFn: async (args) => {
  if (process.argv.includes('--from-raw')) return { content: await readFile(path.join(artifactDir, 'understanding-raw.txt'), 'utf8'), model: 'zai-org/GLM-5.3', provider: 'runpod', usage: null, elapsedMs: 0 };
  const response = await callGlmCompletion(args);
  await writeFile(path.join(artifactDir, 'understanding-raw.txt'), response.content);
  return response;
} });
await writeFile(path.join(artifactDir, 'understanding-result.json'), JSON.stringify(result, null, 2));
if (result.status !== 'ready') throw new Error(`Entendimento pediu mais dados: ${result.questionToMerchant}`);
const brief = StoreBriefSchema.parse(result.storeBrief);
const facts = { name: brief.empresa.nome, phone: brief.empresa.whatsapp, skus: brief.catalogo.map((item) => ({ sku: item.sku, price: item.precoCentavos, variations: item.variacoes })), mechanism: brief.mecanicaConversao, payment: brief.pagamento, delivery: brief.entrega, extras: brief.paginasSolicitadas.map((p) => p.id), answers: Object.keys(brief.onboarding.respostasEspecificas) };
console.log(JSON.stringify({ ok: true, model: result.model, usage: result.usage, facts }, null, 2));
