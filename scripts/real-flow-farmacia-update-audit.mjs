import { readFile, writeFile, unlink } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { patchEditorialCatalogData } from '../server/lib/editorial-catalog-data.mjs';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(repo, 'scratch', 'real-flow-farmacia-200');
const brief = JSON.parse(await readFile(path.join(out, 'store-brief.json'), 'utf8'));
const html = await readFile(path.join(out, 'vitrine.html'), 'utf8');
const base = brief.catalogo;
const cases = {
  add: [...base, { ...base[0], sku: 'FVC-11-001', nome: 'Garrafa Térmica Teste', categoria: 'Novidades', precoCentavos: 4290 }],
  update: base.map((item, index) => index === 0 ? { ...item, precoCentavos: 1234 } : item),
  remove: base.slice(0, -1),
  hostile: [...base, { ...base[0], sku: 'FVC-XSS-001', nome: 'Produto <img src=x onerror=window.__cgInjected=true>', categoria: 'Teste " marcado', descricao: '<img src=x onerror=window.__cgInjected=true>', precoCentavos: 999 }],
};
const browser = await chromium.launch();
const report = {};
try {
  for (const [name, catalogo] of Object.entries(cases)) {
    const patched = patchEditorialCatalogData({ html, storeBrief: brief, catalogo });
    if (!patched.patched) throw new Error(`Falha no patch ${name}: ${patched.reason}`);
    const temp = path.join(out, `_audit-${name}.html`);
    await writeFile(temp, patched.html);
    try {
      const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
      await page.goto(pathToFileURL(temp).href, { waitUntil: 'domcontentloaded' });
      const row = { visibleCount: await page.locator('.offer').count(), countLabel: await page.locator('#count').innerText(), heroCount: await page.locator('.hero-meta').innerText() };
      if (name === 'add') {
        await page.locator('#q').fill('Garrafa Térmica Teste');
        row.found = await page.locator('.offer').count() === 1;
      } else if (name === 'update') {
        await page.locator('#q').fill('Sabonete líquido neutro');
        row.priceUpdated = (await page.locator('.offer').innerText()).includes('12,34');
      } else if (name === 'remove') {
        await page.locator('#q').fill('Kit medição doméstica');
        row.lastItemGone = await page.locator('.offer').count() === 0;
      } else {
        row.scriptExecuted = await page.evaluate(() => Boolean(window.__cgInjected));
        row.injectedImageCount = await page.locator('img[src="x"]').count();
      }
      report[name] = row;
      await page.close();
    } finally {
      await unlink(temp);
    }
  }
} finally {
  await browser.close();
}
await writeFile(path.join(out, 'catalog-update-audit.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
