export function renderPromptStudioHtml() {
  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>CompanyGen — Prompt & Conexões Studio</title>
<style>
:root{
  --bg:#FAF8F3;--surface:#FFFFFF;--soft:#F1EDE4;--line:#E5E0D5;
  --ink:#111827;--muted:#5B6472;--brand:#111827;--accent:#D4A017;
  --green:#15803D;--green-bg:#DCFCE7;--amber:#B45309;--amber-bg:#FEF3C7;
  --red:#B91C1C;--red-bg:#FEE2E2;
}
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:Inter,system-ui,-apple-system,sans-serif;background:var(--bg);color:var(--ink);line-height:1.5}
.wrap{width:min(1200px,calc(100% - 32px));margin:0 auto}
header{position:sticky;top:0;z-index:20;background:rgba(250,248,243,.92);backdrop-filter:blur(10px);border-bottom:1px solid var(--line)}
.nav{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:14px 0;flex-wrap:wrap}
.brand{display:flex;align-items:center;gap:10px;font-weight:800;font-size:18px;letter-spacing:-.02em}
.mark{width:34px;height:34px;border-radius:10px;background:var(--brand);color:#fff;display:grid;place-items:center;font-weight:800}
.nav-actions{display:flex;gap:10px;align-items:center;flex-wrap:wrap}
.btn{display:inline-flex;align-items:center;gap:8px;min-height:38px;padding:8px 16px;border-radius:10px;border:1px solid transparent;background:var(--brand);color:#fff;font-weight:600;font-size:13px;cursor:pointer;text-decoration:none;transition:transform .15s,filter .15s}
.btn:hover{filter:brightness(.92);transform:translateY(-1px)}
.btn:disabled{opacity:.55;cursor:not-allowed;transform:none}
.btn.sec{background:#fff;color:var(--ink);border-color:var(--line)}
.btn.sec:hover{background:var(--soft)}
.btn.ok{background:var(--green)}
main{padding:26px 0 64px;display:grid;gap:24px}

.panel{background:var(--surface);border:1px solid var(--line);border-radius:16px;padding:20px}
.panel-head{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:16px;flex-wrap:wrap}
.panel-head h2{font-size:18px;font-weight:750;letter-spacing:-.02em}
.panel-head p{font-size:13px;color:var(--muted)}

/* Connections grid */
.conn-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px}
.conn-card{background:var(--bg);border:1px solid var(--line);border-radius:12px;padding:14px;display:flex;flex-direction:column;gap:8px}
.conn-top{display:flex;align-items:center;justify-content:space-between;gap:8px}
.conn-title{font-size:13px;font-weight:700}
.pill{display:inline-flex;align-items:center;gap:5px;padding:3px 9px;border-radius:999px;font-size:11px;font-weight:700}
.pill.ok{background:var(--green-bg);color:var(--green)}
.pill.warn{background:var(--amber-bg);color:var(--amber)}
.pill.err{background:var(--red-bg);color:var(--red)}
.conn-meta{font-size:12px;color:var(--muted);word-break:break-word}
.mono{font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:12px}

/* Flow map */
.flow{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:10px}
.flow-step{background:var(--bg);border:1px solid var(--line);border-radius:12px;padding:12px;text-align:left;cursor:pointer;transition:border-color .15s,transform .15s,background .15s}
.flow-step:hover{border-color:var(--brand);transform:translateY(-2px);background:#fff}
.flow-step.active{border:2px solid var(--brand);background:#fff}
.flow-num{font-size:11px;font-weight:800;color:var(--accent);text-transform:uppercase;letter-spacing:.04em}
.flow-name{font-size:13px;font-weight:700;margin:4px 0}
.flow-io{font-size:11px;color:var(--muted)}

/* Drawers (Gavetas) */
.drawers{display:grid;gap:12px}
.drawer-item{background:var(--surface);border:1px solid var(--line);border-radius:14px;overflow:hidden}
.drawer-trigger{width:100%;background:transparent;border:0;padding:16px 20px;display:flex;align-items:center;justify-content:space-between;gap:14px;cursor:pointer;text-align:left}
.drawer-trigger:hover{background:rgba(241,237,228,.45)}
.drawer-left{display:flex;align-items:center;gap:12px;flex-wrap:wrap}
.badge-est{background:var(--brand);color:#fff;font-size:11px;font-weight:750;padding:4px 10px;border-radius:8px}
.drawer-title{font-size:15px;font-weight:750}
.drawer-sub{font-size:12px;color:var(--muted)}
.drawer-right{display:flex;align-items:center;gap:10px;flex-shrink:0}
.chev{font-size:18px;font-weight:700;color:var(--muted);transition:transform .2s}
.drawer-item.open .chev{transform:rotate(180deg)}
.drawer-body{display:none;padding:0 20px 20px;border-top:1px solid var(--line);background:#FCFAF6}
.drawer-item.open .drawer-body{display:block}

.meta-bar{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;padding:14px 0}
.meta-box{background:#fff;border:1px solid var(--line);border-radius:10px;padding:10px 12px}
.meta-box small{display:block;font-size:11px;color:var(--muted);font-weight:600}
.meta-box strong{font-size:12px;word-break:break-word}

textarea.prompt-editor{
  width:100%;min-height:280px;padding:14px;border-radius:12px;
  border:1px solid var(--line);background:#fff;color:var(--ink);
  font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:13px;line-height:1.55;
  resize:vertical;outline:none
}
textarea.prompt-editor:focus{border-color:var(--brand);box-shadow:0 0 0 3px rgba(17,24,39,.08)}
.editor-foot{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-top:12px;flex-wrap:wrap}
.char-info{font-size:12px;color:var(--muted)}
.model-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
.model-card{display:grid;gap:12px;border:1px solid var(--line);border-radius:12px;padding:16px;background:#fff}
.model-card h3{font-size:15px;line-height:1.25}
.model-card p{font-size:12px;color:var(--muted)}
.model-card .model-route{font-size:11px;word-break:break-word}
.model-fields{display:grid;grid-template-columns:135px minmax(0,1fr) auto;gap:8px;align-items:center}
.model-fields select,.model-fields input{width:100%;min-height:38px;border:1px solid var(--line);border-radius:9px;padding:7px 9px;background:#fff;color:var(--ink)}
.model-fields input{font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:12px}
.model-status{font-size:11px;color:var(--muted)}
.model-status.warn{color:var(--red)}
.provider-form{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin-top:18px;padding-top:18px;border-top:1px solid var(--line)}
.provider-form label{display:grid;gap:5px;font-size:12px;font-weight:700}
.provider-form input{width:100%;min-height:40px;padding:8px 10px;border:1px solid var(--line);border-radius:9px;font:inherit}
.provider-form .wide{grid-column:1/-1}
.toast{position:fixed;bottom:20px;right:20px;background:var(--brand);color:#fff;padding:11px 18px;border-radius:12px;font-size:13px;font-weight:600;box-shadow:0 12px 30px rgba(0,0,0,.18);opacity:0;pointer-events:none;transform:translateY(10px);transition:opacity .2s,transform .2s;z-index:50}
.toast.show{opacity:1;transform:none}

@media(max-width:960px){.conn-grid,.model-grid{grid-template-columns:1fr}.flow{grid-template-columns:1fr}.meta-bar{grid-template-columns:1fr}}
@media(max-width:560px){.conn-grid,.provider-form{grid-template-columns:1fr}.model-fields{grid-template-columns:1fr}.model-fields .btn{justify-content:center}}
</style>
</head>
<body>
<header>
  <div class="wrap nav">
    <div class="brand">
      <span class="mark">C</span>
      <div>
        <div>CompanyGen Prompt Studio</div>
        <div style="font-size:12px;font-weight:500;color:var(--muted)">Edição imediata em runtime + Mapa de Conexões</div>
      </div>
    </div>
    <div class="nav-actions">
      <button type="button" class="btn sec" id="btnTestGlm">Testar modelo das 5 perguntas</button>
      <a class="btn sec" href="/?theme=light">Abrir App Principal</a>
    </div>
  </div>
</header>

<main class="wrap">
  <section class="panel" id="modelos">
    <div class="panel-head">
      <div>
        <h2>Modelo usado em cada etapa</h2>
        <p>Escolha o provedor e o ID do modelo. Aplicar muda apenas a etapa escolhida, imediatamente. As páginas do teste offline continuam reprovadas no visual.</p>
      </div>
    </div>
    <div class="model-grid" id="modelGrid"></div>

  </section>
  <section class="panel">
    <div class="panel-head">
      <div>
        <h2>Conexões do Sistema</h2>
        <p>Status em tempo real dos motores, endpoints e validadores ligados ao pipeline.</p>
      </div>
      <span id="glmPingStatus" class="pill warn">Aguardando teste</span>
    </div>
    <div class="conn-grid" id="connGrid"></div>
  </section>

  <section class="panel">
    <div class="panel-head">
      <div>
        <h2>Fluxo Conectado das 5 Estações</h2>
        <p>Clique em qualquer estação para abrir a gaveta do prompt correspondente.</p>
      </div>
    </div>
    <div class="flow" id="flowMap"></div>
  </section>

  <section>
    <div class="panel-head" style="margin-bottom:12px">
      <div>
        <h2>Gavetas de Prompts (Alteração Imediata)</h2>
        <p>Ao clicar em <strong>Salvar e Aplicar Agora</strong>, o servidor passa a usar o novo prompt imediatamente sem reiniciar.</p>
      </div>
    </div>
    <div class="drawers" id="drawersContainer"></div>
  </section>
</main>

<div class="toast" id="toast"></div>

<script>
const $ = (s) => document.querySelector(s);
let studioData = { prompts: [], connections: {}, stageModels: {} };
const promptStage = { desktop_onboarding_perguntas: 'onboarding', estacao0_catalogo: 'catalog', estacao1_entendimento_storebrief: 'understanding', estacao2_editorial_html_v18: 'storefront', estacao3_whatsapp: 'whatsapp_pack', estacao4_paginas: 'pages' };
const primaryStages = [
  { id:'catalog', title:'Extrair catálogo', prompt:'estacao0_catalogo', route:'POST /api/pipeline/extract-catalog', detail:'Normaliza os itens enviados.' },
  { id:'onboarding', title:'Cinco perguntas personalizadas', prompt:'desktop_onboarding_perguntas', route:'POST /api/store-molde/analyze-brief', detail:'Recebe a primeira tela e o catálogo confirmado.' },
  { id:'autofill', title:'Responder com IA', prompt:'', route:'POST /api/pipeline/onboarding-autofill', detail:'Lê texto ou anexo para preencher uma resposta.' },
  { id:'understanding', title:'Entendimento das cinco respostas', prompt:'estacao1_entendimento_storebrief', route:'POST /api/pipeline/understand-business', detail:'Cria o StoreBrief que entra no gerador de página.' },
  { id:'storefront', title:'Vitrine HTML editorial', prompt:'estacao2_editorial_html_v18', route:'POST /api/pipeline/build-package', detail:'Gera o HTML completo. Esta etapa decide o visual da loja.' },
  { id:'extra_page', title:'Telas extras editoriais', prompt:'estacao2_editorial_html_v18', route:'POST /api/pipeline/build-package', detail:'Uma geração completa para cada página selecionada.' },
  { id:'whatsapp_pack', title:'Pack WhatsApp personalizado', prompt:'estacao3_whatsapp', route:'POST /api/pipeline/build-package', detail:'Recebe o StoreBrief e a página gerada.' },
  { id:'pages', title:'Recomendar telas', prompt:'estacao4_paginas', route:'POST /api/pipeline/recommend-pages', detail:'Escolhe páginas adequadas ao negócio.' },
  { id:'global_ai', title:'IA Global', prompt:'', route:'POST /api/ai/global', detail:'Comandos sobre loja, catálogo e atendimento.' },
  { id:'sofia_reply', title:'Sofia: resposta ao cliente', prompt:'', route:'POST /api/whatsapp/ai/simulate-or-reply', detail:'Resposta em conversa com contexto da loja.' },
  { id:'sofia_vision', title:'Sofia: foto recebida', prompt:'', route:'WhatsApp', detail:'Identifica a imagem recebida com DeepSeek Flash.', capability:'vision' },
];
let openDrawerId = 'desktop_onboarding_perguntas';

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
}

function showToast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => el.classList.remove('show'), 3200);
}

function providerInfo(id) { return (studioData.providers || []).find((provider) => provider.id === id); }
function providerOptions(selected, capability = 'text') {
  return (studioData.providers || []).filter((provider) => provider.capabilities?.includes(capability)).map((provider) =>
    '<option value="' + esc(provider.id) + '" ' + (provider.id === selected ? 'selected' : '') + '>' + esc(provider.name) + '</option>'
  ).join('');
}
function studioToken() {
  for (const storage of [sessionStorage, localStorage]) {
    try {
      const guest = JSON.parse(storage.getItem('cg_local_showcase_session_v1') || 'null');
      if (guest?.token) return guest.token;
      for (let i = 0; i < storage.length; i++) {
        const key = storage.key(i);
        if (!key?.endsWith('-auth-token')) continue;
        const session = JSON.parse(storage.getItem(key) || 'null');
        const token = session?.access_token || session?.currentSession?.access_token;
        if (token) return token;
      }
    } catch {}
  }
  return '';
}
function studioFetch(url, options = {}) {
  const token = studioToken();
  return fetch(url, { ...options, headers: { ...(options.headers || {}), ...(token ? { Authorization: 'Bearer ' + token } : {}) } });
}

function renderConnections() {
  const c = studioData.connections || {};
  const cards = [
    {
      title: c.llm?.name || 'GLM-5.3',
      ok: Boolean(c.llm?.configured),
      badge: c.llm?.configured ? 'Conectado' : 'Sem chave',
      lines: [
        'Modelo: ' + (c.llm?.model || '-'),
        'Endpoint: ' + (c.llm?.endpointUrl || '-'),
        'Chave: ' + (c.llm?.keyPreview || 'não configurada'),
      ],
    },
    {
      title: c.deepseek?.name || 'DeepSeek',
      ok: Boolean(c.deepseek?.configured),
      badge: c.deepseek?.configured ? 'Conectado' : 'Sem chave',
      lines: ['Modelo: ' + (c.deepseek?.model || '-'), 'Endpoint: ' + (c.deepseek?.endpointUrl || '-'), 'Chave: ' + (c.deepseek?.keyPreview || 'não configurada')],
    },
    {
      title: c.sdk?.name || 'SDK + Zod',
      ok: true,
      badge: 'Ativo',
      lines: (c.sdk?.files || []).map((f) => f),
    },
    {
      title: c.supabase?.name || 'Supabase',
      ok: Boolean(c.supabase?.configured),
      badge: c.supabase?.configured ? 'Configurado' : 'Modo Local',
      lines: [String(c.supabase?.url || '-')],
    },
  ];
  $('#connGrid').innerHTML = cards.map((card) =>
    '<div class="conn-card">' +
      '<div class="conn-top"><span class="conn-title">' + esc(card.title) + '</span>' +
      '<span class="pill ' + (card.ok ? 'ok' : 'warn') + '">' + esc(card.badge) + '</span></div>' +
      '<div class="conn-meta mono">' + card.lines.map(esc).join('<br>') + '</div>' +
    '</div>'
  ).join('');
}

function renderModelGrid() {
  $('#modelGrid').innerHTML = primaryStages.map((stage) => {
    const cfg = studioData.stageModels?.[stage.id] || {};
    const provider = cfg.provider || 'deepseek';
    const ready = Boolean(providerInfo(provider)?.configured);
    const prompt = studioData.prompts.find((entry) => entry.id === stage.prompt);
    return '<article class="model-card" data-model-card="' + esc(stage.id) + '">' +
      '<div><h3>' + esc(stage.title) + '</h3><p>' + esc(stage.detail) + '</p></div>' +
      '<div class="model-route mono">' + esc(stage.prompt) + ' · ' + esc(stage.route) + '</div>' +
      '<div class="model-fields"><select aria-label="Provedor de ' + esc(stage.title) + '" data-quick-provider="' + esc(stage.id) + '">' + providerOptions(provider, stage.capability || 'text') + '</select>' +
      '<input aria-label="ID do modelo de ' + esc(stage.title) + '" data-quick-model="' + esc(stage.id) + '" value="' + esc(cfg.model || '') + '" placeholder="ID exato do modelo" spellcheck="false">' +
      '<button type="button" class="btn" data-quick-save="' + esc(stage.id) + '">Aplicar</button></div>' +
      '<span class="model-status ' + (ready ? '' : 'warn') + '">' + (ready ? 'IA cadastrada' : 'IA sem credencial; configure antes de executar') + (prompt?.isCustomized ? ' · prompt customizado' : ' · prompt padrão') + '</span>' +
    '</article>';
  }).join('');
}

function renderFlow() {
  $('#flowMap').innerHTML = studioData.prompts.map((p) =>
    '<button type="button" class="flow-step ' + (openDrawerId === p.id ? 'active' : '') + '" data-open="' + esc(p.id) + '">' +
      '<div class="flow-num">' + esc(p.estacao) + '</div>' +
      '<div class="flow-name">' + esc(p.titulo) + '</div>' +
      '<div class="flow-io"><strong>Entra:</strong> ' + esc(p.inputFrom) + '<br><strong>Sai:</strong> ' + esc(p.outputTo) + '</div>' +
    '</button>'
  ).join('');
}

function renderDrawers() {
  $('#drawersContainer').innerHTML = studioData.prompts.map((p) => {
    const isOpen = openDrawerId === p.id;
    const stage = promptStage[p.id] || '';
    const modelCfg = studioData.stageModels?.[stage] || {};
    const statusPill = p.isCustomized
      ? '<span class="pill warn">Customizado</span>'
      : '<span class="pill ok">Padrão</span>';
    return '<article class="drawer-item ' + (isOpen ? 'open' : '') + '" id="drawer-' + esc(p.id) + '">' +
      '<button type="button" class="drawer-trigger" data-toggle="' + esc(p.id) + '">' +
        '<div class="drawer-left">' +
          '<span class="badge-est">' + esc(p.estacao) + '</span>' +
          '<div><div class="drawer-title">' + esc(p.titulo) + '</div><div class="drawer-sub">' + esc(p.subtitulo) + '</div></div>' +
        '</div>' +
        '<div class="drawer-right">' + statusPill + '<span class="mono" style="color:var(--muted)">' + p.currentPrompt.length + ' chars</span><span class="chev">▾</span></div>' +
      '</button>' +
      '<div class="drawer-body">' +
        '<div class="meta-bar">' +
          '<div class="meta-box"><small>Rota API Conectada</small><strong class="mono">' + esc(p.apiRoute) + '</strong></div>' +
          '<div class="meta-box"><small>Arquivos (Frontend → Backend)</small><strong class="mono">' + esc(p.frontendFile || '-') + ' → ' + esc(p.backendFile || '-') + '</strong></div>' +
          '<div class="meta-box"><small>Validador &amp; Fluxo</small><strong>' + esc(p.schemaName) + '</strong><br><span style="font-size:11px;color:var(--muted)">' + esc(p.inputFrom) + ' → ' + esc(p.outputTo) + '</span></div>' +
        '</div>' +
        '<textarea class="prompt-editor" id="ta-' + esc(p.id) + '">' + esc(p.currentPrompt) + '</textarea>' +
        (stage ? '<div class="editor-foot"><span class="char-info">Modelo desta etapa (' + esc(stage) + ')</span><select id="provider-' + esc(p.id) + '">' + providerOptions(modelCfg.provider) + '</select><input id="model-' + esc(p.id) + '" value="' + esc(modelCfg.model || '') + '" placeholder="ID do modelo" class="mono"><button type="button" class="btn sec" data-save-model="' + esc(p.id) + '">Aplicar modelo</button></div>' : '') +
        '<div class="editor-foot">' +
          '<div class="char-info" id="info-' + esc(p.id) + '">' +
            (p.updatedAt ? 'Última edição: ' + new Date(p.updatedAt).toLocaleString('pt-BR') : 'Usando prompt padrão do código') +
          '</div>' +
          '<div style="display:flex;gap:8px;flex-wrap:wrap">' +
            '<button type="button" class="btn sec" data-reset="' + esc(p.id) + '">Restaurar Padrão</button>' +
            '<button type="button" class="btn ok" data-save="' + esc(p.id) + '">Salvar e Aplicar Agora</button>' +
          '</div>' +
        '</div>' +
      '</div>' +
    '</article>';
  }).join('');
}

function renderAll() {
  renderModelGrid();
  renderConnections();
  renderFlow();
  renderDrawers();
}

async function loadStudio() {
  const r = await fetch('/api/pipeline/studio');
  const d = await r.json();
  if (!d.ok) throw new Error(d.error || 'Erro ao carregar Prompt Studio');
  studioData = d;
  renderAll();
}

document.addEventListener('click', async (e) => {
  const quickSave = e.target.closest('[data-quick-save]');
  if (quickSave) {
    const stage = quickSave.dataset.quickSave;
    const card = quickSave.closest('[data-model-card]');
    const provider = card.querySelector('[data-quick-provider]').value;
    const model = card.querySelector('[data-quick-model]').value.trim();
    if (!providerInfo(provider)?.configured) {
      showToast('Configure esta IA antes de aplicar.');
      return;
    }
    quickSave.disabled = true;
    try {
      const r = await studioFetch('/api/pipeline/models/' + encodeURIComponent(stage), { method:'PUT', headers:{ 'Content-Type':'application/json' }, body:JSON.stringify({ provider, model }) });
      const d = await r.json();
      if (!r.ok || !d.ok) throw new Error(d.error || 'Falha ao salvar modelo');
      studioData = d; renderAll(); showToast('Modelo aplicado em ' + stage + '.');
    } catch (err) { showToast('Erro: ' + err.message); }
    return;
  }
  const modelBtn = e.target.closest('[data-save-model]');
  if (modelBtn) {
    const id = modelBtn.dataset.saveModel;
    const stage = promptStage[id];
    try {
      const r = await studioFetch('/api/pipeline/models/' + encodeURIComponent(stage), { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ provider: document.getElementById('provider-' + id).value, model: document.getElementById('model-' + id).value }) });
      const d = await r.json();
      if (!d.ok) throw new Error(d.error || 'Falha ao salvar modelo');
      studioData = d; renderAll(); showToast('Modelo aplicado à etapa.');
    } catch (err) { showToast('Erro: ' + err.message); }
    return;
  }
  const openBtn = e.target.closest('[data-open]');
  if (openBtn) {
    openDrawerId = openBtn.dataset.open;
    renderFlow();
    renderDrawers();
    document.getElementById('drawer-' + openDrawerId)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    return;
  }

  const toggleBtn = e.target.closest('[data-toggle]');
  if (toggleBtn) {
    const id = toggleBtn.dataset.toggle;
    openDrawerId = openDrawerId === id ? '' : id;
    renderFlow();
    renderDrawers();
    return;
  }

  const saveBtn = e.target.closest('[data-save]');
  if (saveBtn) {
    const id = saveBtn.dataset.save;
    const ta = document.getElementById('ta-' + id);
    if (!ta) return;
    saveBtn.disabled = true;
    try {
      const r = await fetch('/api/pipeline/prompts/' + encodeURIComponent(id), {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: ta.value }),
      });
      const d = await r.json();
      if (!d.ok) throw new Error(d.error || 'Falha ao salvar');
      studioData = d;
      renderAll();
      showToast('Prompt salvo e aplicado imediatamente!');
    } catch (err) {
      showToast('Erro: ' + err.message);
    } finally {
      saveBtn.disabled = false;
    }
    return;
  }

  const resetBtn = e.target.closest('[data-reset]');
  if (resetBtn) {
    const id = resetBtn.dataset.reset;
    resetBtn.disabled = true;
    try {
      const r = await fetch('/api/pipeline/prompts/' + encodeURIComponent(id) + '/reset', { method: 'POST' });
      const d = await r.json();
      if (!d.ok) throw new Error(d.error || 'Falha ao restaurar');
      studioData = d;
      renderAll();
      showToast('Prompt restaurado para o padrão!');
    } catch (err) {
      showToast('Erro: ' + err.message);
    } finally {
      resetBtn.disabled = false;
    }
  }
});

document.addEventListener('change', (e) => {
  const select = e.target.closest('[data-quick-provider]');
  if (!select) return;
  const card = select.closest('[data-model-card]');
  const input = card.querySelector('[data-quick-model]');
  input.value = providerInfo(select.value)?.defaultModel || '';
  const ready = Boolean(providerInfo(select.value)?.configured);
  const status = card.querySelector('.model-status');
  status.classList.toggle('warn', !ready);
  status.textContent = ready ? 'IA cadastrada' : 'IA sem credencial; configure antes de executar';
});



$('#btnTestGlm').addEventListener('click', async () => {
  const btn = $('#btnTestGlm');
  const pill = $('#glmPingStatus');
  btn.disabled = true;
  pill.className = 'pill warn';
  pill.textContent = 'Testando modelo do onboarding...';
  try {
    const r = await fetch('/api/pipeline/test-glm', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    const d = await r.json();
    if (!d.ok) throw new Error(d.error || 'Falha');
    pill.className = 'pill ok';
    pill.textContent = d.model + ' online (' + d.elapsedMs + ' ms)';
    showToast(d.model + ' respondeu em ' + d.elapsedMs + ' ms!');
  } catch (err) {
    pill.className = 'pill err';
    pill.textContent = 'Erro: ' + err.message;
    showToast('Falha no teste do modelo: ' + err.message);
  } finally {
    btn.disabled = false;
  }
});

loadStudio().catch((err) => showToast('Erro ao carregar: ' + err.message));
</script>
</body>
</html>`;
}
