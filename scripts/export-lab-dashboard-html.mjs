import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../scratch/thirteen-new-profiles');
const port = Number(process.env.CG_LAB_PORT || 5186);
const base = `http://127.0.0.1:${port}`;
const [htmlResponse, manifestResponse] = await Promise.all([fetch(base + '/'), fetch(base + '/manifest')]);
if (!htmlResponse.ok || !manifestResponse.ok) throw new Error('Painel local não está em execução.');
let html = await htmlResponse.text();
const manifest = await manifestResponse.json();
html = html.replaceAll('/files/', './');
const liveCode = "new EventSource('/events').addEventListener('update',refresh);refresh();";
if (!html.includes(liveCode)) throw new Error('Marcador do painel não encontrado.');
html = html.replace(liveCode, `data=${JSON.stringify(manifest.profiles).replaceAll('<', '\\u003c')};updated.textContent='Exportado em '+new Date(${JSON.stringify(manifest.updatedAt)}).toLocaleString('pt-BR')+' · Para atualização ao vivo, abra ${base}/';render();`);
const file = path.join(root, 'laboratorio-13-lojas.html');
await writeFile(file, html);
console.log(file);
