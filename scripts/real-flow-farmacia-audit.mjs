import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { inspectEditorialHtmlQuality } from '../server/lib/editorial-html-quality.mjs';
import { readEditorialCatalogData } from '../server/lib/editorial-catalog-data.mjs';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(repo, 'scratch', 'real-flow-farmacia-200');
const prints = path.join(out, 'prints');
await mkdir(prints, { recursive: true });
const files = ['vitrine.html', 'campanha-natal.html', 'combo-vip-upsell.html', 'oferta-entrada-downsell.html'];
const source = await readFile(path.join(out, 'vitrine.html'), 'utf8');
const embedded = readEditorialCatalogData(source);
const report = { embeddedCatalog: { total: embedded?.length || 0, uniqueSkus: new Set((embedded || []).map((item) => item.sku)).size, lastSku: embedded?.at(-1)?.sku, quality: inspectEditorialHtmlQuality(source, { requireCatalogPatchContract: true }) }, pages: {} };
const browser = await chromium.launch();
try {
  const logoPage = await browser.newPage({ viewport: { width: 740, height: 190 }, deviceScaleFactor: 1 });
  await logoPage.goto(pathToFileURL(path.join(out, 'logo.svg')).href, { waitUntil: 'load' });
  await logoPage.screenshot({ path: path.join(prints, 'logo.png') });
  await logoPage.close();
  for (const file of files) {
    report.pages[file] = [];
    for (const vp of [{ label: 'desktop', width: 1440, height: 900 }, { label: 'mobile', width: 390, height: 844 }]) {
      const context = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, deviceScaleFactor: 1 });
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
      await page.goto(pathToFileURL(path.join(out, file)).href, { waitUntil: 'domcontentloaded' });
      await Promise.race([page.evaluate(() => document.fonts.ready), page.waitForTimeout(5000)]).catch(() => null);
      await page.waitForTimeout(500);
      const initial = await page.evaluate(() => ({ title: document.title, overflowPx: Math.max(0, document.documentElement.scrollWidth - innerWidth), whatsappLinks: document.querySelectorAll('a[href*="wa.me/"]').length }));
      const base = file.replace('.html', '');
      await page.screenshot({ path: path.join(prints, `${base}-${vp.label}.png`), animations: 'disabled' });
      const interactions = {};
      if (file === 'vitrine.html') {
        interactions.logoVisible = await page.locator('.cg-brand-logo').evaluate((img) => img.complete && img.naturalWidth > 0);
        interactions.initialProducts = await page.locator('.offer').count();
        interactions.categories = await page.locator('.cat-row').count();
        await page.locator('#q').scrollIntoViewIfNeeded();
        await page.evaluate(() => window.scrollBy(0, -110));
        await page.screenshot({ path: path.join(prints, `vitrine-catalog-${vp.label}.png`), animations: 'disabled' });
        await page.locator('#q').fill('Kit medição doméstica');
        interactions.lastProductFound = (await page.locator('.offer').count()) === 1 && (await page.locator('.offer').innerText()).includes('Kit medição doméstica');
        await page.locator('.offer-head').click();
        interactions.lastSkuInWhatsapp = decodeURIComponent(await page.locator('.offer .wa-btn').getAttribute('href')).includes('FVC-10-020');
        await page.screenshot({ path: path.join(prints, `vitrine-search-200-${vp.label}.png`), animations: 'disabled' });
        await page.locator('#q').fill('');
        await page.locator('.cat-row').filter({ hasText: 'Saúde bucal' }).click();
        interactions.categoryFilteredTo20 = await page.locator('.offer').count() === 20;
      } else if (file === 'campanha-natal.html') {
        interactions.itemOptions = await page.locator('#gItem option').count();
        await page.locator('#gTo').fill('Ana');
        interactions.recipientUpdated = (await page.locator('#vTo').innerText()).includes('Ana');
      } else if (file === 'combo-vip-upsell.html') {
        interactions.itemOptions = await page.locator('#comboA option').count();
        await page.locator('#comboB').selectOption({ index: 199 });
        interactions.lastSkuSelectable = (await page.locator('#comboB').inputValue()) === '199';
      } else {
        await page.locator('.pill').nth(1).click();
        interactions.whatsappLinkChanged = Boolean(await page.locator('#dWpp').getAttribute('href'));
      }
      report.pages[file].push({ viewport: vp.label, ...initial, interactions, errors });
      await context.close();
    }
  }
} finally {
  await browser.close();
}
await writeFile(path.join(out, 'visual-audit.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
