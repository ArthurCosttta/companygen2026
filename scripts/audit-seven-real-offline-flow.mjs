import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outRoot = path.join(repoRoot, 'scratch', 'seven-real-offline-flow');
const report = JSON.parse(await readFile(path.join(outRoot, 'report.json'), 'utf8'));
const transcripts = JSON.parse(await readFile(path.join(repoRoot, 'docs/quality/fichas-teste-lojas/audio/transcricoes.json'), 'utf8'));
const issues = {
  '11-farmacia-200': 'O cliente pediu CeraVe; a resposta ofereceu outro creme sem confirmar a marca ou a foto.',
  '04-moda': 'Não respondeu se existe tamanho M nem explicou a troca.',
  '05-petshop': 'Tratou um banho como produto em estoque; ignorou comportamento do pet, inclusões e duração.',
  '03-b2b': 'Não informou pedido mínimo nem prazo de entrega; respondeu como varejo unitário.',
  '01-advocacia': 'Tratou consulta como item em estoque com entrega e retirada; não respondeu duração ou modalidade online.',
  '07-tecnologia': 'Não explicou o diagnóstico nem o cuidado com dados do aparelho.',
  '06-hamburgueria': 'Ignorou “sem cebola”, retirada hoje e tempo de preparo.',
};

const browser = await chromium.launch({ headless: true });
try {
  for (const item of report.accounts) {
    const audit = [];
    for (const [viewport, width, height] of [['desktop', 1440, 900], ['mobile', 390, 844]]) {
      const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
      const consoleErrors = [];
      page.on('pageerror', (error) => consoleErrors.push(error.message));
      await page.goto(pathToFileURL(path.join(outRoot, item.id, 'vitrine.html')).href, { waitUntil: 'domcontentloaded' });
      await page.screenshot({ path: path.join(outRoot, item.id, `${viewport}.png`), fullPage: false });
      const metrics = await page.evaluate(() => ({
        title: document.title,
        width: document.documentElement.clientWidth,
        scrollWidth: document.documentElement.scrollWidth,
        links: document.querySelectorAll('a[href*="wa.me"],a[href*="api.whatsapp.com"]').length,
        images: document.images.length,
        brokenImages: [...document.images].filter((image) => image.complete && image.naturalWidth === 0).length,
      }));
      audit.push({ viewport, ...metrics, overflowPx: Math.max(0, metrics.scrollWidth - metrics.width), consoleErrors });
      await page.close();
    }
    item.voiceTranscript = transcripts.find((row) => row.id === item.id)?.text || '';
    item.voiceSimilarity = transcripts.find((row) => row.id === item.id)?.similarity || 0;
    item.semanticIssue = issues[item.id];
    item.stages.whatsappSemantic = 'fail';
    item.visualAudit = audit;
    item.visualIssue = audit.every((row) => row.images === 0)
      ? 'A amostra não renderizou nenhuma foto de produto ou serviço; o layout offline repete a mesma composição entre nichos.'
      : 'Amostra visual requer inspeção humana.';
    item.stages.visualSpecimen = audit.every((row) => row.images === 0) ? 'fail' : 'not_proven';
    item.stages.onboardingUi = item.id === '11-farmacia-200' ? 'blocked' : 'not_run';
    item.onboardingUiNote = item.id === '11-farmacia-200'
      ? 'Código aceito na UI; etapas de identidade e catálogo com 200 itens passaram. Ao pedir as 5 perguntas, a rota exigiu GLM e o bloqueio de rede impediu a geração. A finalização da UI não foi alcançada.'
      : 'Este código passou pelo fluxo HTTP de conta, perfil, pacote e voz; a navegação do onboarding na UI não foi executada.';
    await writeFile(path.join(outRoot, item.id, 'result.json'), JSON.stringify(item, null, 2));
    console.log(JSON.stringify({ id: item.id, audit }));
  }
} finally {
  await browser.close();
}
await writeFile(path.join(outRoot, 'report.json'), JSON.stringify(report, null, 2));

const esc = (value) => String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const accountCards = report.accounts.map((item, index) => `
  <button class="store${index === 0 ? ' active' : ''}" data-store="${esc(item.id)}">
    <span class="store-kicker">${esc(item.id.toUpperCase())} <i class="dot"></i></span>
    <strong>${esc(item.store)}</strong><small>${esc(item.niche)}</small>
  </button>`).join('');
const panels = report.accounts.map((item, index) => {
  const pages = item.pages.map((name, i) => `<button class="page-tab${i === 0 ? ' selected' : ''}" data-src="${esc(item.id)}/${esc(name)}">${esc(name.replace('.html', '').replaceAll('-', ' '))}</button>`).join('');
  const checks = [
    ['Conta de convidado', 'pass', 'Criada pelo POST /api/access/guest-start; código retomou a mesma conta.'],
    ['Perfil e catálogo', 'pass', `PUT /api/profile, revisão ${item.profileRevision}; ${item.catalogItems} item(ns).`],
    ['Onboarding na UI', item.stages.onboardingUi === 'blocked' ? 'fail' : 'pending', item.onboardingUiNote],
    ['Pacote HTML', 'pass', `POST /api/pipeline/build-package com skipGlm=true; ${item.pages.length} páginas persistidas.`],
    ['Áudio', 'pass', 'OGG/Opus → transcrição local → Sofia → resposta WAV.'],
    ['Resposta correta', 'fail', item.semanticIssue],
    ['Visual da amostra', item.stages.visualSpecimen, item.visualIssue],
    ['Foto entendida', 'pending', 'Descrição visual local ainda não foi validada nesta conta.'],
    ['WhatsApp ao vivo', 'pending', 'Envio e recebimento em conversa real ainda não executados.'],
    ['Prompt editorial final', 'pending', 'O modo offline usa morph_sdk_preview; o prompt editorial final não foi executado.'],
  ].map(([label, status, detail]) => `<div class="check"><span class="mark ${status}">${status === 'pass' ? '✓' : status === 'fail' ? '!' : '·'}</span><div><strong>${esc(label)}</strong><small>${esc(detail)}</small></div></div>`).join('');
  const mobile = item.visualAudit.find((row) => row.viewport === 'mobile');
  return `<section class="panel${index === 0 ? ' active' : ''}" id="${esc(item.id)}">
    <div class="headline"><div><span class="eyebrow">FICHA DE TESTE • ${esc(item.code)}</span><h2>${esc(item.store)}</h2><p>${esc(item.niche)} · conta local ${esc(item.accountId)}</p></div><span class="credits">${item.balance} <small>CRÉDITOS</small></span></div>
    <div class="metrics"><div><b>${item.catalogItems}</b><span>itens no catálogo</span></div><div><b>${item.pages.length}</b><span>HTMLs gerados</span></div><div><b>${item.whatsappPackCount}</b><span>mensagens no pack</span></div><div><b>${mobile?.overflowPx ?? '—'} px</b><span>overflow mobile</span></div></div>
    <div class="grid"><div class="card"><h3>O que entrou</h3><p><b>Planilha:</b> <a href="../../${esc(item.catalogFile)}">abrir catálogo CSV ↗</a> · ${item.catalogItems} item(ns)${item.catalogItems === 1 ? ' — amostra mínima, insuficiente para validar uma vitrine completa' : ''}</p><p><b>Modelo de página:</b> ${esc(item.rendererMode)}; GLM bloqueado pela execução local.</p><p><b>Voz enviada:</b></p><audio controls preload="none" src="../../docs/quality/fichas-teste-lojas/audio/${esc(item.voiceInput)}"></audio><div class="quote">“${esc(item.voiceTranscript)}”</div><p class="subtle">Transcrição local: ${Math.round(item.voiceSimilarity * 100)}% de semelhança com o roteiro.</p></div>
    <div class="card"><h3>O que a Sofia respondeu</h3><div class="quote reply">“${esc(item.replyText)}”</div><p><b>Motor:</b> ${esc(item.modelUsed)} · <b>créditos gastos:</b> ${item.creditsCharged}</p>${item.replyAudio ? `<audio controls preload="none" src="${esc(item.id)}/sofia-reply.wav"></audio>` : ''}<div class="issue"><b>FALHA DE CONTEÚDO</b><p>${esc(item.semanticIssue)}</p></div></div></div>
    <div class="card checklist"><h3>Etapas verificadas</h3><div class="checks">${checks}</div></div>
    <div class="preview-heading"><div><span class="eyebrow">RESULTADO VISUAL</span><h3>Prévia das páginas da conta</h3></div><a href="${esc(item.id)}/desktop.png">print desktop ↗</a><a href="${esc(item.id)}/mobile.png">print mobile ↗</a></div>
    <div class="tabs">${pages}</div><iframe title="Prévia da loja ${esc(item.store)}" src="${esc(item.id)}/vitrine.html"></iframe>
  </section>`;
}).join('');

const html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>CompanyGen — Laboratório de 7 lojas</title><style>
:root{font-family:Inter,"Segoe UI",sans-serif;color:#e8edec;background:#0b1215}*{box-sizing:border-box}body{margin:0}a{color:#88e5cc;text-decoration:none}button{font:inherit;cursor:pointer}.shell{display:grid;grid-template-columns:264px minmax(0,1fr);min-height:100vh}.sidebar{position:sticky;top:0;height:100vh;overflow:auto;background:#101d20;border-right:1px solid #2b3d3d;padding:26px 15px}.brand{padding:0 10px 24px;border-bottom:1px solid #284040}.brand .eyebrow{color:#63bfa7}.brand h1{font-size:24px;line-height:1.05;margin:10px 0 8px;letter-spacing:-.04em}.brand p{color:#9ab3ae;font-size:12px;line-height:1.5}.store-list{display:grid;gap:7px;margin-top:22px}.store{text-align:left;width:100%;border:1px solid transparent;border-radius:13px;background:transparent;color:#d9e8e3;padding:13px}.store:hover,.store.active{background:#193532;border-color:#467e70}.store strong,.store small{display:block}.store strong{margin:6px 0 3px;font-size:14px}.store small{color:#a9c0b9;font-size:11px}.store-kicker{color:#70bda9;font:10px ui-monospace,monospace;letter-spacing:.08em}.dot{display:inline-block;width:6px;height:6px;border-radius:50%;background:#ed9b76;margin-left:6px}.main{padding:28px clamp(18px,3vw,48px) 80px;min-width:0}.banner{display:flex;justify-content:space-between;gap:20px;padding:22px 26px;background:linear-gradient(115deg,#163d36,#0d292b);border:1px solid #3b7e6d;border-radius:18px;margin-bottom:22px}.banner h2{font-size:23px;margin:6px 0;letter-spacing:-.035em}.banner p{margin:0;color:#b7d1c9;font-size:13px;line-height:1.55}.banner .badge{align-self:start;white-space:nowrap;border-radius:100px;background:#c9f1d6;color:#143726;padding:9px 14px;font-weight:800;font-size:11px}.panel{display:none}.panel.active{display:block}.eyebrow{font:10px ui-monospace,monospace;letter-spacing:.14em;color:#89dcc3;font-weight:700}.headline{display:flex;justify-content:space-between;align-items:start;gap:15px}.headline h2{font-size:34px;letter-spacing:-.055em;margin:7px 0 3px}.headline p{font-size:12px;color:#93aaa5;margin:0}.credits{font-size:24px;font-weight:800;color:#a9eecb}.credits small{font-size:9px;display:block;text-align:right;letter-spacing:.15em}.metrics{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin:22px 0}.metrics>div{background:#152329;border:1px solid #294047;border-radius:14px;padding:16px}.metrics b{display:block;font-size:24px;letter-spacing:-.04em}.metrics span{color:#9db5b0;font-size:11px}.grid{display:grid;grid-template-columns:1fr 1fr;gap:13px}.card{min-width:0;background:#132127;border:1px solid #2b4348;border-radius:15px;padding:19px;margin-bottom:13px}.card h3{font-size:14px;letter-spacing:-.01em;margin:0 0 14px}.card p{font-size:12px;line-height:1.55;color:#bfd0cb}.card audio{width:100%;height:35px}.quote{padding:12px 14px;background:#0a181c;border-left:2px solid #70c8a8;border-radius:0 9px 9px 0;color:#d9e9e3;font-size:12px;line-height:1.6;margin:12px 0}.reply{font-size:13px}.subtle{color:#8ea8a0!important}.issue{background:#3a211f;border:1px solid #95514e;border-radius:10px;padding:11px 13px;margin-top:14px}.issue b{color:#ffa9a0;font-size:10px;letter-spacing:.1em}.issue p{margin:5px 0;color:#f7ccc5}.checks{display:grid;grid-template-columns:1fr 1fr;gap:10px}.check{display:flex;gap:9px;align-items:start}.check strong,.check small{display:block}.check strong{font-size:11px}.check small{color:#93aaa5;font-size:10px;line-height:1.45;margin-top:2px}.mark{display:grid;place-items:center;flex:0 0 20px;height:20px;border-radius:50%;font-size:12px;font-weight:800}.mark.pass{background:#1d5948;color:#8bdfb9}.mark.fail{background:#803c39;color:#ffb3aa}.mark.pending{background:#3a4b50;color:#b4c2c0}.preview-heading{display:flex;align-items:end;gap:14px;margin:26px 0 10px}.preview-heading>div{margin-right:auto}.preview-heading h3{font-size:18px;margin:4px 0 0}.preview-heading a{font-size:11px}.tabs{display:flex;gap:7px;overflow:auto;margin-bottom:10px}.page-tab{border:1px solid #375250;background:#19302f;color:#b5d0c9;border-radius:100px;padding:8px 13px;white-space:nowrap;font-size:11px}.page-tab.selected{background:#a7e7c9;border-color:#a7e7c9;color:#10342b;font-weight:800}iframe{display:block;width:100%;height:650px;background:#fff;border:1px solid #446461;border-radius:13px} @media(max-width:850px){.shell{display:block}.sidebar{position:relative;height:auto}.store-list{display:flex;overflow:auto}.store{min-width:170px}.main{padding:18px}.banner{display:block}.banner .badge{display:inline-block;margin-top:12px}.grid,.checks{grid-template-columns:1fr}.metrics{grid-template-columns:repeat(2,1fr)}.headline h2{font-size:28px}.preview-heading{flex-wrap:wrap}iframe{height:560px}}
</style></head><body><div class="shell"><aside class="sidebar"><div class="brand"><span class="eyebrow">COMPANYGEN / LAB</span><h1>Sete lojas.<br>Um fluxo auditável.</h1><p>Contas locais reais, catálogo, pacote HTML e voz. Sem GLM nesta execução.</p></div><nav class="store-list">${accountCards}</nav></aside><main class="main"><div class="banner"><div><span class="eyebrow">RELATÓRIO DE AUDITORIA · 30 NOV 2026</span><h2>API local passou; onboarding na UI bloqueado.</h2><p>7 contas novas, 7 pacotes de 4 páginas e 7 conversas por áudio via API, sem consumo de créditos. Na UI, a farmácia passou por identidade e catálogo, mas a geração das 5 perguntas exigiu GLM. As respostas da Sofia e o visual offline também falharam na qualidade. Estas páginas são amostras de teste, não vitrines editoriais aprovadas.</p></div><span class="badge">0 chamadas externas</span></div>${panels}</main></div><script>
document.querySelectorAll('.store').forEach(button=>button.addEventListener('click',()=>{document.querySelectorAll('.store,.panel').forEach(el=>el.classList.remove('active'));button.classList.add('active');document.getElementById(button.dataset.store).classList.add('active');window.scrollTo({top:0,behavior:'smooth'});}));
document.querySelectorAll('.panel').forEach(panel=>panel.querySelectorAll('.page-tab').forEach(button=>button.addEventListener('click',()=>{panel.querySelectorAll('.page-tab').forEach(el=>el.classList.remove('selected'));button.classList.add('selected');panel.querySelector('iframe').src=button.dataset.src;})));
</script></body></html>`;
await writeFile(path.join(outRoot, 'index.html'), html, 'utf8');
console.log(path.join(outRoot, 'index.html'));
