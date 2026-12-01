import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const distDir = path.join(root, 'dist');
const hostingDir = path.join(root, 'dist-hosting');

if (!fs.existsSync(path.join(distDir, 'index.html'))) {
  throw new Error('dist/index.html nao encontrado. Rode npm run build antes.');
}
if (!fs.existsSync(path.join(distDir, 'landing.html'))) {
  throw new Error('dist/landing.html nao encontrado. Verifique public/landing.html.');
}

fs.rmSync(hostingDir, { recursive: true, force: true });
fs.cpSync(distDir, hostingDir, { recursive: true });

// Preserva o SPA React em app.html com caminhos absolutos (/assets/...) para suportar rotas como /app e /l/:slug
const spaHtml = fs
  .readFileSync(path.join(hostingDir, 'index.html'), 'utf8')
  .replace(/(src|href)="\.\/assets\//g, '$1="/assets/');
fs.writeFileSync(path.join(hostingDir, 'app.html'), spaHtml, 'utf8');

// Promove a landing oficial para / (index.html do Firebase Hosting)
const landingHtml = fs.readFileSync(path.join(hostingDir, 'landing.html'), 'utf8');
fs.writeFileSync(path.join(hostingDir, 'index.html'), landingHtml, 'utf8');
fs.rmSync(path.join(hostingDir, 'landing.html'), { force: true });

console.log('dist-hosting preparado com sucesso (index.html = landing oficial, app.html = SPA React).');
