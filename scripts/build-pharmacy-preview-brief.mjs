import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { StoreBriefSchema } from '../shared/store-brief/store-brief-schema.mjs';
import { assessGenerationReadiness } from '../server/lib/pipeline-generation-audit.mjs';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(repo, 'scratch', 'pharmacy-prompt-preview');
const catalogo = JSON.parse(await readFile(path.join(out, 'catalogo-200-fotografado.json'), 'utf8'));
const logo = await readFile(path.join(repo, 'scratch', 'real-flow-farmacia-200', 'logo.svg'), 'utf8');
const brief = StoreBriefSchema.parse({
  schema: 'companygen-architect-input/v1', schemaVersion: 'cg-storebrief/3.0',
  nichoArquitetura: 'farmacia_varejo', businessModel: 'produtos', dataAtualContexto: 'prévia demonstrativa',
  empresa: {
    nome: 'Farmácia Vale Claro', segmento: 'Farmácia e drogaria', cidade: 'Curitiba',
    endereco: '', horario: '', whatsapp: '5500000000000',
    logoUrl: `data:image/svg+xml;base64,${Buffer.from(logo).toString('base64')}`,
    heroPhotoUrl: null,
    sobreALoja: 'Encontre a embalagem exata pelo nome ou código e confirme preço, disponibilidade e condições diretamente com a farmácia.',
    diferenciais: ['Busca por nome, marca e código', 'Fotos vinculadas aos produtos', 'Consulta direta pelo WhatsApp'],
    faq: [{ q: 'Os preços e o estoque estão confirmados?', a: 'Nesta prévia, confirme preço e disponibilidade com a farmácia antes de fechar o pedido.' }],
  },
  mecanicaConversao: { tipo: 'consulta_produto_whatsapp', ctaPrincipal: 'Consultar produto no WhatsApp' },
  pagamento: { aceitaPix: false, descontoPixPercent: 0, aceitaCartao: false, parcelasSemJuros: 1, aceitaDinheiro: false },
  entrega: { entregaHabilitada: false, retiradaHabilitada: false, taxaPadraoCentavos: 0, freteGratisAcimaCentavos: 0, prazoLabel: '' },
  onboarding: {
    comoClienteCompra: 'buscar_produto_e_consultar_whatsapp', mecanicaPromocional: 'nenhuma', permiteAssinatura: false,
    objetivoDaPagina: 'Encontrar um produto específico e consultar a farmácia com o nome e código corretos.',
    temFotosReais: true,
    respostasEspecificas: {
      q_1: { pergunta: 'Quais fotos reais estão disponíveis?', resposta: '200 imagens de embalagens vinculadas ao código de barras do mesmo produto; logo da marca disponível. Fachada e equipe não informadas.' },
      q_2: { pergunta: 'Como é o catálogo?', resposta: '200 itens em sete categorias; 20 registros identificados como medicamentos. Classe de venda não confirmada; não promover nem recomendar por sintoma.' },
      q_3: { pergunta: 'Qual a dúvida do comprador?', resposta: 'Encontrar exatamente a apresentação desejada e consultar disponibilidade, preço e exigências com a farmácia.' },
      q_4: { pergunta: 'Quem atende?', resposta: 'Nomes, registro profissional, endereço e horário não foram informados; omitir da página.' },
      q_5: { pergunta: 'Como o pedido segue?', resposta: 'Clique no produto envia nome e SKU ao WhatsApp. Pagamento, entrega e retirada não informados; consultar no atendimento.' },
    },
  },
  catalogo,
  paginasSolicitadas: [{ id: 'vitrine', titulo: 'Vitrine da farmácia', objetivo: 'Buscar embalagens e consultar produtos' }],
});
const audit = assessGenerationReadiness(brief);
await writeFile(path.join(out, 'store-brief-fotografado.json'), JSON.stringify(brief, null, 2));
await writeFile(path.join(out, 'context-audit.json'), JSON.stringify(audit, null, 2));
console.log(JSON.stringify({ ok: audit.ok, context: audit.context, issues: audit.issues }, null, 2));
