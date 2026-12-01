export function renderAcompanhamentoHtml() {
  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>CompanyGen — Acompanhamento Visual ao Vivo</title>
<style>
:root{
  --bg:#F4F6F9;--surface:#FFFFFF;--ink:#0F172A;--muted:#475569;--line:#E2E8F0;
  --brand:#0F172A;--blue:#2563EB;--green:#15803D;--green-bg:#DCFCE7;
  --red:#B91C1C;--red-bg:#FEE2E2;--amber:#B45309;--amber-bg:#FEF3C7;
}
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:Inter,system-ui,-apple-system,sans-serif;background:var(--bg);color:var(--ink);line-height:1.55}
.wrap{width:min(1280px,calc(100% - 32px));margin:0 auto}
header{position:sticky;top:0;z-index:20;background:rgba(255,255,255,.94);backdrop-filter:blur(10px);border-bottom:1px solid var(--line)}
.nav{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:14px 0;flex-wrap:wrap}
.brand{display:flex;align-items:center;gap:10px;font-weight:800;font-size:17px}
.mark{width:34px;height:34px;border-radius:10px;background:var(--brand);color:#fff;display:grid;place-items:center}
.nav-right{display:flex;gap:8px;flex-wrap:wrap}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:7px;min-height:38px;padding:8px 15px;border-radius:10px;border:1px solid transparent;background:var(--brand);color:#fff;font-size:13px;font-weight:600;cursor:pointer;text-decoration:none}
.btn:hover{filter:brightness(.92)}
.btn.sec{background:#fff;color:var(--ink);border-color:var(--line)}
.btn.sec:hover{background:#F8FAFC}
.btn.approve{background:var(--green)}
.btn.deny{background:var(--red)}

main{padding:26px 0 60px}
.grid-cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(360px,1fr));gap:18px;align-items:start}
.mother-card{background:var(--surface);border:1px solid var(--line);border-radius:16px;padding:18px;display:flex;flex-direction:column;gap:14px;box-shadow:0 4px 16px rgba(15,23,42,.04);transition:border-color .2s}
.mother-card.expanded{grid-column:1 / -1;border:2px solid var(--blue)}
.mother-head{display:flex;align-items:flex-start;justify-content:space-between;gap:10px}
.mother-head h2{font-size:17px;font-weight:800;letter-spacing:-.02em}
.mother-meta{font-size:12px;color:var(--muted)}
.pill{display:inline-flex;align-items:center;padding:3px 10px;border-radius:999px;font-size:11px;font-weight:700;white-space:nowrap}
.pill.pendente{background:var(--amber-bg);color:var(--amber)}
.pill.aprovado{background:var(--green-bg);color:var(--green)}
.pill.negado{background:var(--red-bg);color:var(--red)}

.mother-actions{display:flex;gap:8px;flex-wrap:wrap}
.sub-grid{display:grid;grid-template-columns:1fr 1.25fr 280px;gap:14px;padding-top:14px;border-top:1px solid var(--line)}
.sub-card{background:#F8FAFC;border:1px solid var(--line);border-radius:14px;padding:14px;display:flex;flex-direction:column;gap:10px}
.sub-card h3{font-size:14px;font-weight:800;display:flex;align-items:center;justify-content:space-between}
.qa-item{background:#fff;border:1px solid var(--line);border-radius:10px;padding:10px;font-size:12px}
.qa-item strong{display:block;color:var(--ink);margin-bottom:3px}
.qa-item span{color:var(--blue);font-weight:600}
.iframe-wrap{border:1px solid var(--line);border-radius:10px;overflow:hidden;background:#fff;height:480px}
.iframe-wrap iframe{width:100%;height:100%;border:0}
.verbete-trigger-card{background:linear-gradient(180deg,#0F172A 0%,#1E293B 100%);color:#fff;border-radius:14px;padding:18px;display:flex;flex-direction:column;justify-content:space-between;gap:14px}
.verbete-trigger-card h3{font-size:16px;font-weight:800}
.verbete-trigger-card p{font-size:13px;color:rgba(255,255,255,.78)}

/* Modal Verbete Ilustrado (Enciclopedia) */
.modal-bg{position:fixed;inset:0;background:rgba(15,23,42,.58);z-index:50;display:none;align-items:center;justify-content:center;padding:20px}
.modal-bg.open{display:flex}
.modal{background:#FFFFFF;width:min(980px,100%);max-height:90vh;border-radius:20px;display:flex;flex-direction:column;overflow:hidden;box-shadow:0 24px 60px rgba(0,0,0,.3)}
.modal-head{padding:18px 24px;border-bottom:1px solid var(--line);display:flex;align-items:flex-start;justify-content:space-between;gap:12px;background:#FAF8F3}
.modal-head h2{font-family:Georgia,serif;font-size:24px;font-weight:700}
.modal-head p{font-size:13px;color:var(--muted);margin-top:4px}
.modal-body{padding:24px;overflow:auto;display:grid;gap:24px}
.ency-block{display:grid;grid-template-columns:1.1fr .9fr;gap:22px;align-items:center;padding-bottom:22px;border-bottom:1px solid var(--line)}
.ency-block:last-child{border-bottom:0;padding-bottom:0}
.ency-text h3{font-family:Georgia,serif;font-size:18px;margin-bottom:8px;color:var(--brand)}
.ency-text p{font-size:14.5px;line-height:1.7;color:#334155}
.ency-fig{background:#F8FAFC;border:1px solid var(--line);border-radius:12px;padding:8px;text-align:center}
.ency-fig img{width:100%;max-height:300px;object-fit:contain;border-radius:8px;display:block}
.ency-fig figcaption{font-size:11px;color:var(--muted);margin-top:6px}
.modal-foot{padding:16px 24px;border-top:1px solid var(--line);background:#F8FAFC;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}
.note-input{flex:1;min-width:220px;height:38px;padding:0 12px;border-radius:10px;border:1px solid var(--line);font-size:13px}

@media(max-width:980px){.sub-grid,.ency-block{grid-template-columns:1fr}}
</style>
</head>
<body>
<header>
  <div class="wrap nav">
    <div class="brand">
      <span class="mark">A</span>
      <div>
        <div>Acompanhamento Visual ao Vivo</div>
        <div style="font-size:12px;font-weight:500;color:var(--muted)">Cards uniformes · Onboarding Mock + HTML testável + Verbete Enciclopédia</div>
      </div>
    </div>
    <div class="nav-right">
      <button type="button" class="btn sec" id="btnReload">Atualizar</button>
      <a class="btn sec" href="/prompt-studio">Abrir Prompt Studio</a>
    </div>
  </div>
</header>

<main class="wrap">
  <div class="grid-cards" id="cardsGrid"></div>
</main>

<div class="modal-bg" id="modalBg">
  <div class="modal" role="dialog" aria-modal="true">
    <div class="modal-head">
      <div>
        <h2 id="mTitle">Verbete</h2>
        <p id="mSub"></p>
      </div>
      <button type="button" class="btn sec" id="btnCloseModal">Fechar ×</button>
    </div>
    <div class="modal-body" id="mBody"></div>
    <div class="modal-foot">
      <input type="text" class="note-input" id="mNote" placeholder="Observação opcional (ex: o que ajustar se negar)...">
      <div style="display:flex;gap:8px">
        <button type="button" class="btn deny" id="btnDeny">Negar</button>
        <button type="button" class="btn approve" id="btnApprove">Aprovar</button>
      </div>
    </div>
  </div>
</div>

<script>
const $ = (s) => document.querySelector(s);
let versions = [];
let expandedId = 'v10';
let modalVersionId = null;

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
}

function renderGrid() {
  $('#cardsGrid').innerHTML = versions.map((v) => {
    const isOpen = expandedId === v.id;
    const statusLabel = v.status === 'aprovado' ? 'Aprovado' : v.status === 'negado' ? 'Negado' : 'Aguardando';
    const subHtml = !isOpen ? '' :
      '<div class="sub-grid">' +
        '<div class="sub-card">' +
          '<h3><span>1. Onboarding Mock Respondido</span>' +
          (v.onboardingMock?.htmlUrl
            ? '<a class="btn sec" style="min-height:30px;padding:4px 10px;font-size:12px" href="' + esc(v.onboardingMock.htmlUrl) + '" target="_blank">Abrir tela ↗</a>'
            : '<span class="pill pendente">' + esc(v.onboardingMock?.tipoNegocio || 'Serviço') + '</span>') +
          '</h3>' +
          (v.onboardingMock?.printUrl
            ? '<a href="' + esc(v.onboardingMock.htmlUrl || v.onboardingMock.printUrl) + '" target="_blank" style="display:block;margin-bottom:10px;border:1px solid var(--line);border-radius:10px;overflow:hidden"><img src="' + esc(v.onboardingMock.printUrl) + '" alt="Print do Onboarding" style="width:100%;display:block"></a>'
            : '') +
          '<div class="qa-item"><strong>Empresa / Nicho</strong><span>' + esc(v.onboardingMock?.empresa) + ' · ' + esc(v.nicho) + '</span></div>' +
          (v.onboardingMock?.perguntas || []).map((p) =>
            '<div class="qa-item"><strong>' + esc(p.q) + '</strong><span>→ ' + esc(p.r) + '</span></div>'
          ).join('') +
        '</div>' +
        '<div class="sub-card">' +
          '<h3><span>2. HTML para Testar</span><a class="btn sec" style="min-height:30px;padding:4px 10px;font-size:12px" href="' + esc(v.htmlUrl) + '" target="_blank">Abrir em nova aba ↗</a></h3>' +
          '<div class="iframe-wrap"><iframe src="' + esc(v.htmlUrl) + '"></iframe></div>' +
        '</div>' +
        '<div class="verbete-trigger-card">' +
          '<div><span class="pill pendente" style="margin-bottom:10px">Enciclopédia</span>' +
          '<h3>O que eu entendi desta versão</h3>' +
          '<p style="margin-top:8px">Abra o verbete ilustrado com parágrafos explicativos e prints lado a lado para Aprovar ou Negar.</p>' +
          (v.nota ? '<p style="margin-top:10px;font-size:12px;color:#FDE68A">Nota: ' + esc(v.nota) + '</p>' : '') +
          '</div>' +
          '<button type="button" class="btn approve" style="width:100%" data-verbete="' + esc(v.id) + '">Abrir Verbete Ilustrado</button>' +
        '</div>' +
      '</div>';

    return '<article class="mother-card ' + (isOpen ? 'expanded' : '') + '">' +
      '<div class="mother-head">' +
        '<div><h2>' + esc(v.titulo) + '</h2><div class="mother-meta">' + esc(v.nicho) + ' · ' + esc(v.data) + '</div></div>' +
        '<span class="pill ' + esc(v.status) + '">' + statusLabel + '</span>' +
      '</div>' +
      '<p style="font-size:13px;color:var(--muted)">' + esc(v.resumo) + '</p>' +
      '<div class="mother-actions">' +
        '<button type="button" class="btn" data-toggle="' + esc(v.id) + '">' + (isOpen ? 'Recolher Card' : 'Abrir 2 Cards + Verbete') + '</button>' +
        '<button type="button" class="btn sec" data-verbete="' + esc(v.id) + '">Verbete Ilustrado (Aprovar/Negar)</button>' +
      '</div>' +
      subHtml +
    '</article>';
  }).join('');
}

function openVerbete(id) {
  const v = versions.find((x) => x.id === id);
  if (!v) return;
  modalVersionId = id;
  $('#mTitle').textContent = v.verbete?.titulo || v.titulo;
  $('#mSub').textContent = v.verbete?.subtitulo || '';
  $('#mNote').value = v.nota || '';
  $('#mBody').innerHTML = (v.verbete?.blocos || []).map((b) =>
    '<div class="ency-block">' +
      '<div class="ency-text"><h3>' + esc(b.titulo) + '</h3><p>' + esc(b.paragrafo) + '</p></div>' +
      '<figure class="ency-fig"><img src="' + esc(b.imagem) + '" alt="' + esc(b.titulo) + '"><figcaption>' + esc(b.legenda || '') + '</figcaption></figure>' +
    '</div>'
  ).join('');
  $('#modalBg').classList.add('open');
}

async function sendDecision(status) {
  if (!modalVersionId) return;
  const nota = $('#mNote').value.trim();
  const r = await fetch('/api/acompanhamento/decisao', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id: modalVersionId, status, nota }),
  });
  const d = await r.json();
  if (d.ok) {
    versions = d.versions;
    $('#modalBg').classList.remove('open');
    renderGrid();
  }
}

async function loadVersions() {
  const r = await fetch('/api/acompanhamento/list');
  const d = await r.json();
  if (d.ok) {
    versions = d.versions || [];
    if (versions.length && !versions.some((v) => v.id === expandedId)) expandedId = versions[0].id;
    renderGrid();
  }
}

document.addEventListener('click', (e) => {
  const tg = e.target.closest('[data-toggle]');
  if (tg) {
    const id = tg.dataset.toggle;
    expandedId = expandedId === id ? '' : id;
    renderGrid();
    return;
  }
  const vb = e.target.closest('[data-verbete]');
  if (vb) {
    openVerbete(vb.dataset.verbete);
  }
});

$('#btnCloseModal').onclick = () => $('#modalBg').classList.remove('open');
$('#modalBg').onclick = (e) => { if (e.target.id === 'modalBg') $('#modalBg').classList.remove('open'); };
$('#btnApprove').onclick = () => void sendDecision('aprovado');
$('#btnDeny').onclick = () => void sendDecision('negado');
$('#btnReload').onclick = () => void loadVersions();

void loadVersions();
</script>
</body>
</html>`;
}
