import { existsSync } from 'node:fs';
import { appendFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

export async function appendSwarmCollabMessage(rootDir, entry) {
  const cgDir = path.join(rootDir, '.cg');
  const feedPath = path.join(cgDir, 'swarm-feed.jsonl');
  await mkdir(cgDir, { recursive: true });
  const record = {
    ts: entry.ts || new Date().toISOString(),
    agent: String(entry.agent || 'coordinator'),
    lens: String(entry.lens || 'synthesis_orchestrator'),
    wave: String(entry.wave || 'Onda 1'),
    status: String(entry.status || 'done'),
    did: String(entry.did || ''),
    learnedAction: entry.learnedAction || null,
    howOthersCanUse: String(entry.howOthersCanUse || ''),
  };
  await appendFile(feedPath, `${JSON.stringify(record)}\n`, 'utf8');
  return record;
}

export async function readSwarmCollabFeed(rootDir) {
  const feedPath = path.join(rootDir, '.cg', 'swarm-feed.jsonl');
  if (!existsSync(feedPath)) return [];
  const raw = await readFile(feedPath, 'utf8');
  const items = [];
  for (const line of raw.split(/\r?\n/)) {
    const t = line.trim();
    if (!t) continue;
    try {
      items.push(JSON.parse(t));
    } catch {
      // Ignore malformed line
    }
  }
  return items;
}

function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export async function renderSwarmChatViewerHtml(rootDir, outPath) {
  const feed = await readSwarmCollabFeed(rootDir);
  const culturePath = path.join(rootDir, '.cg', 'swarm-culture.json');
  const culture = existsSync(culturePath)
    ? JSON.parse(await readFile(culturePath, 'utf8'))
    : { learnedActions: [], lenses: [], mandates: [] };

  const dataJson = JSON.stringify({ feed, culture }).replace(/</g, '\\u003c');
  const html = `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<meta name="color-scheme" content="only light" />
<title>CompanyGen Swarm — Caixa de Chat & Ações Aprendidas</title>
<style>
  :root { --bg:#ffffff; --subtle:#f8fafc; --ink:#0f172a; --muted:#64748b; --line:#e2e8f0; --accent:#0b4db8; --ok:#15803d; --warn:#b45309; }
  * { box-sizing:border-box; }
  body { margin:0; font-family:Inter,system-ui,sans-serif; background:var(--subtle); color:var(--ink); }
  header { position:sticky; top:0; z-index:10; background:var(--bg); border-bottom:1px solid var(--line); padding:14px 20px; display:flex; align-items:center; justify-content:space-between; gap:12px; }
  header h1 { margin:0; font-size:16px; font-weight:700; letter-spacing:-0.02em; }
  .pill { font-size:12px; font-weight:600; padding:4px 10px; border-radius:999px; border:1px solid var(--line); background:var(--subtle); }
  .layout { max-width:1360px; margin:0 auto; padding:16px 20px; display:grid; grid-template-columns:340px minmax(0,1fr); gap:16px; }
  @media (max-width:900px) { .layout { grid-template-columns:1fr; } }
  .panel { background:var(--bg); border:1px solid var(--line); border-radius:14px; padding:14px; }
  .panel h2 { margin:0 0 10px; font-size:14px; font-weight:700; }
  .act { border:1px solid var(--line); border-radius:10px; padding:10px; margin-bottom:8px; background:var(--subtle); }
  .act code { display:block; font-size:11px; color:var(--accent); margin-top:4px; word-break:break-word; }
  .controls { display:flex; flex-wrap:wrap; gap:8px; margin-bottom:12px; }
  button.tab { min-height:36px; padding:6px 12px; border-radius:8px; border:1px solid var(--line); background:var(--bg); color:var(--ink); font-size:12px; font-weight:600; cursor:pointer; }
  button.tab.active { background:var(--accent); color:#fff; border-color:var(--accent); }
  .msg { border:1px solid var(--line); border-radius:12px; padding:12px 14px; margin-bottom:10px; background:var(--bg); }
  .msg-head { display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:8px; margin-bottom:6px; font-size:12px; }
  .badge { font-size:11px; font-weight:700; padding:2px 8px; border-radius:6px; border:1px solid var(--line); background:var(--subtle); }
  .badge.ok { color:var(--ok); border-color:#bbf7d0; background:#f0fdf4; }
  .msg p { margin:4px 0; font-size:13px; line-height:1.45; }
  .tip { margin-top:8px; padding:8px 10px; border-left:3px solid var(--accent); background:var(--subtle); font-size:12px; }
</style>
</head>
<body>
<header>
  <h1>Swarm Collab Feed — Cultura Evolutiva &amp; Lentes Cognitivas</h1>
  <div style="display:flex;gap:8px;align-items:center">
    <span class="pill" id="statActions">${culture.learnedActions?.length || 0} ações aprendidas</span>
    <span class="pill" id="statMsgs">${feed.length} mensagens</span>
  </div>
</header>
<main class="layout">
  <aside class="panel">
    <h2>Ações Aprendidas (Prontas p/ Reuso)</h2>
    <div id="actionsList"></div>
  </aside>
  <section class="panel">
    <h2>Conversa entre Agentes &amp; Lentes</h2>
    <div class="controls" id="lensFilters"></div>
    <div id="chatFeed"></div>
  </section>
</main>
<script>
const STATE = ${dataJson};
let activeLens = 'ALL';

function h(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderActions() {
  const el = document.getElementById('actionsList');
  el.innerHTML = (STATE.culture.learnedActions || []).map((a) =>
    '<div class="act"><strong>' + h(a.id) + '</strong> · ' + h(a.wave) +
    '<code>' + h(a.callable) + '</code>' +
    '<div style="font-size:11px;color:#64748b;margin-top:4px">' + h(a.file) + ' · usado por: ' + h((a.usedBy || []).join(', ')) + '</div></div>'
  ).join('');
}

function renderFilters() {
  const lenses = ['ALL', ...Array.from(new Set((STATE.feed || []).map((m) => m.lens).filter(Boolean)))];
  const el = document.getElementById('lensFilters');
  el.innerHTML = lenses.map((l) =>
    '<button type="button" class="tab ' + (activeLens === l ? 'active' : '') + '" data-lens="' + h(l) + '">' + (l === 'ALL' ? 'Todas as Lentes' : h(l)) + '</button>'
  ).join('');
  el.querySelectorAll('button').forEach((btn) => {
    btn.addEventListener('click', () => { activeLens = btn.dataset.lens; renderFilters(); renderFeed(); });
  });
}

function renderFeed() {
  const rows = (STATE.feed || []).filter((m) => activeLens === 'ALL' || m.lens === activeLens);
  const el = document.getElementById('chatFeed');
  el.innerHTML = rows.map((m) =>
    '<article class="msg">' +
      '<div class="msg-head">' +
        '<div><strong>' + h(m.agent) + '</strong> <span class="badge">' + h(m.lens) + '</span> <span class="badge">' + h(m.wave) + '</span></div>' +
        '<span class="badge ok">' + h(m.status) + '</span>' +
      '</div>' +
      '<p>' + h(m.did) + '</p>' +
      (m.learnedAction ? '<div class="act" style="margin-top:8px"><strong>Nova Ação: ' + h(m.learnedAction.id) + '</strong><code>' + h(m.learnedAction.callable) + '</code></div>' : '') +
      (m.howOthersCanUse ? '<div class="tip"><strong>Como usar:</strong> ' + h(m.howOthersCanUse) + '</div>' : '') +
    '</article>'
  ).join('');
}

renderActions();
renderFilters();
renderFeed();
</script>
</body>
</html>`;

  const resolvedOut = outPath || path.join(rootDir, 'scratch', 'swarm-chat-viewer.html');
  await mkdir(path.dirname(resolvedOut), { recursive: true });
  await writeFile(resolvedOut, html, 'utf8');
  return resolvedOut;
}
