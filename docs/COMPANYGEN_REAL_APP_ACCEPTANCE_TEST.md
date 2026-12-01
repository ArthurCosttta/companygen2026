# Prompt de execução — prova real do CompanyGen no computador do usuário

## Objetivo inegociável

Faça o CompanyGen funcionar para uma pessoa comum: ela deve conseguir entrar no app, cadastrar ou importar seu catálogo, responder cinco perguntas personalizadas, gerar uma loja própria, abrir e compartilhar a página, receber atendimento contextual no WhatsApp, editar itens e entender como atualizar a vitrine. **Não declare aprovação com base apenas em testes de backend.** Execute a jornada pela interface real no computador do usuário e confirme o resultado nas telas.

Use a sessão do CompanyGen já logada para a geração. Depois, use o perfil do navegador em que o WhatsApp Web já está logado para testar o atendimento. Não crie outros perfis, não peça credenciais, não troque a conta do usuário e não mande mensagens a clientes reais. Envie apenas para uma conversa de teste controlada. Se ela não existir, prepare todo o restante e peça somente a identificação dessa conversa antes de enviar.

## Entregáveis preparados antes de gastar créditos

Crie uma loja fictícia inédita chamada **Bicho & Brisa**, com identidade visual apropriada a pet shop. Entregue em uma pasta `teste-companygen/bicho-e-brisa/`:

- `catalogo.xlsx` com exatamente 18 SKUs e colunas: SKU, nome, categoria, descrição factual, preço em centavos ou `sob consulta`, estoque, controle de estoque, variação, disponibilidade, caminho da foto e tipo (`produto` ou `serviço`). Inclua pelo menos duas rações com tamanhos diferentes, brinquedos, higiene, um item esgotado, banho com preço confirmado e tosa sob consulta. Use preços e estoque **fictícios claramente identificados como dados de teste**.
- `logo.svg`, foto de capa e fotos distintas dos itens. Não use fotos, nomes ou marca de outra loja; não confunda nome do arquivo com conteúdo da imagem.
- `ficha-da-loja.json` com nome, nicho, descrição, endereço e horário fictícios, área de entrega, regras de pagamento, WhatsApp de teste controlado e referências aos ativos.
- `manifest.json` com hash SHA-256, tamanho e relação entre cada arquivo e SKU.
- `roteiro.md` com fatos que a IA pode afirmar, fatos desconhecidos que deve confirmar e as respostas dadas às cinco perguntas.

Antes da geração paga, use pacotes simulados para testar também **loja de roupas com tamanhos e estoque por variação** e **prestador de serviços sem preço fixo**. Esses dois testes verificam contratos e comportamento; nunca os apresente como prova de qualidade de uma geração real.

## Execução rápida no computador

Crie `scripts/testar-companygen-local.py` para acelerar a operação da UI. Reutilize as janelas e sessões já abertas. Tente Playwright por seletores e acessibilidade quando houver acesso à aba existente; use `pywinauto` para controles do aplicativo desktop e Computer Use para observar, operar elementos não alcançáveis e confirmar resultados. Não abra um novo perfil só para automatizar. Não use coordenadas fixas como caminho principal.

O script deve ter etapas retomáveis e registrar, para cada ação: horário, tela, seletor/controle usado, clique ou texto enviado, condição de conclusão, duração, screenshot e erro. Espere por eventos reais — elemento visível, resposta da rota, arquivo baixado, status do job — sem `sleep` longo. Separe o tempo gasto em automação, espera pelo modelo e espera pelo WhatsApp. Não reinicie testes que passaram sem mudança relevante.

Use `docs/WHATSAPP_FLOW_MAP.md` como índice do atendimento e os mapas do repositório para localizar apenas os arquivos necessários. Antes de qualquer edição, identifique o responsável pela etapa que falhou e seus chamadores diretos.

## Fase 1 — prova local sem IA paga

Pelo mesmo caminho de build e publicação usado no app, injete uma resposta simulada **somente no ambiente de teste**, com vitrine, três extras e Pack de 30 mensagens. Confirme:

1. Pacote completo valida, publica uma revisão e debita uma vez.
2. Clique repetido, recarga e reconexão não chamam o provedor nem debitam de novo.
3. Tela ausente, catálogo alterado, HTML inválido ou Pack incompleto impedem publicação e cobrança.
4. Falha na publicação deixa a revisão anterior íntegra e não debita.
5. Após reinício do `.bat`, job, ficha, catálogo, revisão e saldo continuam consistentes.

Guarde a resposta válida para **reprodução** após correções. Identifique claramente no trace quando uma execução é reprodução e quando é chamada real. A reprodução deve atravessar o fluxo do app; não use um HTML solto como substituto da interface.

## Fase 2 — jornada real do lojista no app

Use uma conta de lojista comum já logada; não conclua nenhuma etapa por painel admin, banco ou edição manual de JSON. Faça e documente cada ação abaixo na UI:

1. Abrir o app e confirmar conta, saldo inicial e ausência de dados de outra loja.
2. Importar `catalogo.xlsx`; comparar 18/18 SKUs, nomes, descrições, preços, variações, fotos e estoque com a planilha. Adicionar um item pela UI, editá-lo e conferir persistência; para a geração, mantenha manifesto e catálogo sincronizados.
3. Avançar e voltar no onboarding; confirmar que dados importados, logo, fotos e respostas não somem.
4. Gerar exatamente cinco perguntas realmente específicas ao nicho e a itens/serviços do catálogo. Responder por opções; usar **Responder com IA** uma vez com texto e uma vez com anexo. Confirmar que a resposta preenchida é exibida e pode ser revista.
5. Selecionar três telas extras; desmarcar e remarcar uma para testar custo e estado. Conferir resumo, saldo, 18 itens e cinco respostas.
6. Clicar **uma única vez** em **Construir Minha Loja**. Antes do clique, registrar `clientJobId`, hash do input, quantidade e SKUs, IDs das três telas, provedor/modelo e IDs/hashes dos prompts. Não disparar outra chamada paga automaticamente.
7. Acompanhar o mesmo job até `finish_reason`. Registrar duração por etapa, tokens de entrada e saída, `prompt_cache_hit_tokens`, `prompt_cache_miss_tokens`, custo estimado, erro ou sucesso. Preservar resposta bruta e parcial no job.
8. Validar **cada** SKU, nome, preço, estoque e foto do input contra StoreBrief e página. Confirmar vitrine, três HTMLs completos e Pack WhatsApp com 30 mensagens personalizadas. Não aceite placeholders, catálogo de outra loja ou fatos inventados.
9. Confirmar publicação de **uma única revisão** com vitrine, extras e Pack vinculados; saldo atualizado e **um único débito de 19 créditos após sucesso**. Recarregar, fechar e reabrir o app: resultado, revisão e saldo devem permanecer, sem nova geração.

## Fase 3 — páginas, botões e ZIP

Abra vitrine e as três extras pelo app e pelo link publicado, em **1440×900** e **390×844**. Salve oito prints com nome da página e viewport. Em cada página, confira CSS, logo, fotos, legibilidade, adequação ao nicho, zero overflow horizontal, zero erro de console, zero imagem quebrada e links válidos.

Teste filtros, busca se existir, variações, item esgotado, serviço sob consulta, carregar mais, CTAs de WhatsApp e navegação entre telas. Clique **Ver Prévia**, **Ver Vitrine Online**, **Baixar ZIP** e **Atualizar/Publicar Vitrine** quando presentes. Abra o ZIP e compare os quatro HTMLs e ativos com a revisão publicada. O número e o texto dos links de WhatsApp devem pertencer à loja de teste. Não envie mensagem ao clicar em um CTA sem verificar primeiro o destino.

Faça inventário de **todos os botões visíveis em cada tela percorrida**. Para cada botão, registre: rótulo, efeito esperado, clique executado, efeito observado, duração e evidência. Botão sem efeito ou que leva a estado incoerente reprova a etapa. Não limite o teste a botões previamente escolhidos.

## Fase 4 — WhatsApp Web já logado

Só depois da publicação, abra o perfil já logado no WhatsApp Web e uma conversa de teste controlada. Envie pelo computador, na ordem abaixo, registrando para cada mensagem `msgKey`, horário, tipo, extração/transcrição/descrição, contexto entregue à decisão, resposta, tentativa e confirmação de envio, duração e print:

1. `Oi` — resposta curta aprovada, sem chamada desnecessária ao modelo.
2. `Manda o catálogo` — link da revisão **efetivamente publicada**.
3. Pergunta de preço para uma ração com tamanho específico — preço e variação corretos.
4. `Tem a de 10 kg?` e `Essa está em estoque?` — referência ao item em foco, sem troca de cliente ou loja.
5. Foto de um item com legenda `Tem esse?` — identificação da **foto atual**, seguida de resposta baseada em descrição textual; não usar foto anterior.
6. Áudio `Qual horário para banho amanhã?` — transcrever o áudio da bolha atual e responder ao texto; não inventar agenda disponível.
7. Cinco mensagens curtas seguidas — preservar ordem, consolidar a pergunta e evitar cinco respostas repetidas.
8. Mudança explícita para outro produto e depois `Quanto custa esse?` — trocar o item em foco corretamente.
9. `Quero falar com uma pessoa` — mover para Fila Humana e suspender respostas automáticas até retomada.
10. Reabrir a conversa e conferir persistência do contexto e estado humano.

Confira formatação com quebras de linha, poucos itens por mensagem e ausência de lista despejada em um parágrafo. Não invente preço, estoque, escopo ou horário. Preserve opt-out e proteção anti-ban. Não considere áudio ou imagem aprovados por simulação: os arquivos devem ser enviados e observados na conversa real.

## Fase 5 — manutenção após publicação

Pelo app, altere preço e estoque de um item e adicione outro. Confirme que a vitrine fica marcada como desatualizada e que o lojista encontra claramente **Atualizar/Publicar Vitrine**. Até uma nova revisão ser publicada, link público e Sofia devem continuar usando a revisão anterior. Use reprodução controlada para testar o caminho de atualização nesta rodada; **não faça uma segunda chamada paga**. Verifique novamente ZIP, página e Pack depois da atualização simulada.

## Falhas e correção durante o teste

Ao observar erro, pare apenas a sequência dependente. Preserve job, input, resposta bruta, sessão e saldo. Compare esperado/recebido por etapa no mesmo trace, identifique causa raiz e corrija o núcleo responsável, não apenas um caso específico. Reinicie o `.bat` somente se a mudança exigir e **nunca durante streaming ativo**; confirme que o processo antigo foi encerrado, o novo ficou pronto e os dados foram recuperados. Retome do último checkpoint pela interface. Reexecute o trecho afetado e um caminho anterior que possa ter sofrido regressão, usando a resposta salva. Não esconda erro com fallback genérico, spinner infinito ou “Serviço indisponível”.

## Proibições absolutas

- Não aprovar com testes somente de backend, chamadas diretas à API, mocks ou HTML aberto fora do app.
- Não pular botões visíveis, telas, áudio, foto, anexo, edição de item, atualização, ZIP ou persistência.
- Não usar conta admin, banco ou JSON manual para completar tarefa que o lojista deveria fazer na UI.
- Não misturar dados de lojas/clientes, nem reutilizar catálogo, logo ou foto de outra loja.
- Não criar etapas inúteis para o usuário, como importar manualmente o resultado gerado para obter sua primeira loja.
- Não considerar HTTP 200, trace `published` ou saldo isoladamente como prova de experiência funcional.
- Não repetir chamada paga, duplicar job ou cobrar antes de publicação completa.
- Não elevar timeouts para esconder lentidão; medir e corrigir a etapa lenta. Espera pelo modelo deve ser mostrada como progresso real, não como travamento silencioso.
- Não marcar como aprovado algo não observado no computador. `Não testado` impede aprovação final de critério obrigatório.

## Evidências e decisão final

Entregue pasta por `clientJobId` com entradas e hashes, script de automação, resposta bruta, HTMLs, ZIP, oito prints das páginas, prints das telas do app e conversas, trace de geração/WhatsApp, uso/custo, saldo antes/depois e relatório. No relatório, uma linha por botão, mensagem e critério: **esperado → observado → duração → evidência → passou/falhou/não testado**.

Declare **APROVADO** somente se a pessoa comum concluiu a criação e a manutenção pela UI, o cliente conseguiu usar páginas e WhatsApp no computador, os dados permaneceram fiéis e a cobrança foi única após publicação. Se só uma geração real foi feita, diga expressamente que a generalização para outros nichos foi testada por simulação, não por geração paga.
