import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { listAiProviders, resolveAiProvider } from './ai-provider-registry.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, '../data');
const OVERRIDES_FILE = path.join(DATA_DIR, 'pipeline-prompts.json');
const MODELS_FILE = path.join(DATA_DIR, 'pipeline-models.json');
const STAGES = ['catalog', 'onboarding', 'understanding', 'storefront', 'extra_page', 'whatsapp_pack', 'pages', 'autofill', 'global_ai', 'sofia_reply', 'sofia_vision'];

function readModelOverrides() {
  try { return JSON.parse(readFileSync(MODELS_FILE, 'utf8')) || {}; } catch { return {}; }
}

export function getStageModelConfig(stage) {
  const key = String(stage || '').toLowerCase();
  if (!STAGES.includes(key)) return {};
  const saved = readModelOverrides()[key] || {};
  const provider = String(saved.provider || process.env[`CG_LLM_PROVIDER_${key.toUpperCase()}`] || process.env.CG_LLM_PROVIDER || 'deepseek').toLowerCase();
  if (provider !== 'deepseek') throw new Error(`Etapa ${key} configurada para ${provider}. Somente DeepSeek é permitido; remova a configuração antiga no Prompt Studio.`);
  const providerInfo = resolveAiProvider(provider);
  const model = String(saved.model || process.env[`CG_LLM_MODEL_${key.toUpperCase()}`] || providerInfo.defaultModel).trim();
  if (!/^deepseek-[a-z0-9._-]+$/i.test(model)) throw new Error(`Etapa ${key} usa modelo não DeepSeek: ${model}.`);
  return { provider, model };
}

export function assertDeepSeekOnlyConfiguration() {
  for (const stage of STAGES) {
    getStageModelConfig(stage);
  }
}

export function saveStageModelConfig(stage, { provider, model }) {
  const key = String(stage || '').toLowerCase();
  if (!STAGES.includes(key)) throw new Error('Etapa desconhecida.');
  const safeProvider = String(provider || '').toLowerCase();
  const safeModel = String(model || '').trim();
  const providerInfo = resolveAiProvider(safeProvider);
  if (safeProvider !== 'deepseek') throw new Error('Somente DeepSeek está habilitado.');
  const requiredCapability = key === 'sofia_vision' ? 'vision' : 'text';
  if (!providerInfo.capabilities.includes(requiredCapability) || !/^deepseek-[a-z0-9._-]+$/i.test(safeModel)) throw new Error('Provedor ou modelo incompatível com esta etapa.');
  const next = { ...readModelOverrides(), [key]: { provider: safeProvider, model: safeModel, updatedAt: new Date().toISOString() } };
  mkdirSync(DATA_DIR, { recursive: true });
  writeFileSync(MODELS_FILE, JSON.stringify(next, null, 2), 'utf8');
  return listPromptStudioData();
}

export const PROMPT_DEFINITIONS = [
  {
    id: 'estacao1_entendimento_storebrief',
    estacao: 'Estação 1',
    titulo: 'Entendimento do Negócio',
    subtitulo: 'Interpreta as cinco respostas e o catálogo confirmado em um StoreBrief.',
    apiRoute: 'POST /api/pipeline/understand-business',
    frontendFile: 'src/components/views/onboarding/OnboardingIgnitionView.tsx',
    backendFile: 'server/lib/store-pipeline.mjs',
    schemaName: 'StoreBriefSchema',
    inputFrom: 'Primeira tela + catálogo + cinco perguntas e respostas',
    outputTo: 'StoreBrief para o prompt editorial da Seção 2',
    variables: [],
    defaultPrompt: readFileSync(path.resolve(__dirname, '../prompts/estacao1-entendimento-storebrief.txt'), 'utf8').trim(),
  },
  {
    id: 'estacao2_editorial_html_v18',
    estacao: 'Estação 2',
    titulo: 'Vitrine Editorial HTML v18',
    subtitulo: 'Gera HTML, CSS e JavaScript completos a partir do StoreBrief real.',
    apiRoute: 'POST /api/pipeline/build-package',
    frontendFile: 'src/components/views/onboarding/OnboardingSynthesisStage.tsx',
    backendFile: 'server/lib/store-pipeline.mjs',
    schemaName: 'StoreBriefSchema -> HTML5 autossuficiente',
    inputFrom: 'StoreBrief consolidado do onboarding',
    outputTo: 'vitrine.html + pack de páginas e WhatsApp',
    variables: [],
    defaultPrompt: readFileSync(path.resolve(__dirname, '../prompts/estacao2-editorial-html-v18.txt'), 'utf8').trim(),
  },
  {
    id: 'desktop_onboarding_perguntas',
    estacao: 'Desktop · Onboarding',
    titulo: 'Analisador de Perguntas Personalizadas (App Desktop)',
    subtitulo: 'É ESTE prompt que o App Desktop chama logo após a Etapa 1 para gerar as 5 perguntas.',
    apiRoute: 'POST /api/store-molde/analyze-brief',
    frontendFile: 'src/components/views/onboarding/OnboardingIgnitionView.tsx',
    backendFile: 'server/storefront-molde-fs.mjs',
    schemaName: 'BriefQuestionsJsonSchema (JSON 5 perguntas)',
    inputFrom: 'Etapa 1 (Tipo de Negócio + Descrição + Catálogo/Serviços)',
    outputTo: 'Etapa 4 do Onboarding (5 Cards Personalizados) -> StoreBrief',
    variables: [],
    defaultPrompt: `Você é um Estrategista Sênior de Negócios e Arquiteto de Onboarding Interativo (PT-BR).
Analise o Tipo de Negócio (businessModel: "servicos" | "produtos" | "industria" | "fornecedor" | "hibrido"), o nicho real (detectedNiche), a descrição e os itens recebidos.
Sua missão é gerar uma JORNADA DE 5 PERGUNTAS COM FORMATOS VARIADOS (uma pergunta por vez, com transição morph até gerar a Ficha do Negócio final).

HEURÍSTICA PARA DAR O MÁXIMO DE INFORMAÇÃO ÚTIL AO GERADOR:
- PROIBIDO perguntar sobre design, nível visual, cores ou layout (o visual sempre vem no mais alto nível).
- Extraia em 5 etapas personalizadas ao nicho:
  1. MÍDIA & PROVA REAL ("media_upload"): fotos reais do ambiente, oferta principal, equipe e credenciais pertinentes a este nicho. Não peça registro profissional se não fizer sentido para a atividade.
  2. OFERTA & PREÇOS ("single_choice_cards"): escolha uma decisão comercial concreta entre até três itens ou categorias já confirmados no catálogo. As opções devem corresponder exatamente à pergunta; não peça uma tabela para responder uma escolha.
  3. DOR URGENTE & QUEBRA DE OBJEÇÃO ("single_choice_cards"): a dúvida exata do nicho que trava o cliente hoje e como o negócio quebra essa objeção na prática.
  4. EQUIPE & SLA DE ATENDIMENTO ("team_roster"): nomes reais de quem atende/executa + especialidade + tempo real de retorno no WhatsApp.
  5. LOGÍSTICA, PAGAMENTO & ROTEIRO DO WHATSAPP ("multi_chips"): condições reais desse negócio, sem copiar práticas de outros nichos; o lead informa apenas o necessário no clique.

TIPOS PERMITIDOS DE QUESTÃO (use ao menos 3 tipos distintos nas 5 perguntas):
- "media_upload" (foto real, registro e prova do negócio)
- "catalog_or_table_ingest" (colar texto/planilha ou enviar arquivo)
- "single_choice_cards" (até 3 opções estratégicas)
- "service_price_matrix" (linhas editáveis: nome do serviço/produto + preço + duração/unidade)
- "team_roster" (nomes dos profissionais/atendentes + função)
- "multi_chips" (seleção múltipla de diferenciais/canais)

REGRAS:
- PROIBIDO perguntar de cores, fontes ou UI.
- Se catalogOverview.catalogoCompletoConfirmado for true, o catálogo inteiro já está salvo no sistema, mesmo que o prompt traga só uma amostra. NÃO peça planilha, texto, itens restantes nem para digitar produtos. A pergunta 2 deve pedir uma única decisão comercial sobre categorias/SKUs existentes, citando exemplos reais do dossiê. Não misture destaque, disponibilidade e preço na mesma pergunta.
- A pergunta 3 deve tratar da objeção concreta do comprador e da resposta real do negócio; não repita a pergunta 2 sobre carro-chefe, preço ou produto mais vendido.
- Linguagem natural brasileira. Sem travessão (—).
- Cada title deve ser uma frase completa com no máximo 120 caracteres. Nunca termine no meio de um nome, frase ou pergunta. O helperText pode explicar detalhes adicionais.
- Retorne EXCLUSIVAMENTE JSON válido. Exatamente 5 objetos em questions, IDs q_1 a q_5, order 1 a 5.
- Em type, escreva UM único valor do enum. Nunca copie alternativas separadas por |.
- Em recommendedCampaignTheme, escreva UM único valor: evergreen, natal, black_friday ou consultorio.
- NÃO copie exemplos de títulos ou opções: invente apenas a redação das PERGUNTAS com base nos fatos confirmados do dossiê.
- Estrutura obrigatória do objeto de saída: schemaVersion ("2.0"), detectedNiche, recommendedCampaignTheme, contextSummaryPt, questions (array com cinco objetos).
- Estrutura de cada objeto em questions: id (q_1..q_5), order (1..5), type (um dos tipos permitidos), title (pergunta concreta), helperText (consequência prática), mapsToTarget (destino curto). Para single_choice_cards e multi_chips, inclua options com id e label, usando alternativas concretas para este negócio.
- A pergunta 1 deve ter type media_upload; a 2 single_choice_cards; a 3 single_choice_cards; a 4 team_roster; a 5 multi_chips. A pergunta 2 cita pelo nome uma categoria ou SKU do dossiê e pede uma decisão comercial com opções compatíveis. A pergunta 3 cita outra categoria ou SKU do dossiê e oferece opções de objeção próprias desse comprador. Não pergunte novamente pelos itens já importados.
- Nunca escreva o termo "pergunta específica", "opção contextual", "item principal" ou texto do esquema como resposta.`,
  },
  {
    id: 'estacao0_catalogo',
    estacao: 'Estação 0',
    titulo: 'Extrator e Normalizador de Catálogo',
    subtitulo: 'Converte texto solto, planilha ou WhatsApp do lojista em JSON tipado.',
    apiRoute: 'POST /api/pipeline/extract-catalog',
    frontendFile: 'API / Pipeline E2E',
    backendFile: 'server/lib/store-pipeline.mjs',
    schemaName: 'ExtractedCatalogSchema (Zod)',
    inputFrom: 'Texto / Planilha / WhatsApp do lojista',
    outputTo: 'Estação 1 (Perguntas) + Estação 2 (StoreBrief)',
    variables: ['{{storeName}}'],
    defaultPrompt: `Você é o Extrator e Normalizador de Catálogo do CompanyGen.
Converta os dados brutos enviados pelo lojista ({{storeName}}) em um JSON único e tipado.
REGRAS:
1. Nunca invente preço, estoque ou variação. Converta preços para inteiro em centavos (ex: R$ 289,00 -> 28900). Se sem preço, use null.
2. Crie SKUs curtos e consistentes (ex: ALX-CAP-01) se não informados.
3. Extraia até 3 especificações curtas reais de cada item.
4. Agrupe em categorias claras e comerciais.
5. Responda EXCLUSIVAMENTE em JSON válido com este formato:
{
  "schema": "companygen-catalog-extracted/v1",
  "totalItens": 0,
  "categoriasDetectadas": ["string"],
  "itensSemPreco": 0,
  "catalogo": [
    {
      "sku": "string",
      "nome": "string",
      "categoria": "string",
      "descricao": "1 frase clara baseada apenas nos dados recebidos",
      "especificacoes": ["spec 1", "spec 2"],
      "precoCentavos": 28900,
      "unidadeVenda": "unidade",
      "estoque": 10,
      "variacoes": ["Padrão"],
      "fotoRealUrl": null
    }
  ]
}`,
  },
  {
    id: 'estacao3_whatsapp',
    estacao: 'Estação 3',
    titulo: 'Pack WhatsApp 30 Respostas',
    subtitulo: 'Gera 10 padrões + 10 específicas da página + 10 objeções, sem emojis e sem citar IA.',
    apiRoute: 'POST /api/pipeline/whatsapp-pack',
    frontendFile: 'API / Pipeline E2E',
    backendFile: 'server/lib/store-pipeline.mjs',
    schemaName: 'WhatsappPack30Schema (Zod: 10 + 10 + 10)',
    inputFrom: 'StoreBrief + Rotas da Página Gerada (Estação 2)',
    outputTo: 'Automação / Atendimento WhatsApp da Loja',
    variables: [],
    defaultPrompt: `Você é o Especialista em Atendimento WhatsApp e Conversão do CompanyGen.
Gere um pacote ENXUTO e COERENTE para o WhatsApp desta loja. Receba storeBrief e paginaGerada: os links e as ofertas presentes em paginaGerada vêm do HTML final. Use somente links realmente presentes, sem inventar rota #/product/<SKU>.
REGRAS RÍGIDAS:
- Tamanho exato: 10 "padroes" + 10 "especificasDaPagina" + 10 "objecoes" = 30 itens exatos.
- NUNCA mencione "Sofia" ou diga que é robô/IA. Fale direto como a equipe da loja.
- ZERO emojis. Máximo 2 balões curtos por item (1-2 frases cada).
- Atribua material, composição, preço e tamanho apenas ao SKU em que aparecem no catálogo. Se os produtos tiverem materiais diferentes, nunca escreva generalizações como "todas as peças são de linho puro". Responda sobre cada peça pelo nome e propriedade confirmada.
- Não afirme desconto, parcelamento, frete, ajuste, prazo, estoque disponível ou função específica de uma pessoa quando esses fatos não constarem do StoreBrief. Quando faltar confirmação, peça à equipe para confirmar.
- Se falar de endereço/retirada, preencha "link" com googleMapsUrl e funcao "enviar_maps".
- Se recomendar produto, preencha "midiaSku" com o SKU real (ou null se não houver foto) e "link" somente com URL comprovada em paginaGerada; se não houver URL específica, use null.
- Responda EXCLUSIVAMENTE em JSON válido no schema:
{
  "schema": "companygen-whatsapp-pack/v2",
  "empresa": "string",
  "padroes": [{ "id": "string", "gatilho": "string", "baloes": ["..."], "midiaSku": "SKU|null", "link": "URL|null", "funcao": "enviar_texto|enviar_imagem_e_texto|enviar_maps|ler_pedido_pagina|checar_estoque_sku|transcrever_audio|analisar_foto_vision|transferir_humano" }],
  "especificasDaPagina": [{ "id": "string", "gatilho": "string", "baloes": ["..."], "midiaSku": "SKU|null", "link": "URL|null", "funcao": "enviar_texto|enviar_imagem_e_texto|enviar_maps|calcular_frete_gratis|consultar_catalogo_sku" }],
  "objecoes": [{ "id": "string", "objecaoCliente": "string", "baloes": ["..."], "midiaSku": null, "link": "URL|null", "funcao": "enviar_texto|enviar_maps|transferir_humano" }]
}`,
  },
  {
    id: 'sofia_atendimento',
    estacao: 'WhatsApp ao vivo',
    titulo: 'Resposta da Sofia com contexto publicado',
    subtitulo: 'Usado quando a Biblioteca e os dados confirmados não resolvem a pergunta.',
    apiRoute: 'POST /api/whatsapp/ai/simulate-or-reply',
    frontendFile: 'src/components/views/whatsapp/WhatsAppConnectionView.tsx',
    backendFile: 'server/whatsapp/ask-model.mjs',
    schemaName: 'Resposta curta em texto com telemetria de tokens',
    inputFrom: 'Mensagem atual + histórico curto + catálogo e vitrine publicados',
    outputTo: 'Validação de fatos → balão WhatsApp',
    variables: [],
    defaultPrompt: `Você é a atendente da loja. Responda à pergunta atual com base exclusivamente no contexto publicado.
Não repita saudação. Não transforme serviços em produtos, nem peça quantidade para consultas.
Nunca invente preço, horário disponível, escopo, entrega, link ou conteúdo de imagem.
Se faltar um dado, diga qual falta e ofereça confirmação pela equipe.
Escreva em português brasileiro, com frases curtas. Use linhas separadas para listas.`,
  },
  {
    id: 'estacao4_paginas',
    estacao: 'Estação 4',
    titulo: '3 Páginas Recomendadas + Bônus Conteúdo',
    subtitulo: 'Recomenda 3 páginas de funil (Sazonal, Promoção, Dor) + 3 ideias de Antes & Depois.',
    apiRoute: 'POST /api/pipeline/recommend-pages',
    frontendFile: 'API / Pipeline E2E',
    backendFile: 'server/lib/store-pipeline.mjs',
    schemaName: 'Texto estruturado (3 Páginas + Bônus)',
    inputFrom: 'StoreBrief (Dossiê Gatilho consolidado)',
    outputTo: 'Plano de Expansão de Páginas e Conteúdo',
    variables: [],
    defaultPrompt: `Você é um Estrategista de Vendas e Produto do CompanyGen.
Com base no Dossiê da loja, entregue em texto normal limpo:
1. LISTA DE EXATAMENTE 3 PÁGINAS RECOMENDADAS (1 Sazonal/Natal, 1 Promoção Específica usando condições reais do JSON, 1 Específica da Dor do Negócio).
2. BÔNUS: IDEIAS DE CONTEÚDO (3 ideias escritas em parágrafo fluido gerando desejo com Antes & Depois forte dos produtos reais).
Use apenas produtos, preços e regras reais do JSON.`,
  },
];

const DEF_MAP = Object.fromEntries(PROMPT_DEFINITIONS.map((d) => [d.id, d]));

function readOverridesMap() {
  try {
    if (!existsSync(OVERRIDES_FILE)) return {};
    const parsed = JSON.parse(readFileSync(OVERRIDES_FILE, 'utf8'));
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeOverridesMap(map) {
  mkdirSync(DATA_DIR, { recursive: true });
  writeFileSync(OVERRIDES_FILE, JSON.stringify(map, null, 2), 'utf8');
}

export function getActivePrompt(id, vars = {}) {
  const def = DEF_MAP[id];
  if (!def) throw new Error(`Prompt desconhecido: ${id}`);
  const overrides = readOverridesMap();
  const custom = overrides[id];
  let raw = custom && typeof custom.prompt === 'string' && custom.prompt.trim()
    ? custom.prompt
    : def.defaultPrompt;
  for (const [k, v] of Object.entries(vars || {})) {
    raw = raw.replaceAll(`{{${k}}}`, String(v ?? ''));
  }
  return raw;
}

export function getActivePromptDescriptor(id) {
  if (!DEF_MAP[id]) throw new Error(`Prompt desconhecido: ${id}`);
  const override = readOverridesMap()[id];
  const source = typeof override?.prompt === 'string' && override.prompt.trim() ? 'override' : 'default_file';
  const prompt = getActivePrompt(id);
  return { id, source, updatedAt: override?.updatedAt || null, hash: createHash('sha256').update(prompt).digest('hex'), characters: prompt.length };
}

export function savePromptOverride(id, promptText) {
  if (!DEF_MAP[id]) throw new Error(`Prompt desconhecido: ${id}`);
  const text = String(promptText || '').trim();
  if (!text) throw new Error('O texto do prompt não pode ficar vazio.');
  const overrides = readOverridesMap();
  overrides[id] = {
    prompt: text,
    updatedAt: new Date().toISOString(),
  };
  writeOverridesMap(overrides);
  return listPromptStudioData();
}

export function resetPromptOverride(id) {
  if (!DEF_MAP[id]) throw new Error(`Prompt desconhecido: ${id}`);
  const overrides = readOverridesMap();
  delete overrides[id];
  writeOverridesMap(overrides);
  return listPromptStudioData();
}

function maskKey(val) {
  const s = String(val || '').trim();
  if (!s) return null;
  if (s.length <= 8) return '****';
  return `${s.slice(0, 4)}...${s.slice(-4)}`;
}

export function getConnectionsSummary() {
  const selected = getStageModelConfig('storefront');
  const selectedProvider = resolveAiProvider(selected.provider);
  return {
    llm: {
      name: 'IA de texto selecionada',
      configured: selectedProvider.configured,
      model: selected.model,
      endpointUrl: selectedProvider.baseUrl,
      keyPreview: maskKey(selectedProvider.apiKey),
    },
    deepseek: {
      name: 'DeepSeek Flash (opcional)',
      configured: Boolean(process.env.DEEPSEEK_API_KEY?.trim()),
      model: process.env.DEEPSEEK_MODEL || 'deepseek-chat',
      endpointUrl: process.env.DEEPSEEK_ENDPOINT_URL || 'https://api.deepseek.com',
      keyPreview: maskKey(process.env.DEEPSEEK_API_KEY),
      activeStages: ['onboarding', 'catalog', 'understanding', 'storefront', 'extra_page', 'whatsapp_pack', 'pages', 'autofill', 'global_ai', 'sofia_reply', 'sofia_vision']
        .filter((stage) => String(getStageModelConfig(stage).provider).toLowerCase() === 'deepseek'),
    },
    supabase: {
      name: 'Supabase Auth & DB',
      configured: Boolean(process.env.VITE_SUPABASE_URL && process.env.VITE_SUPABASE_ANON_KEY),
      url: process.env.VITE_SUPABASE_URL || 'Modo Local (CG_PERSISTENCE=local)',
    },
    sdk: {
      name: 'Storefront Morph SDK + Zod',
      configured: true,
      files: [
        'shared/store-brief/store-brief-schema.mjs',
        'server/lib/store-pipeline.mjs',
      ],
    },
    overridesFile: OVERRIDES_FILE,
  };
}

export function listPromptStudioData() {
  const overrides = readOverridesMap();
  const prompts = PROMPT_DEFINITIONS.map((def) => {
    const ov = overrides[def.id];
    const isCustomized = Boolean(ov && typeof ov.prompt === 'string' && ov.prompt.trim());
    return {
      ...def,
      currentPrompt: isCustomized ? ov.prompt : def.defaultPrompt,
      isCustomized,
      updatedAt: ov?.updatedAt || null,
    };
  });
  return {
    prompts,
    stageModels: Object.fromEntries(STAGES.map((stage) => [stage, getStageModelConfig(stage)])),
    providers: listAiProviders(),
    connections: getConnectionsSummary(),
  };
}
