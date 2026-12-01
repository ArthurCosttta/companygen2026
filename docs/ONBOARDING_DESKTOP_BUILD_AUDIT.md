# Auditoria do onboarding no desktop instalado — 2026-12-01

## Origem real da interface

- Executável observado: `C:\Users\arthur\AppData\Local\Programs\CompanyGen\CompanyGen.exe`, versão 1.1.0.
- URL da janela instalada: `https://companygen-app-468840292234.southamerica-east1.run.app/?route=access`.
- Antes: revisão Cloud Run `companygen-app-00015-j7m`, bundle principal `/assets/index-CdeWk94Y.js`, componente `/assets/OnboardingIgnitionView-CRTI3N7r.js`. Clique real em “Confirmar 6 e continuar” abriu a etapa antiga “Itens & Canal”. Evidência: `test-results/onboarding/desktop-legado-etapa2.png`.
- O `.bat` do repositório aponta para `http://127.0.0.1:1245/?theme=light`; ele não altera o executável instalado nem a revisão hospedada. Enquanto o instalado estiver aberto, o bloqueio de instância única pode impedir a janela Electron local de abrir.
- Depois: revisão Cloud Run `companygen-app-00019-juk` com 100% do tráfego, bundle principal `/assets/index--JBwR6kb.js`, componente `/assets/OnboardingIgnitionView-s6FfGDKZ.js`.

## Caminho novo

Todas as entradas de onboarding em `src/app/App.tsx` renderizam `OnboardingIgnitionView`. A primeira tela reúne identificação da loja, importação/edição/confirmação do catálogo e ordem de até cinco itens de capa. Confirmar o catálogo chama `/api/store-molde/analyze-brief` e abre as cinco perguntas, uma por vez; em seguida vem a seleção de telas extras. Um rascunho antigo com passo 2 ou 3 reabre a primeira tela. Perguntas e respostas já recebidas são reutilizadas quando o contexto confirmado não mudou.

## Verificação e limite

- `node scripts/check-live-onboarding.mjs <URL>` falhou na revisão antiga e passou nas URLs de teste e produção. O workflow de pós-deploy agora executa a checagem.
- UI local, revisão de teste e URL de produção: clique com resposta simulada, ordenação, catálogo → pergunta → voltar → avançar, preservando resposta e sem nova solicitação de perguntas. `tests/onboarding-first-screen.spec.ts` passou nos três ambientes.
- Build e typecheck passaram. O smoke de endpoints de produção passou.
- Após recarregar o executável instalado, a sessão voltou à tela de acesso. A prova do clique autenticado no executável após a publicação depende de entrar novamente; o teste de UI automatizado não substitui essa observação.
- A versão antiga só persistia dados básicos no rascunho (`storeInput`, descrição, objetivo, endereço, telefone, Pix e segmento). Um catálogo importado apenas na memória da sessão antiga não pode ser reconstruído após recarga. Catálogos já salvos no perfil e os rascunhos do fluxo novo são carregados pela versão nova.
- Nenhuma chamada paga à IA foi realizada para diagnosticar ou testar esta alteração.
