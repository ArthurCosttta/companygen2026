# Mapa operacional do WhatsApp

Este é o ponto de entrada para corrigir o atendimento. Leia este arquivo primeiro. Abra somente o arquivo da etapa que falhou, usando o `traceId` da conversa. Não é necessário percorrer o repositório inteiro.

## Busca em menos de um minuto

| Sintoma observado | Primeiro dado | Abra somente |
| --- | --- | --- |
| Áudio não recebeu resposta | Último `mediaTraces.steps` e `reason` | `poll.mjs` se não há `bubble_received`; `audio-extract.mjs` se falha `audio_extracted`; `transcribe-audio.mjs` se falha `audio_transcribed`; `send.mjs` se falha `whatsapp_delivery`. |
| Foto não foi entendida | `msgKey`, `image_extracted.debug`, `reason` | `image-extract.mjs` ou `describe-image.mjs`, conforme a primeira etapa com erro. |
| Resposta perdeu o assunto | `threadMemory[threadKey]`, `reply_handoff` | `attach-thread-context.mjs`, `attach-visual-context.mjs`, depois `choose-reply.mjs`. |
| Demora excessiva | `elapsedMs` por etapa no mesmo `traceId` | `ensure-local-whisper.mjs` se STT; `ask-model.mjs` se IA; `desktop/main.mjs` se entrega. |
| Mensagem desapareceu sem trilha | `msgKey` em `poll.mjs` | `poll.mjs` e a condição de deduplicação em `useWebviewWhatsappResponder.ts`. |

As entradas são caminhos relativos ao repositório. Para achar um símbolo, use `rg -n "nomeDoSímbolo" caminho/do/arquivo`, sem abrir o arquivo inteiro.

## Caminho único

```text
WhatsApp Web
  → shared/whatsapp-webview/poll.mjs (bolha, direção, tipo, msgKey; reserva temporária)
  → desktop/main.mjs + desktop/preload.cjs (IPC da mídia)
  → src/hooks/useWebviewWhatsappResponder.ts (orquestração e rajada)
      áudio  → audio-extract.mjs → transcribe-audio.mjs → texto transcrito
      imagem → image-extract.mjs → describe-image.mjs → descrição textual
      texto  → texto original
  → POST /api/whatsapp/ai/simulate-or-reply
  → server/whatsapp/core/handle-whatsapp-ai-routes.mjs
      → whatsapp_events.json: histórico e threadMemory[threadKey]
      → attach-visual-context.mjs / attach-thread-context.mjs
      → classify-and-respond-with-local-ai.mjs → choose-reply.mjs
      → menu, biblioteca, fatos do catálogo ou modelo configurado
  → resposta textual + replyParts + traceId
  → whatsapp_events.json: messageJobs[threadKey::msgKey] = resposta_pronta
  → shared/whatsapp-webview/send.mjs (envio real)
  → POST /api/whatsapp/ai/trace-event + /message-job (entrega confirmada ou falha)
  → desktop/main.mjs → settle-message.mjs (confirma ou libera cada msgKey no WebView)
```

O identificador da bolha (`msgKey`) liga captura, mídia e log. O `threadKey` liga mensagens e memória do mesmo cliente. `traceId` liga a decisão do servidor ao resultado do envio. Base64 de mídia não deve entrar no histórico, no prompt de resposta ou no log.

## Estado persistido por mensagem

`server/whatsapp/message-job-state.mjs` concentra as transições. `messageJobs` fica em `whatsapp_events.json`, limitado aos 500 registros mais recentes. `server/whatsapp/handle-message-job-route.mjs` recebe a confirmação do cliente e expõe registros pendentes. O servidor grava a resposta em `resposta_pronta` antes de devolvê-la; uma segunda chamada com o mesmo `threadKey::msgKey` reutiliza essa resposta. O hook envia `msgKeys` de toda a rajada, e `settle-message.mjs` só marca os balões como concluídos depois do resultado terminal.

Ao reabrir o desktop, o hook consulta `GET /api/whatsapp/ai/message-job`. Um registro com texto transformado ou resposta pronta retoma a etapa de decisão/envio. Um registro apenas `recebida` libera seu `msgKey` em `settle-message.mjs`; `poll.mjs` o recupera mesmo se a bolha for anterior à inicialização da sessão e repete **o mesmo caminho de extração**, inclusive para áudio e foto. O limite de tentativas é três. `delivery_unconfirmed` fica fora da retomada automática para evitar uma segunda mensagem após um clique cujo efeito ainda não foi observado.

| Estado | Próximo resultado permitido |
| --- | --- |
| `recebida` | `processando`, `falha_recuperavel`, `entregue` para outro balão da mesma rajada, ou `encerrada_sem_resposta` |
| `processando` | `resposta_pronta`, `falha_recuperavel`, `entregue` para outro balão da rajada, ou `encerrada_sem_resposta` |
| `resposta_pronta` | `entregue`, `falha_recuperavel` ou `encerrada_sem_resposta` |
| `falha_recuperavel` | nova tentativa de `processando` ou envio da `resposta_pronta`; após o limite, `encerrada_sem_resposta` |
| `entregue` / `encerrada_sem_resposta` | terminal; nenhuma nova decisão |

O `replyJobId` do desktop deriva de `threadKey::msgKey`. `click-send.mjs` conserva a tentativa no armazenamento do WebView e só confirma após observar uma nova bolha de saída com o texto esperado. Se houve clique sem bolha observável, ou texto confirmado com mídia incompleta, o hook registra `delivery_unconfirmed` e **não** reenvia automaticamente. A conversa precisa ser conferida antes de outra tentativa. Uma falha antes do clique libera o registro para nova tentativa.

O débito de modelo usa um `referenceId` curto derivado do hash de `threadKey::msgKey`; o ledger local ignora um segundo débito com a mesma referência. Respostas de catálogo, menu e Biblioteca percorrem a escolha local antes de chamar `ask-model.mjs`. Uma resposta pronta persistida é reaproveitada na retomada. Se o processo cair durante a chamada ao modelo antes de salvar a resposta, a consulta pode ser repetida; a referência impede um segundo débito local, mas não recupera o texto que o provedor teria retornado.

## Dados que entram na decisão

`handle-whatsapp-ai-routes.mjs` lê em paralelo `loadProfileState`, `whatsapp_events.json`, `sofia_brain.json`, `skus.json`, documentos do negócio, configuração do bot, `storefront-cg1.json`, `publication-cg1.json` e `storefront-cg1-published.json` (linhas 174–210). A vitrine publicada define o link que o menu pode enviar. `normalizeCatalogProducts(profile, diskSkus)` fornece os itens confirmados. `loadCustomQuickReplies` fornece mensagens aprovadas da Biblioteca. `ask-model.mjs` recebe somente os fatos selecionados do catálogo, oito mensagens recentes e o prompt ativo `sofia_atendimento` de `server/lib/prompt-registry.mjs`. Se um fato não existe nesses dados, a resposta deve pedir confirmação, nunca preencher a lacuna por suposição.

No atendimento ao vivo, `handle-whatsapp-ai-routes.mjs` retira os produtos quando não existe vitrine publicada ou publicação legada com URL. Quando existe publicação, só aceita SKUs presentes no snapshot publicado ou em `allowedSkus` da publicação legada; produtos extras de `skus.json` não entram por acidente. Uma publicação nova entra no próximo carregamento da rota, sem cache de catálogo por conversa.

Para descobrir por que uma resposta ficou genérica, compare nesta ordem: `reply_handoff.output` → `threadMemory[threadKey]` → itens normalizados do catálogo → mensagem aprovada da Biblioteca → `reply_draft.output` e `decisionReason`. Isso separa perda de entrada, perda de contexto e escolha ruim da resposta.

## Índice de arquivos por responsabilidade

| Etapa | Arquivo | Contrato e ponto de falha |
| --- | --- | --- |
| Detectar mensagem | `shared/whatsapp-webview/poll.mjs` | Distingue texto, áudio, imagem e direção; devolve `items[]` com `msgKey`. Se omitir a bolha, nenhuma etapa seguinte começa. |
| Confirmar bolha | `shared/whatsapp-webview/settle-message.mjs` | Fecha ou libera a reserva do `msgKey` depois da entrega, supressão definitiva ou falha recuperável. |
| Confirmar envio | `shared/whatsapp-webview/click-send.mjs` | Clica uma vez, observa bolha de saída e devolve `outgoing_bubble_confirmed` ou `delivery_unconfirmed`; persiste o `replyJobId` no WebView. |
| Expor IPC | `desktop/preload.cjs` | Ponte restrita entre a UI e o processo Electron. |
| Executar IPC | `desktop/main.mjs` | Roteia extração, transcrição, visão e envio. Inicia o serviço local de mídia em segundo plano. Também conserva a digitação gradual que protege o número. |
| Extrair áudio | `shared/whatsapp-webview/audio-extract.mjs` e `audio-capture-hook.mjs` | Recebe `msgKey`; entrega bytes, MIME e duração. Não escolhe outro áudio da conversa quando a bolha não é encontrada. |
| Transcrever áudio | `server/whatsapp/media/transcribe-audio.mjs` | Valida assinatura real do arquivo, tamanho e duração; entrega `transcript` ou `reason`. `transcribe-local.mjs` e `ensure-local-whisper.mjs` ligam o serviço Python. |
| Extrair imagem | `shared/whatsapp-webview/image-extract.mjs` | Recebe `msgKey`; abre a foto daquela bolha e tenta obter imagem de resolução útil. Entrega bytes, dimensões ou `reason` com diagnóstico. |
| Identificar imagem | `server/whatsapp/media/describe-image.mjs` | Recebe a foto extraída; entrega `description` e `model` ou `reason`. O serviço local está em `scripts/transcribe_audio.py`. |
| Agrupar rajada | `shared/sofia/debounce-accumulator.mjs` | Junta textos e `mediaTrace` por conversa; mantém teto de espera. |
| Orquestrar resposta | `src/hooks/useWebviewWhatsappResponder.ts` | Recebe cada tipo, chama seu transformador e envia apenas texto identificado ao servidor. Registra `bubble_received`, extração, identificação e `whatsapp_delivery`. |
| Persistir e decidir | `server/whatsapp/core/handle-whatsapp-ai-routes.mjs` | Lê perfil, catálogo publicado, mensagens e `threadMemory`; salva decisão, memória e trilha. Este ainda é o arquivo mais concentrado do fluxo. |
| Contexto da imagem | `server/whatsapp/media/attach-visual-context.mjs` | Recupera `lastVisual` da conversa por até 10 minutos, somente em referência à foto. Uma imagem nova que falhou nunca herda a descrição antiga. |
| Contexto do item | `server/whatsapp/attach-thread-context.mjs` | Recupera somente `lastItem` que o cliente citou explicitamente. Lista enviada pelo bot não define `lastItem`. |
| Escolher resposta | `server/whatsapp/choose-reply.mjs` | Ordem: bloqueio de injeção; falha de áudio/imagem; descrição visual; menu; biblioteca; fatos; modelo. O modelo de resposta recebe texto, sem imagem binária. |
| Menu | `server/whatsapp/compose-menu-reply.mjs` | Pedido de menu/catálogo/vitrine retorna link publicado; se a loja está em rascunho, retorna cinco itens formatados. |
| Modelo e prompt | `server/whatsapp/build-model-context.mjs`, `server/whatsapp/ask-model.mjs`, `server/lib/prompt-registry.mjs` | Só para perguntas não resolvidas por fatos e biblioteca. Envia prompt estável, contexto publicado versionado, memória isolada por `threadKey`, histórico recente e pergunta atual. Estágio `sofia_reply`; uso e cache são normalizados em `server/lib/llm-usage.mjs`. |
| Estado | `server/whatsapp/empty-events.mjs`, `normalize-events.mjs`, `handle-events-route.mjs` | `whatsapp_events.json` contém `simulatorMessages`, `threadMemory` e os últimos 100 `mediaTraces`. A rota GET expõe os últimos 30. |
| Estado da mensagem | `server/whatsapp/message-job-state.mjs`, `handle-message-job-route.mjs` | Persiste transição por `threadKey::msgKey`, resposta pronta e motivo de falha. GET devolve pendências para retomada ao abrir o desktop. |
| Log posterior | `server/whatsapp/handle-trace-event-route.mjs`, `media/sanitize-trace-steps.mjs` | Acrescenta entrega/falha por `traceId`; remove base64 e limita tamanho do texto. |

## Contrato por tipo recebido

| Tipo | Transformação obrigatória antes da resposta | Se falhar |
| --- | --- | --- |
| Texto | Normalizar sem perder conteúdo. | Registrar falha de leitura da bolha. |
| Áudio | Extrair `msgKey` → validar MIME/assinatura → transcrever → entregar texto da transcrição. | `audio_extracted` ou `audio_transcribed` com `reason`; pedir repetição por texto, sem inventar conteúdo. |
| Imagem | Extrair foto da bolha exata → validar dimensões → identificar → entregar descrição textual. | `image_extracted` ou `image_identified` com `reason`; pedir reenvio, sem usar outra foto. |
| Documento/vídeo/figurinha | `poll.mjs` distingue o tipo por elemento do WebView e substitui o nome do arquivo por um marcador do tipo. | `choose-reply.mjs` informa que ainda não analisa esse formato; `unsupported_media_type` registra a limitação. Extração do conteúdo desses formatos continua pendente. |

## Contexto persistente

`threadMemory[threadKey]` em `whatsapp_events.json` guarda nome, intenção, `lastItem`, `lastVisual`, última pergunta e resposta. `simulatorMessages` guarda o histórico usado por `ask-model.mjs`. No chat com o próprio número, a chave é `wv:self-chat`; em clientes comuns é o telefone/JID. Ao abrir uma nova mensagem, o servidor lê a memória **antes** de decidir. Após responder, grava a nova memória no mesmo arquivo. Referências como “quanto custa esse?” usam `lastItem` por até 24 horas; “o que é isso nessa foto?” usa `lastVisual` por até 10 minutos. Em “isso” sem objeto explícito, prevalece o referente mais recente. Uma falha de identificação de imagem bloqueia a reutilização de foto anterior. O texto enviado ao modelo inclui no máximo oito mensagens recentes da mesma conversa, até 500 caracteres cada (`ask-model.mjs`).

## O que já foi observado, sem inferência

- O teste real “Pode me mandar o menu?” respondeu com fallback genérico no processo antigo. Após recompilar e reiniciar o servidor, “menu” exibiu cinco serviços no WhatsApp. O log registrou `received → bubble_received → reply_handoff → reply_draft → whatsapp_delivery` com entrega `send_button`.
- O áudio OGG de uma sondagem local gerou transcrição correta em aproximadamente 6,1 s (`scratch/stt-probe.out.log`). Isso comprova o transcritor isolado; **não comprova** extração e resposta de todo áudio recebido no WhatsApp.
- Houve falha real `full_image_unavailable` na extração de foto (`scratch/desktop-retry.err.log`). A seleção estrita impede que uma foto antiga de outra bolha seja identificada como a nova, mas a extração da foto atual ainda precisa ser corrigida no aplicativo.
- O serviço local de áudio/visão iniciava sob demanda e pode esperar até 25 s por tentativa de inicialização. O desktop agora inicia o preparo em segundo plano; é preciso verificar a latência no próximo áudio real.
- O histórico antigo tinha `discussedSkus` com cinco itens após o bot enviar o menu. Isso contaminava a escolha do “item anterior”. `lastItem` passou a depender de uma citação explícita do cliente. Precisa de validação real após reiniciar o servidor com essa alteração.
- O caminho antecipado de confirmação foi substituído por reserva temporária no `poll.mjs`, estado persistido no servidor e confirmação pelo `settle-message.mjs`. O fluxo foi editado sem execução de testes ou aplicativo, por instrução do usuário; a entrega real ainda não foi observada depois da mudança.
- A pergunta ambígua “o que é isso?” podia receber simultaneamente a última foto e o último item. `attach-visual-context.mjs` e `attach-thread-context.mjs` agora escolhem o referente mais recente e nunca anexam item a um pedido explícito sobre foto. Ainda requer uma conversa real com foto e item para validar o resultado visível.
- O teste focado `onda6-whatsapp-pix.test.mjs` ainda falha no segundo pedido com `Créditos insuficientes para consultar a IA` (linha 132). É uma falha separada do tratamento de mídia; investigar orçamento/cobrança antes de declarar a suíte verde.
- `compose-factual-reply.mjs` agora responde ao pedido de produto identificado sem consultar modelo. Essa edição foi feita sem rodar a suíte, por instrução do usuário; o 402 anterior é um diagnóstico histórico, não um resultado verificado após a mudança.
- O fluxo de envio não trata mais o clique no botão como entrega confirmada. Uma bolha de saída deve aparecer; se não aparecer, a tentativa fica incerta e é retirada da retomada automática. Sem validação no aplicativo, a compatibilidade dos seletores do WhatsApp Web ainda é uma hipótese de implementação.

## Onde olhar primeiro quando falhar

1. Abra o último `mediaTraces` da conversa no `whatsapp_events.json`; procure `status: error` e `reason`. O arquivo fica em `%USERPROFILE%\.companygen\workspaces\<id-da-loja>\whatsapp_events.json` no modo local.
2. Se não existir `received`, inspecione `poll.mjs` e a seleção da conversa. Se existir `received` mas não `audio_extracted`/`image_extracted`, inspecione o ramo de mídia em `useWebviewWhatsappResponder.ts`.
3. Se a extração falhou, abra apenas `audio-extract.mjs` ou `image-extract.mjs`. Se a extração passou e a identificação falhou, abra apenas `transcribe-audio.mjs` ou `describe-image.mjs`.
4. Se `reply_handoff` não contém a transcrição/descrição correta, inspecione o acumulador e `attach-visual-context.mjs`. Se contém o dado correto mas `reply_draft` é ruim, inspecione `choose-reply.mjs`, o catálogo confirmado e o prompt ativo.
5. Se `reply_draft` está certo e `whatsapp_delivery` falhou, inspecione `shared/whatsapp-webview/send.mjs` e `desktop/main.mjs`.

Nesta execução o usuário reservou toda a validação para si. A primeira revisão manual deve enviar texto, áudio e foto **na conversa real do aplicativo desktop**, conferir a resposta visível e as etapas do mesmo `traceId`. Não declarar mídia funcionando apenas pela edição.


