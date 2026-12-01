import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { inspectPersonalizedBriefQuestions } from '../shared/formula-ir/brief-questions.mjs';
import { understandBusinessWithGlm, generateEditorialStorefrontHtmlWithGlm, generateEditorialExtraPages, extractPageContext, generateWhatsappPackWithGlm } from '../server/lib/store-pipeline.mjs';
import { getActivePromptDescriptor } from '../server/lib/prompt-registry.mjs';

const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../scratch/thirteen-new-profiles/ponte-e-prado');
const products = JSON.parse(await readFile(path.join(dir, 'produtos.json'), 'utf8'));
const logoSvg = await readFile(path.join(dir, 'logo-editorial.svg'), 'utf8');
const logoUrl = `data:image/svg+xml;base64,${Buffer.from(logoSvg).toString('base64')}`;
const phone = '5500000000000';
const catalogo = products.map((product) => ({
  sku: product.sku, nome: product.nome, categoria: product.categoria,
  descricao: product.descricao, especificacoes: [], precoCentavos: null,
  unidadeVenda: 'serviço', estoque: null, variacoes: [product.variacao], fotoRealUrl: null,
}));
const questions = {
  schemaVersion: '2.0', detectedNiche: 'Advocacia empresarial', recommendedCampaignTheme: 'evergreen',
  contextSummaryPt: 'Consultas contratuais e societárias, análise de risco e elaboração de contratos em modalidades online e presencial. Valores, equipe e registro ainda não foram informados.',
  businessCardPreview: { titulo: 'Ficha Ponte & Prado', pilares: ['Consultas empresariais', 'Contratos', 'Negociação'] },
  questions: [
    { id: 'q_1', order: 1, type: 'media_upload', title: 'Há uma foto real do escritório e registro profissional verificável que podemos mostrar?', helperText: 'A apresentação exibirá somente identidade e credenciais comprovadas; arquivos ausentes não serão substituídos.', mapsToTarget: 'empresa.provaReal' },
    { id: 'q_2', order: 2, type: 'service_price_matrix', title: 'Entre Consulta contratual · online e Consulta societária · online, qual abre a conversa e quais valores já estão confirmados?', helperText: 'Define o destaque sem inventar preço de serviço ou duração de consulta.', mapsToTarget: 'catalogo.prioridade' },
    { id: 'q_3', order: 3, type: 'single_choice_cards', title: 'Em Elaboração de contrato · online, qual dúvida costuma travar a contratação?', helperText: 'A resposta orienta a explicação inicial sem prometer resultado jurídico.', options: [{ id: 'escopo', label: 'O que entra no escopo?' }, { id: 'prazo', label: 'Quando o documento fica pronto?' }, { id: 'modalidade', label: 'É possível resolver online?' }], mapsToTarget: 'oferta.objecao' },
    { id: 'q_4', order: 4, type: 'team_roster', title: 'Quem conduz a consulta e qual tempo de resposta no WhatsApp pode ser confirmado?', helperText: 'Nomes, funções e prazo só serão publicados após confirmação.', mapsToTarget: 'empresa.equipe' },
    { id: 'q_5', order: 5, type: 'multi_chips', title: 'Para Consulta contratual online ou presencial, quais modalidades e formas de pagamento estão ativas?', helperText: 'A mensagem inicial pedirá o assunto e a modalidade; pagamento não será prometido sem confirmação.', options: [{ id: 'online', label: 'Consulta online confirmada' }, { id: 'presencial', label: 'Consulta presencial confirmada' }, { id: 'pagamento', label: 'Forma de pagamento confirmada' }], mapsToTarget: 'atendimento.condicoes' },
  ],
};
const quality = inspectPersonalizedBriefQuestions(questions, catalogo);
if (!quality.ok) throw new Error(`Perguntas internas inválidas: ${quality.issues.join(' ')}`);
const answers = {
  q_1: 'Nenhuma foto ou credencial fornecida para esta demonstração. Não exibir equipe, registro ou endereço.',
  q_2: 'Dar destaque à Consulta contratual. Todos os valores e durações continuam sob consulta.',
  q_3: 'O que entra no escopo? A equipe esclarece o serviço após conhecer o assunto; não há promessa de resultado.',
  q_4: 'Nome e prazo de resposta não fornecidos. Não publicar SLA.',
  q_5: 'As modalidades online e presencial constam do catálogo de teste. Confirmar agenda e pagamento na conversa.',
};
const brief = {
  schemaVersion: 'cg-storebrief/3.0', nichoArquitetura: 'advocacia_empresarial', businessModel: 'servicos', dataAtualContexto: '',
  empresa: { nome: 'Ponte & Prado', segmento: 'Advocacia empresarial', cidade: '', endereco: '', googleMapsUrl: '', horario: '', whatsapp: phone, logoUrl, sobreALoja: 'Consultas, contratos e acompanhamento de negociação para demandas empresariais. Atendimento e valores sujeitos à confirmação.', diferenciais: [] },
  mecanicaConversao: { tipo: 'consulta_whatsapp', ctaPrincipal: 'Consultar atendimento' },
  pagamento: { aceitaPix: false, descontoPixPercent: 0, aceitaCartao: false, parcelasSemJuros: 1, aceitaDinheiro: false },
  entrega: { entregaHabilitada: false, retiradaHabilitada: false, prazoLabel: '' },
  onboarding: { comoClienteCompra: 'contato_whatsapp', mecanicaPromocional: 'nenhuma_confirmada', objetivoDaPagina: 'Apresentar temas de atuação e abrir conversa sem promessas', temFotosReais: false, respostasEspecificas: answers },
  catalogo,
  paginasSolicitadas: [
    { id: 'vitrine', titulo: 'Vitrine principal', objetivo: 'Apresentar serviços e iniciar consulta pelo WhatsApp' },
    { id: 'oferta_entrada_downsell', titulo: 'Triagem inicial', objetivo: 'Organizar assunto e modalidade em dois cliques, sem promessa de serviço, preço ou resultado' },
  ],
};
const input = {
  primeiraTela: { businessModel: 'servicos', nome: brief.empresa.nome, segmento: brief.empresa.segmento, descricao: brief.empresa.sobreALoja, whatsapp: phone, logoUrl },
  catalogoConfirmado: catalogo,
  perguntasERespostas: questions.questions.map((question) => ({ id: question.id, type: question.type, title: question.title, answer: answers[question.id] })),
  telasEscolhidas: brief.paginasSolicitadas,
};
const trace = { source: 'fixture_autoral_codex', publishableModelOutput: false, generatedAt: new Date().toISOString(), phases: [] };
const hash = (value) => createHash('sha256').update(value).digest('hex');
async function logPrompt(stage, request, extra = {}) {
  const promptFile = `prompt-enviado-${stage}.txt`;
  const inputFile = `input-enviado-${stage}.txt`;
  await Promise.all([
    writeFile(path.join(dir, promptFile), request.systemPrompt),
    writeFile(path.join(dir, inputFile), request.userContent),
  ]);
  trace.phases.push({ stage: request.stage, promptFile, inputFile, promptHash: hash(request.systemPrompt), inputHash: hash(request.userContent), ...extra });
}
const understood = await understandBusinessWithGlm({ input, completionFn: async (request) => {
  await logPrompt('entendimento', request, { expectedPromptId: getActivePromptDescriptor('estacao1_entendimento_storebrief').id });
  return { content: JSON.stringify({ status: 'ready', storeBrief: brief }), model: 'autor-interno', provider: 'fixture_autoral', elapsedMs: 0 };
} });
if (understood.status !== 'ready') throw new Error('Entendimento não passou.');
const template = await readFile(path.join(dir, 'vitrine-autoral.template.html'), 'utf8');
const outputHtml = template.replaceAll('__LOGO__', logoUrl).replaceAll('__PHONE__', phone).replace('__CATALOG__', JSON.stringify(understood.storeBrief.catalogo).replaceAll('<', '\\u003c'));
if (/__[A-Z]+__/.test(outputHtml)) throw new Error('Marcador do HTML sem substituição.');
const storefront = await generateEditorialStorefrontHtmlWithGlm({ storeBrief: understood.storeBrief, completionFn: async (request) => {
  await logPrompt('vitrine', request, { expectedPromptId: getActivePromptDescriptor('estacao2_editorial_html_v18').id });
  return { content: outputHtml, model: 'autor-interno', provider: 'fixture_autoral', elapsedMs: 0 };
} });
const triagemTemplate = await readFile(path.join(dir, 'triagem-autoral.template.html'), 'utf8');
const triagemHtml = triagemTemplate.replaceAll('__LOGO__', logoUrl).replaceAll('__PHONE__', phone);
const extras = await generateEditorialExtraPages({ storeBrief: understood.storeBrief, extraIds: ['oferta_entrada_downsell'], vitrineHtml: storefront.html, completionFn: async (request) => {
  await logPrompt('triagem', request, { expectedPromptId: getActivePromptDescriptor('estacao2_editorial_html_v18').id });
  return { content: triagemHtml, model: 'autor-interno', provider: 'fixture_autoral', elapsedMs: 0 };
} });
const pageContext = extractPageContext({ html: storefront.html, extraPages: extras.pages, storeBrief: understood.storeBrief });
const make = (prefix, lines, trigger) => lines.map((line, index) => ({ id: `${prefix}_${String(index + 1).padStart(2, '0')}`, gatilho: trigger[index], baloes: [line], midiaSku: null, link: index % 2 === 0 ? '#atuacao' : null, funcao: index % 2 === 0 ? 'abrir_pagina' : 'responder_texto' }));
const packDraft = {
  schema: 'companygen-whatsapp-pack/v2', empresa: 'Ponte & Prado',
  padroes: make('padrao', [
    'Olá. Qual assunto empresarial você gostaria de conversar com a equipe?',
    'Temos consultas e serviços ligados a contratos, sociedade e negociação. Posso ajudar a localizar o tema no catálogo.',
    'A modalidade online ou presencial aparece no catálogo de teste. Confirmo agenda e formato antes de agendar.',
    'Os valores ainda não foram informados. Vou pedir confirmação para o serviço que você escolher.',
    'Qual serviço você viu na página? Se souber, pode me enviar o nome ou SKU.',
    'Não tenho um prazo de retorno confirmado nesta ficha. Encaminho a sua mensagem para a equipe.',
    'Para uma dúvida específica, descreva o assunto em poucas linhas; a análise jurídica cabe ao profissional responsável.',
    'Não há endereço confirmado nesta ficha. Antes de marcar atendimento presencial, a equipe confirma o local.',
    'A forma de pagamento ainda precisa ser confirmada. Não vou indicar Pix, cartão ou parcelamento sem essa informação.',
    'Posso resumir o assunto e a modalidade desejada para encaminhar ao atendimento.'
  ], ['saudacao','areas','modalidade','preco','produto','prazo','duvida_juridica','endereco','pagamento','resumo']),
  especificasDaPagina: make('pagina', [
    'A Consulta contratual consta do catálogo. Qual tipo de contrato você quer discutir?',
    'A Consulta societária consta do catálogo. Pode descrever a questão societária de forma breve?',
    'A Revisão de cláusulas está listada. Qual documento ou tema você quer revisar? Aguarde orientação antes de enviar arquivos sensíveis.',
    'A Orientação trabalhista empresarial aparece no catálogo. A equipe confirma o escopo antes de orientar o atendimento.',
    'A Elaboração de contrato está disponível para consulta de escopo. Qual finalidade do documento?',
    'A Análise de risco contratual está na lista. Quais pontos você gostaria de avaliar?',
    'O Acompanhamento de negociação está no catálogo. Em que etapa está a conversa entre as partes?',
    'Há opções online e presencial no catálogo. Qual delas você prefere solicitar?',
    'A página mostra serviços com valor sob consulta. Posso encaminhar o serviço escolhido para confirmação.',
    'Você pode rever as áreas de atuação na página e me dizer qual serviço se aproxima do seu pedido.'
  ], ['Consulta contratual','Consulta societária','Revisão de cláusulas','Orientação trabalhista empresarial','Elaboração de contrato','Análise de risco contratual','Acompanhamento de negociação','modalidades','valores','página']),
  objecoes: make('objecao', [
    'Entendo a dúvida sobre o escopo. A equipe precisa conhecer o assunto antes de confirmar o que está incluído.',
    'Ainda não há prazo confirmado para a elaboração de contrato. Posso pedir essa informação para o seu caso.',
    'Não consigo prometer um resultado jurídico. Posso encaminhar sua dúvida para avaliação do profissional responsável.',
    'O valor da consulta não está confirmado no catálogo. Vou solicitar a informação antes de você decidir.',
    'Se preferir atendimento presencial, a equipe confirma endereço e agenda antes de marcar.',
    'Se preferir atendimento online, posso registrar essa preferência para a equipe confirmar disponibilidade.',
    'Entendo a preocupação com documentos. Aguarde a orientação da equipe sobre o canal adequado para enviá-los.',
    'Não tenho o nome de um profissional confirmado nesta ficha. Encaminho o pedido sem atribuir atendimento a alguém.',
    'A forma de pagamento não foi informada. Peço a confirmação junto com o valor do serviço.',
    'Posso organizar suas dúvidas sobre escopo, modalidade e valor em uma única mensagem para a equipe.'
  ], ['escopo','prazo','resultado','preco','presencial','online','documentos','equipe','pagamento','resumo']),
};
const whatsapp = await generateWhatsappPackWithGlm({ storeBrief: understood.storeBrief, paginaGerada: pageContext, completionFn: async (request) => {
  await logPrompt('whatsapp', request, { expectedPromptId: getActivePromptDescriptor('estacao3_whatsapp').id, pageTitleInput: JSON.parse(request.userContent).paginaGerada.tituloVitrine });
  return { content: JSON.stringify(packDraft), model: 'autor-interno', provider: 'fixture_autoral', elapsedMs: 0 };
} });
await writeFile(path.join(dir, 'perguntas-internas.json'), JSON.stringify({ source: trace.source, quality, questions, answers }, null, 2));
await writeFile(path.join(dir, 'store-brief-interno.json'), JSON.stringify(understood.storeBrief, null, 2));
await writeFile(path.join(dir, 'vitrine-preview-autoral.html'), storefront.html);
await writeFile(path.join(dir, 'oferta-entrada-downsell.html'), extras.pages['oferta-entrada-downsell.html']);
await writeFile(path.join(dir, 'whatsapp-pack-interno.json'), JSON.stringify(whatsapp, null, 2));
await writeFile(path.join(dir, 'trace-interno.json'), JSON.stringify({ ...trace, storefrontQuality: storefront.nicheQuality, storefrontPromptHash: storefront.promptHash, whatsappPromptHash: whatsapp.promptHash, htmlHash: hash(storefront.html), htmlLength: storefront.html.length, whatsappMessages: 30 }, null, 2));
console.log(JSON.stringify({ profile: 'ponte-e-prado', source: trace.source, phases: trace.phases.map((phase) => phase.stage), questions: questions.questions.length, catalogItems: catalogo.length, htmlLength: storefront.html.length, extraFiles: Object.keys(extras.pages), whatsappMessages: 30, publishableModelOutput: false }));
