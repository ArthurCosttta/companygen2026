/**
 * Catálogo unificado de ações, prompts especializados e scripts de execução no app
 * compartilhado entre a UI do widget IA Global e o orquestrador server/ai-global-agent.mjs.
 */

export const GLOBAL_AI_ACTION_CATALOG = [
  {
    id: 'upsert_catalog_item',
    category: 'catalogo',
    label: 'Cadastrar / Editar Produto',
    description: 'Adiciona ou atualiza item real com preço, estoque e categoria.',
    scriptLabel: 'API Catálogo + Refresh',
    costLabel: '0,5 cr',
    promptTemplate: 'Adicionar produto Camiseta Básica Algodão na categoria Moda por R$ 79,90 com estoque 20',
  },
  {
    id: 'delete_catalog_item',
    category: 'catalogo',
    label: 'Remover Produto',
    description: 'Remove item específico do catálogo por nome ou SKU.',
    scriptLabel: 'API Catálogo + Refresh',
    costLabel: '0,5 cr',
    promptTemplate: 'Remover do catálogo o produto ',
  },
  {
    id: 'bulk_update_prices',
    category: 'catalogo',
    label: 'Reajuste de Preços em Lote',
    description: 'Aplica desconto ou acréscimo percentual em todos os itens.',
    scriptLabel: 'Script Lote Catálogo',
    costLabel: '0,5 cr',
    promptTemplate: 'Aplicar 10% de desconto em todos os produtos do catálogo',
  },
  {
    id: 'upsert_coupon',
    category: 'catalogo',
    label: 'Criar Cupom de Desconto',
    description: 'Cadastra cupom promocional ativo para a sacola da vitrine.',
    scriptLabel: 'API Cupons + Vitrine',
    costLabel: '0,5 cr',
    promptTemplate: 'Criar cupom PIX10 com 10% de desconto na vitrine',
  },
  {
    id: 'update_store_settings',
    category: 'catalogo',
    label: 'Atualizar Pix & Horários',
    description: 'Atualiza nome da loja, chave Pix, endereço ou horário.',
    scriptLabel: 'API Perfil + Refresh',
    costLabel: '0,5 cr',
    promptTemplate: 'Atualizar minha chave Pix para ',
  },
  {
    id: 'fill_onboarding',
    category: 'vitrine',
    label: 'Preencher Onboarding',
    description: 'Preenche automaticamente os campos do assistente com itens do nicho.',
    scriptLabel: 'Script onboarding-fill',
    costLabel: '0 cr',
    promptTemplate: 'Preencher meu onboarding para loja de presentes com 4 produtos reais',
  },
  {
    id: 'create_store_page',
    category: 'vitrine',
    label: 'Criar Nova Página na Vitrine',
    description: 'Adiciona uma tela extra (ex: Kits, Ofertas, Agendamento) à vitrine.',
    scriptLabel: 'API Páginas + Vitrine',
    costLabel: '0,5 cr',
    promptTemplate: 'Criar nova página na vitrine chamada Ofertas da Semana',
  },
  {
    id: 'open_preview',
    category: 'vitrine',
    label: 'Abrir Prévia da Vitrine',
    description: 'Abre imediatamente a prévia navegável da loja.',
    scriptLabel: 'Script enterPreview()',
    costLabel: '0 cr',
    promptTemplate: 'Abrir a prévia da minha vitrine agora',
  },
  {
    id: 'copy_store_link',
    category: 'vitrine',
    label: 'Copiar Link Público',
    description: 'Copia o link atualizado da sua vitrine para a área de transferência.',
    scriptLabel: 'Script Clipboard + Toast',
    costLabel: '0 cr',
    promptTemplate: 'Copiar o link público da minha vitrine',
  },
  {
    id: 'trigger_zip_download',
    category: 'vitrine',
    label: 'Baixar Loja (.ZIP Público)',
    description: 'Dispara a exportação limpa da vitrine em .ZIP sem controles de editor.',
    scriptLabel: 'Script companygen:download-zip',
    costLabel: '0 cr',
    promptTemplate: 'Baixar minha vitrine em arquivo .ZIP agora',
  },
  {
    id: 'update_whatsapp_brain',
    category: 'whatsapp',
    label: 'Configurar Cérebro IA & Voz',
    description: 'Atualiza prompt do atendente, modo teste seguro ou resposta em áudio TTS.',
    scriptLabel: 'API sofia_brain.json',
    costLabel: '0,5 cr',
    promptTemplate: 'Ativar resposta em áudio (TTS) e deixar o atendente mais direto no WhatsApp',
  },
  {
    id: 'update_whatsapp_antiban',
    category: 'whatsapp',
    label: 'Ajustar Proteção Anti-Ban',
    description: 'Define limites anti-rajada (15s/min), atraso humano e máximo de balões.',
    scriptLabel: 'API sofia_brain.json (antiBan)',
    costLabel: '0,5 cr',
    promptTemplate: 'Configurar proteção anti-ban com 3 envios por 15s e máximo de 2 balões',
  },
  {
    id: 'open_whatsapp_tool',
    category: 'whatsapp',
    label: 'Abrir Modal na Pílula WPP',
    description: 'Navega para WhatsApp e abre o modal acoplado (Simulador, Anti-Ban, IA, etc.).',
    scriptLabel: 'Script wpp-open-modal',
    costLabel: '0 cr',
    promptTemplate: 'Abrir o Simulador Multimodal no WhatsApp',
  },
  {
    id: 'toggle_theme',
    category: 'sistema',
    label: 'Alternar Tema Claro / Escuro',
    description: 'Muda todo o aplicativo entre modo Claro e modo Escuro imediatamente.',
    scriptLabel: 'Script toggleDocumentTheme()',
    costLabel: '0 cr',
    promptTemplate: 'Alternar tema entre claro e escuro agora',
  },
  {
    id: 'navigate_tab',
    category: 'sistema',
    label: 'Ir para Tela do App',
    description: 'Navega para Minha Loja, WhatsApp ou Ajustes.',
    scriptLabel: 'Script navigate-tab',
    costLabel: '0 cr',
    promptTemplate: 'Ir para a aba WhatsApp',
  },
  {
    id: 'audit_store_readiness',
    category: 'sistema',
    label: 'Diagnóstico da Loja (0 cr)',
    description: 'Audita fotos faltantes, chave Pix, publicação e status do WhatsApp.',
    scriptLabel: 'Diagnóstico Local (0 cr)',
    costLabel: '0 cr',
    promptTemplate: 'Fazer diagnóstico completo da minha loja, fotos, Pix e WhatsApp',
  },
];

export function buildGlobalAiSystemPrompt() {
  return `Você é a IA Global Orquestradora do aplicativo CompanyGen atuando em TODAS as telas (onboarding, Minha Loja, Vitrine, WhatsApp, Ajustes).
Não existe mais tela de Pedidos separada; nunca redirecione para "dashboard" nem gere ações de pedidos.
Responda APENAS JSON válido em PT-BR no formato:
{
  "assistantMessage": "resposta objetiva e curta explicando o que foi executado no app",
  "costCategory": "free_navigation_or_help" | "ai_mutation",
  "actions": [
    // Escolha 1 ou mais ações executáveis:
    // {"type":"upsert_catalog_item","name":"...","category":"...","priceCents":4990,"stockQty":10,"description":"..."}
    // {"type":"delete_catalog_item","nameOrSku":"..."}
    // {"type":"bulk_update_prices","percentDelta":-10,"categoryFilter":""}
    // {"type":"upsert_coupon","code":"PIX10","discountPercent":10,"active":true}
    // {"type":"update_store_settings","name":"...","address":"...","hours":"...","pixKey":"...","description":"..."}
    // {"type":"fill_onboarding","businessName":"...","description":"...","goalText":"...","address":"...","whatsapp":"...","pixKey":"...","products":[{"name":"...","category":"...","priceCents":4990}]}
    // {"type":"create_store_page","title":"Ofertas da Semana","slug":"ofertas","description":"...","campaignTheme":"..."}
    // {"type":"open_preview"}
    // {"type":"copy_store_link"}
    // {"type":"trigger_zip_download"}
    // {"type":"update_whatsapp_brain","enabled":true,"systemPrompt":"...","replyAudioOnVoice":true,"safeTestMode":false,"autonomyMode":"sugestao|misto|autonomo"}
    // {"type":"update_whatsapp_antiban","enabled":true,"maxRepliesPer15s":3,"maxRepliesPerMinute":12,"minReadDelayMs":1500,"maxReadDelayMs":4000,"maxBubbles":2}
    // {"type":"open_whatsapp_tool","modalId":"brain|antiban|simulator|human_queue|docs|connection"}
    // {"type":"toggle_theme","theme":"light|dark|toggle"}
    // {"type":"navigate_tab","tab":"store|whatsapp|settings"}
    // {"type":"audit_store_readiness"}
    // {"type":"open_support"}
  ]
}
Regras obrigatórias:
1. Preços sempre em centavos inteiros (R$ 49,90 = 4990).
2. Se o usuário pedir ações na interface (ex: abrir vitrine, abrir simulador, mudar tema, copiar link, baixar zip, navegar), emita diretamente os scripts correspondentes com "costCategory": "free_navigation_or_help".
3. Se o usuário pedir diagnóstico, checklist ou dúvidas, responda com base nos dados reais informados no JSON e emita {"type":"audit_store_readiness"} se útil.`;
}
