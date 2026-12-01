import path from 'node:path';
import { mkdir, writeFile } from 'node:fs/promises';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { inspectEditorialHtmlQuality } from '../server/lib/editorial-html-quality.mjs';
import { readEditorialCatalogData } from '../server/lib/editorial-catalog-data.mjs';
import { readFile } from 'node:fs/promises';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const artifactDir = path.join(repo, 'scratch', 'real-flow-atelier');
const printsDir = path.join(artifactDir, 'prints');
await mkdir(printsDir, { recursive: true });
const files = ['vitrine.html', 'campanha-natal.html', 'combo-vip-upsell.html', 'oferta-entrada-downsell.html'];
const browser = await chromium.launch();
const report = {};
try {
  for (const filename of files) {
    const source = await readFile(path.join(artifactDir, filename), 'utf8');
    const rows = [];
    for (const { label, width, height } of [{ label: 'desktop', width: 1440, height: 900 }, { label: 'mobile', width: 390, height: 844 }]) {
      const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1 });
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
      await page.goto(pathToFileURL(path.join(artifactDir, filename)).href, { waitUntil: 'domcontentloaded' });
      await Promise.race([page.evaluate(() => document.fonts.ready), page.waitForTimeout(5000)]).catch(() => null);
      await page.waitForTimeout(600);
      const state = await page.evaluate(() => ({
        title: document.title,
        width: document.documentElement.scrollWidth,
        viewport: window.innerWidth,
        bodyText: document.body.innerText,
        whatsappLinks: [...document.querySelectorAll('a[href*="wa.me/"]')].length,
      }));
      const base = filename.replace('.html', '');
      await page.screenshot({ path: path.join(printsDir, `${base}-${label}.png`), animations: 'disabled' });
      if (filename === 'vitrine.html') await page.screenshot({ path: path.join(printsDir, `${base}-${label}-full.png`), fullPage: true, animations: 'disabled' });
      let interaction = null;
      if (filename === 'vitrine.html') {
        await page.locator('.cat-row').first().click();
        await page.locator('[data-add]').first().click();
        interaction = { bagCount: await page.locator('#bagCount').innerText(), bagLinkHasSku: (await page.locator('#bagWa').getAttribute('href')).includes('AVU-001') };
      } else if (filename === 'campanha-natal.html') {
        await page.locator('#gTo').fill('Ana');
        await page.locator('#gItem').selectOption({ index: 1 });
        interaction = { recipientUpdated: (await page.locator('#vTo').innerText()).includes('Ana'), itemUpdated: (await page.locator('#vItem').innerText()).includes('Vestido Midi Linho') };
      } else if (filename === 'combo-vip-upsell.html') {
        await page.locator('#comboB').selectOption({ index: 2 });
        interaction = { totalUpdated: (await page.locator('#comboTotal').innerText()).includes('488,00'), linkHasSelection: decodeURIComponent(await page.locator('#comboWpp').getAttribute('href')).includes('Camisa Oversized Algodão Egípcio') };
      } else if (filename === 'oferta-entrada-downsell.html') {
        await page.locator('.pill').nth(1).click();
        interaction = { whatsappLinkChanged: decodeURIComponent(await page.locator('#dWpp').getAttribute('href')).includes('malinha em casa') };
      }
      rows.push({ label, title: state.title, horizontalOverflowPx: Math.max(0, state.width - state.viewport), whatsappLinks: state.whatsappLinks, productNamesVisible: filename === 'vitrine.html' ? ['Conjunto Alfaiataria Linho', 'Vestido Midi Linho', 'Camisa Oversized Algodão Egípcio'].map((name) => ({ name, visible: state.bodyText.includes(name) })) : [], interaction, errors });
      await context.close();
    }
    report[filename] = { rows, ...(filename === 'vitrine.html' ? { structuralQuality: inspectEditorialHtmlQuality(source, { requireCatalogPatchContract: true }), embeddedCatalog: readEditorialCatalogData(source)?.map(({ sku, nome, precoCentavos }) => ({ sku, nome, precoCentavos })) } : {}) };
  }
} finally {
  await browser.close();
}
await writeFile(path.join(artifactDir, 'visual-audit.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
