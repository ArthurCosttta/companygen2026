import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { chromium } from 'playwright';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(repo, 'scratch', 'pharmacy-prompt-preview');
const prints = path.join(out, 'prints');
await mkdir(prints, { recursive: true });
const catalogo = JSON.parse(await readFile(path.join(out, 'catalogo-200-fotografado.json'), 'utf8'));
const credits = JSON.parse(await readFile(path.join(out, 'fontes-e-creditos.json'), 'utf8'));
const last = catalogo.at(-1);
const browser = await chromium.launch({ headless: true });
const creditBySku = new Map(credits.map((entry) => [entry.sku, entry]));
const photoMismatches = catalogo.filter((item) => {
  const credit = creditBySku.get(item.sku);
  const bytes = Buffer.from(String(item.fotoRealUrl || '').split(',')[1] || '', 'base64');
  return !credit || item.sku !== `VC-${credit.barcode.slice(-6)}` || createHash('sha256').update(bytes).digest('hex') !== credit.photoSha256;
});
const report = { mode: 'manual_local_prompt_preview_no_llm', photoCatalogIntegrity: { items: catalogo.length, uniqueSkus: new Set(catalogo.map((item) => item.sku)).size, uniqueBarcodes: new Set(credits.map((entry) => entry.barcode)).size, mismatches: photoMismatches.map((item) => item.sku) }, viewports: [] };
try {
  for (const vp of [{ label: 'desktop', width: 1440, height: 900 }, { label: 'mobile', width: 390, height: 844 }]) {
    const context = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, deviceScaleFactor: 1 });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
    await page.goto(pathToFileURL(path.join(out, 'vitrine-farmacia-preview.html')).href, { waitUntil: 'domcontentloaded' });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(200);
    const initial = await page.evaluate(() => ({
      overflowPx: Math.max(0, document.documentElement.scrollWidth - innerWidth),
      heroImages: [...document.querySelectorAll('.hero-visual img')].filter((img) => img.complete && img.naturalWidth > 0).length,
      medicineCards: document.querySelectorAll('#medicine-shelf .product').length,
      visibleCatalogCards: document.querySelectorAll('#products .product').length,
      logoLoaded: document.querySelector('.brand img')?.naturalWidth > 0,
      logo: (() => { const img=document.querySelector('.brand img'); const box=img.getBoundingClientRect(); return { width: Math.round(box.width), height: Math.round(box.height), ratioPreserved: Math.abs(box.width / box.height - img.naturalWidth / img.naturalHeight) < 0.06, objectFit: getComputedStyle(img).objectFit }; })(),
      overflowElements: [...document.querySelectorAll('body *')].map((node) => ({ tag: node.tagName, className: typeof node.className === 'string' ? node.className : '', right: Math.round(node.getBoundingClientRect().right), scrollWidth: node.scrollWidth })).filter((item) => item.right > innerWidth + 10).sort((a,b) => b.right - a.right).slice(0,8),
      layoutBoxes: ['.shelf.medicine','.section','.wrap','.hero-panel','.catalog-layout','.catalog-grid','.credits-list'].map((selector) => { const node=document.querySelector(selector); const r=node?.getBoundingClientRect(); return {selector,left:r?.left,right:r?.right,width:r?.width,scrollWidth:node?.scrollWidth,clientWidth:node?.clientWidth}; }),
      catalogAncestors: (() => { let node=document.querySelector('.catalog-grid'); const arr=[]; for(let i=0;node&&i<4;i++,node=node.parentElement){const r=node.getBoundingClientRect();arr.push({tag:node.tagName,className:node.className,left:r.left,right:r.right,width:r.width,cssWidth:getComputedStyle(node).width,minWidth:getComputedStyle(node).minWidth,columns:getComputedStyle(node).gridTemplateColumns});}return arr;})(),
    }));
    await page.screenshot({ path: path.join(prints, `home-${vp.label}.png`), animations: 'disabled' });
    await page.evaluate(() => { const section = document.getElementById('catalogo'); scrollTo({ top: section.getBoundingClientRect().top + scrollY - 145, behavior: 'instant' }); });
    await page.locator('#products .product img').evaluateAll((images) => Promise.all(images.map((img) => { img.loading = 'eager'; return img.decode().catch(() => null); })));
    await page.screenshot({ path: path.join(prints, `catalogo-${vp.label}.png`), animations: 'disabled' });
    await page.locator('#search-top').fill(last.sku);
    await page.locator('#products .product img').scrollIntoViewIfNeeded();
    await page.locator('#products .product img').evaluate((img) => img.decode().catch(() => null));
    const searchResult = await page.evaluate(() => ({
      count: document.querySelectorAll('#products .product').length,
      name: document.querySelector('#products .product h3')?.textContent || '',
      imageLoaded: document.querySelector('#products .product img')?.naturalWidth > 0,
      whatsapp: document.querySelector('#products .product .ask')?.getAttribute('href') || '',
    }));
    await page.screenshot({ path: path.join(prints, `busca-${vp.label}.png`), animations: 'disabled' });
    await page.locator('#search-top').fill('');
    await page.locator('#category-list button').filter({ hasText: 'Medicamentos' }).click();
    const medicineCount = await page.locator('#products .product').count();
    report.viewports.push({ ...vp, ...initial, search: { count: searchResult.count, matchesLastSku: searchResult.name === last.nome, imageLoaded: searchResult.imageLoaded, whatsappHasSku: decodeURIComponent(searchResult.whatsapp).includes(last.sku) }, medicineCount, errors });
    await context.close();
  }
} finally { await browser.close(); }
await writeFile(path.join(out, 'browser-audit.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
if (photoMismatches.length || report.photoCatalogIntegrity.uniqueSkus !== 200 || report.photoCatalogIntegrity.uniqueBarcodes !== 200 || report.viewports.some((x) => x.errors.length || x.overflowPx || x.heroImages !== 3 || x.medicineCards !== 10 || x.visibleCatalogCards !== 12 || !x.logoLoaded || !x.logo.ratioPreserved || x.logo.width < (x.label === 'mobile' ? 170 : 230) || x.logo.objectFit !== 'contain' || x.search.count !== 1 || !x.search.matchesLastSku || !x.search.imageLoaded || !x.search.whatsappHasSku || x.medicineCount !== 20)) process.exitCode = 1;
