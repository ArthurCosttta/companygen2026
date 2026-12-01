import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { callGlmCompletion, understandBusinessWithGlm, buildCompletePackage } from '../server/lib/store-pipeline.mjs';
import { getActivePrompt } from '../server/lib/prompt-registry.mjs';
import { parseStrictJsonFromLlm, StoreBriefSchema } from '../shared/store-brief/store-brief-schema.mjs';
import { parseOrRepairBriefQuestionsJson } from '../shared/formula-ir/brief-questions.mjs';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(repo, 'scratch', 'real-flow-farmacia-200');
await mkdir(out, { recursive: true });
const stage = process.argv[2] || 'preflight';

const logo = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 740 190" role="img" aria-label="Farmácia Vale Claro"><rect width="740" height="190" rx="32" fill="#073d39"/><g transform="translate(30 27)"><rect x="0" y="0" width="136" height="136" rx="28" fill="#d6f4e8"/><path d="M56 20h24v36h36v24H80v36H56V80H20V56h36z" fill="#0b7668"/><path d="M87 44c9-14 19-17 31-16-2 14-11 23-28 25" fill="none" stroke="#75c9a2" stroke-width="7" stroke-linecap="round"/></g><text x="195" y="84" font-family="Georgia,serif" font-size="59" fill="#f5fff8">vale claro</text><text x="199" y="127" font-family="Arial,sans-serif" font-size="21" letter-spacing="7" fill="#a4e3cb">FARMÁCIA</text></svg>`;
const logoUrl = `data:image/svg+xml;base64,${Buffer.from(logo).toString('base64')}`;
const groups = [
  ['Higiene pessoal', ['Sabonete líquido neutro', 'Sabonete em barra vegetal', 'Desodorante roll-on sem perfume', 'Desodorante aerosol fresh', 'Shampoo suave diário', 'Condicionador hidratação leve', 'Hidratante corporal sem perfume', 'Hidratante corporal aveia', 'Álcool gel 70%', 'Lenço umedecido adulto', 'Algodão em discos', 'Hastes flexíveis', 'Creme para mãos', 'Creme para pés', 'Óleo corporal amêndoas', 'Esfoliante corporal suave', 'Sabonete íntimo neutro', 'Talco para pés', 'Espuma de banho suave', 'Kit higiene viagem']],
  ['Cuidado facial', ['Gel de limpeza facial', 'Água micelar', 'Hidratante facial leve', 'Hidratante facial noturno', 'Protetor labial sem cor', 'Protetor labial manteiga de cacau', 'Sérum hidratante', 'Máscara facial hidratante', 'Creme de limpeza facial', 'Tônico facial sem álcool', 'Demaquilante bifásico', 'Discos de limpeza facial', 'Creme para área dos olhos', 'Balm facial', 'Gel pós-sol facial', 'Loção facial calmante', 'Sabonete facial espuma', 'Hidratante facial em bastão', 'Kit facial essencial', 'Lenços de limpeza facial']],
  ['Cabelos', ['Shampoo cabelos normais', 'Shampoo cabelos secos', 'Shampoo cabelos oleosos', 'Condicionador cabelos normais', 'Condicionador cabelos secos', 'Máscara capilar nutritiva', 'Creme para pentear', 'Leave-in leve', 'Óleo capilar vegetal', 'Sérum de pontas', 'Spray desembaraçante', 'Shampoo infantil suave', 'Condicionador infantil suave', 'Pente de dentes largos', 'Escova de cabelo macia', 'Touca de banho reutilizável', 'Kit shampoo e condicionador', 'Máscara capilar hidratação', 'Creme de tratamento capilar', 'Shampoo a seco']],
  ['Saúde bucal', ['Escova dental macia', 'Escova dental extra macia', 'Escova dental infantil', 'Creme dental menta suave', 'Creme dental infantil', 'Fio dental encerado', 'Fita dental', 'Enxaguante bucal sem álcool', 'Enxaguante bucal menta', 'Escova interdental fina', 'Escova interdental média', 'Limpador de língua', 'Estojo para escova', 'Porta fio dental', 'Kit viagem bucal', 'Refil de escova elétrica', 'Escova dental elétrica', 'Creme dental sensibilidade', 'Creme dental branqueador', 'Floss picks']],
  ['Proteção solar', ['Protetor solar facial FPS 30', 'Protetor solar facial FPS 50', 'Protetor solar corporal FPS 30', 'Protetor solar corporal FPS 50', 'Protetor solar infantil FPS 50', 'Protetor solar em bastão FPS 50', 'Protetor solar toque seco FPS 50', 'Protetor solar com cor FPS 50', 'Protetor labial FPS 30', 'Protetor labial FPS 50', 'Loção pós-sol', 'Gel pós-sol', 'Hidratante pós-sol', 'Spray solar corporal FPS 30', 'Spray solar corporal FPS 50', 'Protetor solar mineral FPS 50', 'Protetor solar mãos FPS 30', 'Kit praia FPS 50', 'Necessaire solar', 'Protetor solar esportivo FPS 50']],
  ['Bebê e maternidade', ['Fralda descartável tamanho P', 'Fralda descartável tamanho M', 'Fralda descartável tamanho G', 'Lenço umedecido bebê', 'Sabonete líquido bebê', 'Shampoo bebê suave', 'Hidratante bebê suave', 'Creme preventivo de assaduras', 'Algodão bebê', 'Cotonete bebê', 'Mamadeira 150 ml', 'Mamadeira 250 ml', 'Chupeta silicone 0-6 meses', 'Chupeta silicone 6-18 meses', 'Escova de mamadeira', 'Bolsa térmica leite', 'Absorvente para seios', 'Protetor de seios', 'Toalha umedecida bebê', 'Kit banho bebê']],
  ['Primeiros socorros', ['Curativo adesivo pequeno', 'Curativo adesivo médio', 'Curativo adesivo grande', 'Gaze estéril 10 unidades', 'Gaze estéril 20 unidades', 'Fita microporosa', 'Esparadrapo hipoalergênico', 'Atadura de crepe 10 cm', 'Atadura de crepe 15 cm', 'Compressa fria reutilizável', 'Compressa quente reutilizável', 'Bolsa térmica gel', 'Soro fisiológico 0,9% 100 ml', 'Soro fisiológico 0,9% 500 ml', 'Pinça de ponta fina', 'Tesoura de primeiros socorros', 'Kit primeiros socorros compacto', 'Luvas descartáveis 10 unidades', 'Máscara descartável 10 unidades', 'Algodão hidrófilo 50 g']],
  ['Bem-estar', ['Garrafa de água 500 ml', 'Garrafa de água 1 litro', 'Máscara para dormir', 'Protetor auricular espuma', 'Bolsa de água quente', 'Meia de compressão leve', 'Almofada cervical', 'Rolo de massagem manual', 'Bola de massagem', 'Escova de banho longa', 'Escalda-pés aromático', 'Sais de banho lavanda', 'Sais de banho camomila', 'Difusor pessoal', 'Toalha de microfibra', 'Faixa de cabelo para skincare', 'Necessaire de cuidados', 'Kit autocuidado diário', 'Óleo essencial lavanda 10 ml', 'Sabonete vegetal camomila']],
  ['Cuidados íntimos', ['Absorvente diurno 8 unidades', 'Absorvente noturno 8 unidades', 'Absorvente diário 15 unidades', 'Protetor diário 30 unidades', 'Coletor menstrual tamanho P', 'Coletor menstrual tamanho M', 'Calcinha absorvente tamanho P', 'Calcinha absorvente tamanho M', 'Calcinha absorvente tamanho G', 'Lenço íntimo sem perfume', 'Sabonete íntimo 200 ml', 'Sabonete íntimo 400 ml', 'Bolsa térmica íntima', 'Disco menstrual tamanho P', 'Disco menstrual tamanho M', 'Kit ciclo menstrual', 'Absorvente reutilizável diurno', 'Absorvente reutilizável noturno', 'Necessaire íntima', 'Toalha íntima de algodão']],
  ['Acessórios de saúde', ['Termômetro digital', 'Termômetro infravermelho', 'Oxímetro de dedo', 'Organizador de comprimidos semanal', 'Organizador de comprimidos diário', 'Copo dosador 30 ml', 'Seringa dosadora oral', 'Porta receitas', 'Estojo térmico compacto', 'Máscara de gel para olhos', 'Faixa elástica leve', 'Faixa elástica média', 'Joelheira elástica P', 'Joelheira elástica M', 'Munhequeira elástica', 'Protetor de calcanhar', 'Palmilha de conforto P', 'Palmilha de conforto M', 'Almofada ortopédica compacta', 'Kit medição doméstica']],
];
const catalogo = groups.flatMap(([categoria, names], categoryIndex) => names.map((nome, itemIndex) => ({
  sku: `FVC-${String(categoryIndex + 1).padStart(2, '0')}-${String(itemIndex + 1).padStart(3, '0')}`,
  nome,
  categoria,
  descricao: `${nome}. Consulte disponibilidade e apresentação antes de comprar.`,
  especificacoes: [],
  precoCentavos: 990 + categoryIndex * 510 + itemIndex * 170,
  unidadeVenda: 'unidade',
  estoque: 8 + (itemIndex * 3 + categoryIndex) % 38,
  variacoes: ['Padrão'],
  fotoRealUrl: null,
})));
const firstScreen = {
  businessModel: 'produtos', nome: 'Farmácia Vale Claro', segmento: 'Farmácia de bairro e cuidados diários',
  descricao: 'Catálogo demonstrativo com 200 produtos de higiene, cuidado pessoal, bebê, primeiros socorros e acessórios. Vitrine pesquisável com atendimento humano pelo WhatsApp.',
  objetivo: 'Ajudar o cliente a encontrar um item, consultar disponibilidade e concluir o pedido pelo WhatsApp.',
  cidade: 'Curitiba', endereco: '', whatsapp: '5500000000000', logoUrl,
  diferenciais: ['200 itens organizados em 10 categorias', 'Busca por nome e categoria', 'Atendimento humano pelo WhatsApp'],
  equipe: [{ nome: 'Marina', funcao: 'Atendimento' }, { nome: 'Paulo', funcao: 'Atendimento' }],
  mecanicaConversao: { tipo: 'pedido_whatsapp', ctaPrincipal: 'Consultar disponibilidade no WhatsApp' },
};
const pageChoices = [
  { id: 'vitrine', titulo: 'Vitrine principal', objetivo: 'Buscar produtos e consultar disponibilidade no WhatsApp' },
  { id: 'campanha_natal_presente', titulo: 'Vale-presente', objetivo: 'Escolher um item de cuidado pessoal para presentear' },
  { id: 'combo_vip_upsell', titulo: 'Combinação de itens', objetivo: 'Combinar itens sem inventar descontos' },
  { id: 'oferta_entrada_downsell', titulo: 'Entrada', objetivo: 'Começar pelo produto de menor preço' },
];

if (stage === 'preflight') {
  if (catalogo.length !== 200 || new Set(catalogo.map((item) => item.sku)).size !== 200) throw new Error('Catálogo inválido');
  const brief = StoreBriefSchema.parse({ empresa: { nome: firstScreen.nome, segmento: firstScreen.segmento, cidade: firstScreen.cidade, whatsapp: firstScreen.whatsapp, logoUrl }, catalogo });
  await writeFile(path.join(out, 'logo.svg'), logo);
  await writeFile(path.join(out, 'catalogo-200.json'), JSON.stringify(catalogo, null, 2));
  await writeFile(path.join(out, 'catalogo-200.csv'), ['sku,nome,categoria,precoCentavos,estoque', ...catalogo.map((item) => [item.sku, item.nome, item.categoria, item.precoCentavos, item.estoque].map((value) => `"${String(value).replaceAll('"', '""')}"`).join(','))].join('\n'));
  console.log(JSON.stringify({ ok: true, total: brief.catalogo.length, categories: groups.length, logo: 'logo.svg' }));
} else if (stage === 'questions') {
  const payload = { businessModel: 'produtos', brand: { name: firstScreen.nome, segment: firstScreen.segmento }, catalogOverview: { totalActiveSkus: 200, catalogoCompletoConfirmado: true, categories: groups.map(([name]) => name), priceRange: 'R$ 9,90 a R$ 88,10', hasConsultOnlyItems: false }, productsText: catalogo.slice(0, 24).map((item) => `${item.sku} | ${item.nome} | ${item.categoria} | R$ ${(item.precoCentavos / 100).toFixed(2)}`).join('\n'), businessGoal: firstScreen.objetivo, catalogSample: catalogo.slice(0, 24).map(({ sku, nome, categoria, precoCentavos }) => ({ sku, nome, categoria, precoCentavos })) };
  const res = await callGlmCompletion({ systemPrompt: getActivePrompt('desktop_onboarding_perguntas'), stage: 'onboarding', userId: 'real-flow-farmacia-200', userContent: `Dossiê da farmácia fictícia: ${JSON.stringify(payload)}. Gere 5 perguntas específicas para uma farmácia com 200 itens em 10 categorias. Não sugira venda de medicamentos sob prescrição nem invente condições comerciais. Retorne somente JSON.`, maxTokens: 3200, temperature: 0.3, timeoutMs: 180_000, enableThinking: false });
  await writeFile(path.join(out, 'questions-raw.txt'), res.content);
  await writeFile(path.join(out, 'questions-usage.json'), JSON.stringify({ model: res.model, provider: res.provider, usage: res.usage, elapsedMs: res.elapsedMs }, null, 2));
  const checked = parseOrRepairBriefQuestionsJson(parseStrictJsonFromLlm(res.content));
  if (checked.usedFallback || checked.data.questions.length !== 5) throw new Error('As perguntas não passaram na validação.');
  await writeFile(path.join(out, 'questions.json'), JSON.stringify(checked.data, null, 2));
  console.log(JSON.stringify({ ok: true, questions: checked.data.questions.map(({ id, type, title }) => ({ id, type, title })), usage: res.usage }));
} else if (stage === 'understanding') {
  const questions = JSON.parse(await readFile(path.join(out, 'questions.json'), 'utf8'));
  const answers = {
    q_1: 'Logo da Farmácia Vale Claro anexada. Não foram fornecidas fotos reais dos produtos, fachada, registro ou avaliações. Não inventar provas.',
    q_2: 'Destaques da vitrine: Higiene pessoal, Saúde bucal e Bebê e maternidade. Os demais itens continuam pesquisáveis nas 10 categorias. Os 200 SKUs estão confirmados no catálogo, sem necessidade de reenvio.',
    q_3: 'A maior dúvida do cliente é encontrar o item certo e confirmar se há estoque. Oferecer busca e categorias; detalhes e disponibilidade no WhatsApp. Não dar orientação médica.',
    q_4: 'Marina e Paulo atendem pelo WhatsApp. Especialidades e tempo de resposta não informados.',
    q_5: 'Pedido pelo WhatsApp; Pix e cartão aceitos no cenário fictício. Retirada e entrega não confirmadas. Não prometer prazo, desconto nem frete.',
  };
  const input = { primeiraTela: { ...firstScreen, heroPhotoUrl: null, registroOuProva: '' }, catalogoConfirmado: catalogo, perguntasERespostas: questions.questions.map((question) => ({ id: question.id, type: question.type, title: question.title, answer: answers[question.id] })), telasEscolhidas: pageChoices };
  await writeFile(path.join(out, 'understanding-input.json'), JSON.stringify(input, null, 2));
  const result = await understandBusinessWithGlm({ input, userId: 'real-flow-farmacia-200', completionFn: async (args) => {
    if (process.argv.includes('--from-raw')) return { content: await readFile(path.join(out, 'understanding-raw.txt'), 'utf8'), model: 'zai-org/GLM-5.3', provider: 'runpod', usage: null, elapsedMs: 0 };
    const response = await callGlmCompletion(args);
    await writeFile(path.join(out, 'understanding-raw.txt'), response.content);
    await writeFile(path.join(out, 'understanding-usage.json'), JSON.stringify({ model: response.model, provider: response.provider, usage: response.usage, elapsedMs: response.elapsedMs }, null, 2));
    return response;
  } });
  if (result.status !== 'ready') throw new Error(`Entendimento pediu dados: ${result.questionToMerchant}`);
  const brief = StoreBriefSchema.parse(result.storeBrief);
  if (brief.catalogo.length !== 200) throw new Error('O entendimento perdeu itens.');
  await writeFile(path.join(out, 'store-brief.json'), JSON.stringify(brief, null, 2));
  console.log(JSON.stringify({ ok: true, catalogItems: brief.catalogo.length, name: brief.empresa.nome, questions: Object.keys(brief.onboarding.respostasEspecificas).length, usage: result.usage }));
} else if (stage === 'build') {
  const storeBrief = StoreBriefSchema.parse(JSON.parse(await readFile(path.join(out, 'store-brief.json'), 'utf8')));
  const prompt = getActivePrompt('estacao2_editorial_html_v18');
  const promptHash = createHash('sha256').update(prompt).digest('hex');
  const result = await buildCompletePackage({ storeBrief, extraIds: pageChoices.slice(1).map((p) => p.id), rendererMode: 'editorial_html_v18', userId: 'real-flow-farmacia-200', completionFn: async (args) => {
    if (process.argv.includes('--from-raw')) {
      const content = await readFile(path.join(out, `${args.stage}-raw.txt`), 'utf8');
      const metrics = JSON.parse(await readFile(path.join(out, `${args.stage}-usage.json`), 'utf8'));
      return { content, ...metrics };
    }
    const res = await callGlmCompletion({ ...args, onProgress: async (partial) => writeFile(path.join(out, `${args.stage}-partial.txt`), partial) });
    await writeFile(path.join(out, `${args.stage}-raw.txt`), res.content);
    await writeFile(path.join(out, `${args.stage}-usage.json`), JSON.stringify({ model: res.model, provider: res.provider, usage: res.usage, elapsedMs: res.elapsedMs }, null, 2));
    return res;
  } });
  await writeFile(path.join(out, 'vitrine.html'), result.vitrineHtml);
  for (const [filename, html] of Object.entries(result.extraPages)) await writeFile(path.join(out, filename), html);
  await writeFile(path.join(out, 'whatsapp-pack.json'), JSON.stringify(result.whatsappPack, null, 2));
  await writeFile(path.join(out, 'package-metrics.json'), JSON.stringify({ model: result.model, rendererMode: result.rendererMode, promptId: result.promptId, promptHash, promptHashes: result.promptHashes, usage: result.usage, elapsedMs: result.elapsedMs, qualityRepairs: result.qualityRepairs }, null, 2));
  console.log(JSON.stringify({ ok: true, catalogItems: result.storeBrief.catalogo.length, htmlLength: result.vitrineHtml.length, extras: Object.keys(result.extraPages), whatsappMessages: result.whatsappPack.padroes.length + result.whatsappPack.especificasDaPagina.length + result.whatsappPack.objecoes.length, promptHash, usage: result.usage }));
} else throw new Error(`Etapa desconhecida: ${stage}`);
