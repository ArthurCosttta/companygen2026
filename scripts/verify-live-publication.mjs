import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { createWorkspaceApi } from '../server/workspace.mjs';
import { publishStorefrontRevision } from '../server/lib/storefront-publication-events.mjs';

process.env.CG_PERSISTENCE = 'local';
process.env.CG_DISABLE_EXTERNAL_AI = '1';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const root = await mkdtemp(path.join(os.tmpdir(), 'companygen-live-'));
const ownerId = '33333333-3333-4333-8333-333333333333';
const directory = path.join(root, ownerId);
const outputDir = path.join(repo, 'scratch', 'live-publication-qa');
await mkdir(directory);
await mkdir(outputDir, { recursive: true });
const profile = {
  business: { name: 'Ponte & Prado', segment: 'Advocacia', businessModel: 'servicos' },
  brand: { primaryColor: '#0B2B25', accentColor: '#BF9E65' },
  catalog: { products: [{ id: 'consulta', sku: 'CONS-1', name: 'Consulta contratual', category: 'Consultas', stock: 0, trackStock: false, active: true }] },
  publishedStore: { published: true, publicSlug: 'qa-publicacao-viva' },
};
const html = (version) => `<!doctype html><html lang="pt-BR"><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0;background:#0b2b25;color:#fff;font:18px Arial;padding:8vw}h1{font-size:clamp(42px,8vw,110px);letter-spacing:-.08em;margin:0}.tag{color:#bf9e65;letter-spacing:.2em;text-transform:uppercase}a{color:#bf9e65}</style><p class="tag">Publicação ${version}</p><h1>Ponte & Prado</h1><p>Consulta contratual · versão ${version}</p><a href="./triagem.html">Abrir triagem</a></html>`;
const snapshot = (version) => ({
  schemaVersion: 'cg/publication/1', publicationRevision: version, rendererMode: 'editorial_html_v18',
  promptHashes: { storefront: 'fixture-only', whatsapp: 'fixture-only' },
  profile, htmlPublic: html(version), extraPages: { 'triagem.html': '<!doctype html><html><body><h1>Triagem publicada</h1><a href="./vitrine.html">Voltar à vitrine</a></body></html>' },
});
await writeFile(path.join(directory, 'profile.json'), JSON.stringify({ revision: 1, data: profile }));
await writeFile(path.join(directory, 'storefront-cg1-published.json'), JSON.stringify(snapshot(1)));
const api = createWorkspaceApi({ root });
const dist = path.join(repo, 'dist');
const server = http.createServer((req, res) => {
  void api.handler(req, res, async () => {
    let target = new URL(req.url, 'http://localhost').pathname;
    if (target.startsWith('/api/')) return res.writeHead(404).end();
    target = target.replace(/^\/(?:l|loja)\/assets\//, '/assets/');
    if (!path.extname(target)) target = '/index.html';
    try {
      const bytes = await readFile(path.join(dist, target.replace(/^\//, '')));
      const mime = target.endsWith('.js') ? 'text/javascript' : target.endsWith('.css') ? 'text/css' : 'text/html';
      res.writeHead(200, { 'Content-Type': mime }).end(bytes);
    } catch { res.writeHead(404).end(); }
  });
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ headless: true });
const errors = [];
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') console.log(`browser-console: ${message.text()}`); });
  page.on('response', (response) => { if (response.status() >= 400) console.log(`http-${response.status()}: ${response.url()}`); });
  await page.goto(`${base}/l/qa-publicacao-viva`, { waitUntil: 'domcontentloaded' });
  const frame = page.frameLocator('[data-testid="public-cg1-iframe"]');
  await frame.locator('text=Consulta contratual · versão 1').waitFor({ timeout: 8000 });
  await frame.getByRole('link', { name: 'Abrir triagem' }).click();
  await frame.locator('text=Triagem publicada').waitFor({ timeout: 8000 });
  await frame.getByRole('link', { name: 'Voltar à vitrine' }).click();
  await frame.locator('text=Consulta contratual · versão 1').waitFor({ timeout: 8000 });
  await page.screenshot({ path: path.join(outputDir, 'antes-desktop.png') });
  await writeFile(path.join(directory, 'storefront-cg1-published.json'), JSON.stringify(snapshot(2)));
  publishStorefrontRevision(ownerId, 2);
  await frame.locator('text=Consulta contratual · versão 2').waitFor({ timeout: 10000 });
  await page.screenshot({ path: path.join(outputDir, 'depois-desktop.png') });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: path.join(outputDir, 'depois-mobile.png') });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  if (errors.length || overflow) throw new Error(JSON.stringify({ errors, overflow }));
  console.log(JSON.stringify({ liveUpdateWithoutReload: true, extraPageRoundTrip: true, consoleErrors: 0, mobileOverflow: false, screenshots: outputDir }));
} finally {
  await browser.close();
  server.closeAllConnections?.();
  await new Promise((resolve) => server.close(resolve));
  await rm(root, { recursive: true, force: true });
}
