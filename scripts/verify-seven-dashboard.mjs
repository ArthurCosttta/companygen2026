import { chromium } from 'playwright';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import { readFile } from 'node:fs/promises';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../scratch/seven-real-offline-flow');
const report = JSON.parse(await readFile(path.join(root, 'report.json'), 'utf8'));
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(pathToFileURL(path.join(root, 'index.html')).href, { waitUntil: 'domcontentloaded' });
  if (await page.locator('.store').count() !== 7 || await page.locator('.panel').count() !== 7) throw new Error('Painel incompleto');
  for (const account of report.accounts) {
    await page.locator(`.store[data-store="${account.id}"]`).click();
    const panel = page.locator(`.panel[id="${account.id}"]`);
    if (!(await panel.isVisible())) throw new Error(`Ficha invisível: ${account.id}`);
    if (await panel.locator('.page-tab').count() !== 4) throw new Error(`Páginas incompletas: ${account.id}`);
    await panel.locator('.page-tab').nth(1).click();
    const src = await panel.locator('iframe').getAttribute('src');
    if (!src?.endsWith('campanha-natal.html')) throw new Error(`Troca de página falhou: ${account.id}`);
  }
  await page.locator('.store[data-store="11-farmacia-200"]').click();
  await page.locator('.panel[id="11-farmacia-200"] .page-tab').first().click();
  await page.frameLocator('.panel[id="11-farmacia-200"] iframe').locator('body').waitFor({ state: 'visible', timeout: 10000 });
  const previewText = await page.frameLocator('.panel[id="11-farmacia-200"] iframe').locator('body').innerText();
  if (!previewText.includes('Farmácia Vale Claro')) throw new Error('Prévia HTML não carregou');
  await page.waitForTimeout(400);
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await page.waitForTimeout(150);
  await page.screenshot({ path: path.join(root, 'dashboard-desktop.png'), fullPage: false });
  await page.locator('.panel[id="11-farmacia-200"] .preview-heading').scrollIntoViewIfNeeded();
  await page.waitForTimeout(150);
  await page.screenshot({ path: path.join(root, 'dashboard-preview.png'), fullPage: false });
  if (errors.length) throw new Error(`Erros no painel: ${errors.join('; ')}`);
  console.log(JSON.stringify({ stores: 7, pagesPerStore: 4, navigation: 'ok', consoleErrors: errors.length }));
} finally {
  await browser.close();
}
