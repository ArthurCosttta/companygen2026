# CompanyGen: caminho único do onboarding ao atendimento

## Criação inicial

```mermaid
flowchart LR
  A[Primeira tela preservada] --> A2[Confirmação do catálogo real]
  A2 --> B[analyze-brief\ndesktop_onboarding_perguntas]
  B --> C[5 respostas tipadas\ntexto, preço, mídia, equipe, condições]
  C --> U[understand-business\nestacao1_entendimento_storebrief]
  U --> D[StoreBrief v3 validado contra o catálogo]
  D --> E[build-package\nestacao2_editorial_html_v18]
  E --> F[vitrine.html]
  D --> G[3 telas selecionadas\ncompileExtraPagesFromBrief]
  F --> H[estacao3_whatsapp\n30 mensagens]
  G --> H
  F --> I[storefront-cg1.json\neditor e ZIP]
  G --> I
  H --> J[whatsapp-pack-30.json]
  J --> K[whatsapp_flows.json\n30 rascunhos]
  K --> L[Aprovação do lojista]
  L --> M[Sofia: loadCustomQuickReplies]
```

| Ponto | Entrada | Saída e regra |
| --- | --- | --- |
| Primeira tela e revisão | Nome, nicho, descrição, planilha ou itens reais | O lojista confirma nomes e preços. A confirmação marca os itens como revisados; nenhum produto fictício é criado a partir do nicho. |
| Etapa 4 | `POST /api/store-molde/analyze-brief` | O prompt ativo é `desktop_onboarding_perguntas`. Exige cinco perguntas válidas; tipos ricos são preservados. `Responder com IA` alimenta cada resposta. |
| Etapa 5 | `POST /api/pipeline/understand-business` | Exige catálogo confirmado e cinco respostas não vazias. Envia esses dados ao prompt `estacao1_entendimento_storebrief`. O servidor recusa mudança de SKU, nome, preço, foto ou WhatsApp e salva o `StoreBrief` entendido. |
| Geração | `POST /api/pipeline/build-package` | Aceita somente o `StoreBrief` salvo pelo entendimento, usa `estacao2_editorial_html_v18`, compila as extras e envia o contexto do HTML pronto ao `estacao3_whatsapp`. O pacote publicável recusa `skipGlm` e `blueprint_json`; a UI exige IDs e hashes dos dois prompts antes de publicar. |
| Persistência | `storefront-cg1.json`, `whatsapp-pack-30.json`, `publication-cg1.json`, `whatsapp-cg1.json` | Guarda prompt, renderizador, modelo, uso de tokens, vitrine, extras e pack. Editor/ZIP leem o mesmo estado. |
| WhatsApp | `whatsapp_flows.json` | Mensagens novas entram como `draft`/`enabledInBot:false`. Aprovação ativa as respostas; fluxos manuais existentes permanecem. Sofia lê os aprovados e injeta nome, SKU, preço e link atuais. |

## Alterar ou adicionar um produto

1. O editor de catálogo salva o perfil por `server/workspace.mjs`.
2. Para páginas novas, o prompt exige `cg-catalog-data` e `data-cg-catalog-root`. `patchEditorialCatalogData` troca somente o JSON embutido. O JavaScript e CSS autorais da página renderizam os itens atualizados na próxima abertura, sem reescrever o HTML completo.
3. As três telas extras conhecidas são recompiladas localmente a partir do mesmo `StoreBrief`. Se a página antiga não tiver o contrato ou uma tela extra desconhecida não puder ser atualizada, `staleCatalog:true` impede o ZIP até a migração.
4. O Pack WhatsApp anterior fica `staleWhatsapp:true`; apenas os fluxos gerados `cg1_` viram rascunho. O editor oferece “Atualizar só WhatsApp”, que envia ao prompt o contexto da vitrine já atualizada.
5. Se mudarem nome, marca ou dados da loja, a vitrine editorial e o WhatsApp ficam vencidos; a recompilação usa o StoreBrief atualizado e o mesmo prompt da Seção 2. O ZIP é liberado quando vitrine, extras e Pack estiverem coerentes. Fluxos manuais e anti-ban continuam no caminho existente.

## Sofia e anti-ban

O pack aprovado entra por `loadCustomQuickReplies` no atendimento existente de `server/ai-sofia-local.mjs`. O fluxo de recebimento e envio continua em `server/workspace.mjs` e `src/hooks/useWebviewWhatsappResponder.ts`; classificação, memória curta, proteção contra inventar preço, crédito de atendimento e controles de envio/anti-ban continuam nesse caminho. A geração das 30 mensagens não envia campanha por si só: apenas prepara rascunhos.

## Prompts e provedores

O Prompt Studio (`/prompt-studio`) permite editar `desktop_onboarding_perguntas`, `estacao1_entendimento_storebrief`, `estacao2_editorial_html_v18` e `estacao3_whatsapp` por ID, além de escolher provedor e modelo por etapa. O prompt v18 padrão fica em `server/prompts/estacao2-editorial-html-v18.txt`. O blueprint e o compilador visual antigo foram removidos; a vitrine publicável exige HTML editorial com prova do prompt. `estacao1_perguntas` é rota separada e não é chamada pelo onboarding.

`CG_LLM_PROVIDER=runpod` é o padrão. `CG_LLM_PROVIDER_ONBOARDING`, `CG_LLM_PROVIDER_STOREFRONT` e `CG_LLM_PROVIDER_WHATSAPP_PACK` permitem trocar cada geração para `deepseek` após configurar a chave. O adaptador registra `model`, `provider`, `usage` e os tokens de cache retornados. Para DeepSeek, `user_id` derivado de hash isola o contexto por lojista; o cache funciona por prefixo igual e não é garantido. A Sofia ao vivo ainda usa sua configuração GLM independente.

## Limite de custo e validação

O teste real controlado do prompt v18 no RunPod usou 2.375 tokens de entrada, 5.905 de saída e 175 s. O preço exato no RunPod depende do endpoint/GPU contratado. O custo do pacote inteiro requer somar a chamada do WhatsApp e eventuais chamadas do onboarding. A UI mostra créditos estimados; a rota `build-package` ainda não efetua débito de créditos, portanto essa cobrança precisa ser unificada antes de ativação comercial.

Validações locais: schema v3, hash do prompt, contrato do DeepSeek sem chamada paga, bloqueio da compilação genérica, persistência do pacote, atualização de catálogo sem nova geração, TypeScript, build e E2E Chromium em 1440×900 e 390×844. Prints do fluxo simulado: `scratch/pipeline-e2e-current/`. Os dez HTMLs manuais anteriores são apenas fixtures de transporte e foram rejeitados como padrão visual. Uma geração real no RunPod e sua auditoria visual continuam pendentes; não há aprovação de qualidade de dez lojas.
