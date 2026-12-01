import { createServer } from 'node:http';
import { readFile, readdir, stat } from 'node:fs/promises';
import { watch } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../scratch/thirteen-new-profiles');
const port = Number(process.env.CG_LAB_PORT || 5186);
const clients = new Set();
const page = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>CompanyGen · Laboratório das 13 lojas</title><style>
@import url('https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&family=Instrument+Serif:ital@0;1&display=swap');
:root{--ink:#1b2e27;--muted:#65746d;--line:#d7ddd5;--paper:#f6f5ef;--green:#1b5545;--accent:#d3aa68}*{box-sizing:border-box}body{margin:0;background:var(--paper);color:var(--ink);font-family:'DM Sans',system-ui,sans-serif}.wrap{width:min(1360px,calc(100% - 36px));margin:auto}header{padding:48px 0 28px;border-bottom:1px solid var(--line)}.eyebrow{font-size:11px;font-weight:700;letter-spacing:.18em;text-transform:uppercase;color:var(--green)}h1{font-family:'Instrument Serif',Georgia,serif;font-size:clamp(42px,6vw,76px);font-weight:400;line-height:.95;letter-spacing:-.035em;margin:16px 0}.lead{color:var(--muted);max-width:720px;line-height:1.55}.summary{display:flex;gap:10px;flex-wrap:wrap;margin-top:26px}.summary span{border:1px solid var(--line);background:white;padding:10px 14px;border-radius:999px;font-size:13px}.summary b{color:var(--green)}.toolbar{display:flex;justify-content:space-between;gap:12px;align-items:center;margin:26px 0 16px}.toolbar h2{font-family:'Instrument Serif',Georgia,serif;font-size:32px;font-weight:400;margin:0}.toolbar input{border:1px solid var(--line);border-radius:12px;padding:12px 15px;min-width:230px;background:white;font:inherit}.grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px;padding-bottom:60px}.card{border:1px solid var(--line);border-radius:20px;overflow:hidden;background:white;box-shadow:0 12px 36px #1b2e2707}.card-head{display:flex;align-items:center;gap:16px;padding:18px;border-bottom:1px solid var(--line)}.logo{width:120px;height:52px;object-fit:cover;border-radius:9px}.identity{min-width:0;flex:1}.identity h3{font-size:18px;margin:0 0 3px}.identity p{font-size:12px;color:var(--muted);margin:0}.count{font-family:'Instrument Serif',Georgia,serif;font-size:36px;line-height:1}.count small{display:block;font:11px 'DM Sans',sans-serif;color:var(--muted)}.content{padding:16px 18px 18px}.test{font-size:13px;line-height:1.4;min-height:38px}.checks{display:flex;flex-wrap:wrap;gap:6px;margin:13px 0}.check{font-size:11px;border-radius:999px;padding:5px 9px;background:#edf1eb;color:#426050}.check.pending{background:#f9eee0;color:#906326}.check.failed{background:#fbe8e4;color:#a94235}.check.ready{background:#e0f1e7;color:#1b6b45}.links{display:flex;flex-wrap:wrap;gap:7px}.links a{color:var(--green);font-weight:700;font-size:11px;padding:8px 10px;border:1px solid var(--line);border-radius:8px;text-decoration:none}.links a:hover{background:#edf5ef}.stamp{color:var(--muted);font-size:11px;margin:8px 0 0}.empty{padding:42px;color:var(--muted);text-align:center}.live{display:inline-flex;align-items:center;gap:7px;font-size:12px;color:var(--green)}.dot{width:7px;height:7px;background:#40aa69;border-radius:50%;box-shadow:0 0 0 5px #40aa691c}@media(max-width:800px){.grid{grid-template-columns:1fr}.toolbar{align-items:stretch;flex-direction:column}.toolbar input{width:100%}.logo{width:96px;height:43px}.card-head{gap:10px}}
</style></head><body><header><div class="wrap"><div class="eyebrow">CompanyGen / Laboratório sem custo de API</div><h1>13 negócios. Um caminho<br><i>com prova em cada etapa.</i></h1><p class="lead">Cada ficha mostra os arquivos reais e o que já foi testado. Uma etapa só fica verde quando existe saída verificada. As imagens de produto ainda pendentes não são apresentadas como fotos reais.</p><div class="summary" id="summary"></div></div></header><main class="wrap"><div class="toolbar"><h2>Fichas de teste</h2><div class="live"><span class="dot"></span> Atualização ao vivo <input id="search" placeholder="Filtrar loja ou nicho" aria-label="Filtrar lojas"></div></div><div class="grid" id="grid"></div><p class="stamp" id="updated"></p></main><script>
const grid=document.getElementById('grid'),summary=document.getElementById('summary'),updated=document.getElementById('updated'),search=document.getElementById('search');let data=[];
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const chip=(label,status)=>'<span class="check '+status+'">'+esc(label)+'</span>';
function render(){const q=search.value.toLowerCase().trim(),shown=data.filter(p=>(p.name+' '+p.niche).toLowerCase().includes(q));summary.innerHTML='<span><b>'+data.length+'</b> lojas inéditas</span><span><b>'+data.reduce((n,p)=>n+p.count,0)+'</b> itens em planilhas</span><span><b>'+data.reduce((n,p)=>n+p.messageCount,0)+'</b> cenários de texto</span><span><b>'+data.filter(p=>p.questionsStatus==='passed').length+'</b> questionários validados</span>';grid.innerHTML=shown.length?shown.map(p=>'<article class="card"><div class="card-head"><img class="logo" src="/files/'+esc(p.logo)+'" alt="Logo fictícia de '+esc(p.name)+'"><div class="identity"><h3>'+esc(p.name)+'</h3><p>'+esc(p.niche)+'</p></div><div class="count">'+p.count+'<small>itens</small></div></div><div class="content"><div class="test">'+esc(p.test)+'</div><div class="checks">'+chip('Planilha pronta','ready')+chip(p.messageCount+' cenários de mensagem',(p.messageCount===30?'ready':'failed'))+chip('5 perguntas '+(p.questionsStatus==='passed'?'validadas':p.questionsStatus==='failed'?'reprovadas':'pendentes'),(p.questionsStatus==='passed'?'ready':p.questionsStatus==='failed'?'failed':'pending'))+chip('Áudios transcritos '+p.audioPassed+'/3',p.audioPassed===3?'ready':'pending')+chip('Imagens sintéticas '+p.imageFiles+'/3',p.imageFiles===3?'ready':'pending')+chip(p.internalPreview?'HTML autoral auditado':p.htmlStatus==='passed'?'HTML auditado':'HTML aguardando',p.internalPreview||p.htmlStatus==='passed'?'ready':'pending')+'</div><div class="links"><a href="/files/'+esc(p.file)+'">Planilha XLSX</a><a href="/files/'+esc(p.id)+'/perfil.json">Ficha JSON</a><a href="/files/'+esc(p.id)+'/mensagens.json">30 mensagens</a><a href="/files/'+esc(p.id)+'/audios.json">Áudios previstos</a>'+(p.questionsStatus!=='pending'&&!p.internalPreview?'<a href="/files/'+esc(p.id)+'/perguntas-geradas.json">Log das perguntas</a>':'')+(p.htmlStatus==='passed'?'<a href="/files/'+esc(p.id)+'/vitrine.html">Abrir HTML</a>':'')+'</div></div></article>').join(''):'<div class="empty">Nenhuma loja corresponde ao filtro.</div>'}
const baseRender=render;
render=function(){baseRender();for(const card of grid.querySelectorAll('.card')){const name=card.querySelector('h3')?.textContent;const profile=data.find(item=>item.name===name);if(!profile?.internalPreview)continue;card.querySelector('.checks').insertAdjacentHTML('beforeend',chip('Amostra interna auditada · não publicada','pending'));const prefix='/files/'+esc(profile.id)+'/';card.querySelector('.links').insertAdjacentHTML('beforeend','<a href="'+prefix+'vitrine-preview-autoral.html">Ver vitrine interna</a><a href="'+prefix+'preview-desktop.png">Print desktop</a><a href="'+prefix+'preview-mobile.png">Print mobile</a><a href="'+prefix+'perguntas-internas.json">5 perguntas internas</a><a href="'+prefix+'whatsapp-pack-interno.json">Pack WhatsApp interno</a><a href="'+prefix+'trace-interno.json">Rastro dos prompts</a>')}};
const previewRender=render;
render=function(){previewRender();for(const card of grid.querySelectorAll('.card')){const profile=data.find(item=>item.name===card.querySelector('h3')?.textContent);if(profile?.internalPreview){const prefix='/files/'+esc(profile.id)+'/';card.querySelector('.links').insertAdjacentHTML('beforeend','<a href="'+prefix+'auditoria-whatsapp-texto.json">30 respostas + 3 áudios</a><a href="'+prefix+'prompt-enviado-vitrine.txt">Prompt exato da vitrine</a><a href="'+prefix+'input-enviado-vitrine.txt">Input exato da vitrine</a><a href="'+prefix+'prompt-enviado-whatsapp.txt">Prompt exato do WhatsApp</a>')}}};
const promptRender=render;
render=function(){promptRender();for(const card of grid.querySelectorAll('.card')){const profile=data.find(item=>item.name===card.querySelector('h3')?.textContent);if(!profile?.appImport)continue;card.querySelector('.checks').insertAdjacentHTML('beforeend',chip('Rascunho no app · '+profile.appImport.code+' · '+profile.appImport.balanceAfter+' cr','ready'));const prefix='/files/'+esc(profile.id)+'/';card.querySelector('.links').insertAdjacentHTML('beforeend','<a href="'+prefix+'pacote-app.zip">Baixar pacote real do app</a><a href="'+prefix+'app-import-result.json">Comprovante da importação</a><a href="'+prefix+'painel-app-final.png">Print do painel</a><a href="'+prefix+'oferta-entrada-downsell.html">Triagem HTML</a><a href="'+prefix+'triagem-desktop.png">Triagem desktop</a><a href="'+prefix+'triagem-mobile.png">Triagem mobile</a><a href="'+prefix+'triagem-no-app.png">Triagem no app</a><a href="http://127.0.0.1:5178/">Abrir app local</a>')}};
async function refresh(){const res=await fetch('/manifest',{cache:'no-store'});const body=await res.json();data=body.profiles||[];updated.textContent='Última leitura: '+new Date(body.updatedAt).toLocaleString('pt-BR');render()}search.addEventListener('input',render);new EventSource('/events').addEventListener('update',refresh);refresh();
</script></body></html>`;

async function snapshot() {
  const manifest = JSON.parse(await readFile(path.join(root, 'manifest.json'), 'utf8'));
  const profiles = await Promise.all(manifest.profiles.map(async (entry) => {
    const id = path.dirname(entry.file);
    const dir = path.join(root, id);
    const files = await readdir(dir).catch(() => []);
    const profile = JSON.parse(await readFile(path.join(dir, 'perfil.json'), 'utf8'));
    const messages = JSON.parse(await readFile(path.join(dir, 'mensagens.json'), 'utf8'));
    const audios = JSON.parse(await readFile(path.join(dir, 'audios.json'), 'utf8'));
    let questionsStatus = 'pending';
    if (files.includes('perguntas-geradas.json')) {
      try { questionsStatus = JSON.parse(await readFile(path.join(dir, 'perguntas-geradas.json'), 'utf8')).status || 'failed'; } catch { questionsStatus = 'failed'; }
    }
    let internalPreview = false;
    if (files.includes('auditoria-visual.json') && files.includes('trace-interno.json')) {
      try {
        const audit = JSON.parse(await readFile(path.join(dir, 'auditoria-visual.json'), 'utf8'));
        const trace = JSON.parse(await readFile(path.join(dir, 'trace-interno.json'), 'utf8'));
        internalPreview = audit.ok === true && trace.source === 'fixture_autoral_codex' && trace.publishableModelOutput === false;
      } catch { internalPreview = false; }
    }
    let appImport = null;
    if (files.includes('app-import-result.json')) {
      try {
        const result = JSON.parse(await readFile(path.join(dir, 'app-import-result.json'), 'utf8'));
        if (result.source === 'codex_author_internal' && result.rendererMode === 'editorial_html_v18' && result.packMessages === 30) appImport = result;
      } catch { appImport = null; }
    }
    if (internalPreview && files.includes('perguntas-internas.json')) {
      try { if (JSON.parse(await readFile(path.join(dir, 'perguntas-internas.json'), 'utf8')).quality?.ok) questionsStatus = 'passed'; } catch { /* keep pending */ }
    }
    return { ...entry, id, niche: profile.nicho, messageCount: messages.length, audioFiles: files.filter((name) => /^audio-[123]\.ogg$/.test(name)).length, audioPassed: audios.filter((audio) => audio.status === 'TRANSCRICAO_OK').length, imageFiles: files.filter((name) => /^imagem-[123]\.png$/.test(name)).length, questionsStatus, htmlStatus: files.includes('vitrine.html') ? 'passed' : 'pending', internalPreview, appImport };
  }));
  return { updatedAt: new Date().toISOString(), profiles };
}

const mime = { '.html': 'text/html; charset=utf-8', '.json': 'application/json; charset=utf-8', '.txt': 'text/plain; charset=utf-8', '.svg': 'image/svg+xml', '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', '.png': 'image/png', '.ogg': 'audio/ogg' };
const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    if (url.pathname === '/') { res.writeHead(200, { 'Content-Type': mime['.html'], 'Cache-Control': 'no-store' }); res.end(page); return; }
    if (url.pathname === '/manifest') { res.writeHead(200, { 'Content-Type': mime['.json'], 'Cache-Control': 'no-store' }); res.end(JSON.stringify(await snapshot())); return; }
    if (url.pathname === '/events') { res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' }); res.write('event: update\ndata: ready\n\n'); clients.add(res); req.on('close', () => clients.delete(res)); return; }
    if (url.pathname.startsWith('/files/')) {
      const relative = decodeURIComponent(url.pathname.slice('/files/'.length));
      const target = path.resolve(root, relative);
      if (!target.startsWith(root + path.sep) || !['.json','.txt','.svg','.xlsx','.png','.ogg','.html'].includes(path.extname(target).toLowerCase())) { res.writeHead(403); res.end(); return; }
      const info = await stat(target);
      if (!info.isFile()) throw new Error('not file');
      res.writeHead(200, { 'Content-Type': mime[path.extname(target).toLowerCase()], 'Cache-Control': 'no-store' }); res.end(await readFile(target)); return;
    }
    res.writeHead(404); res.end();
  } catch { res.writeHead(404); res.end(); }
});
const watcher = watch(root, { recursive: true }, () => { for (const res of clients) res.write('event: update\ndata: changed\n\n'); });
server.on('close', () => watcher.close());
server.listen(port, '127.0.0.1', () => console.log(`http://127.0.0.1:${port}/`));
