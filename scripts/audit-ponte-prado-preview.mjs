import { chromium } from '@playwright/test';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../scratch/thirteen-new-profiles/ponte-e-prado');
const url = pathToFileURL(path.join(dir, 'vitrine-preview-autoral.html')).href;
const browser = await chromium.launch({ headless: true });
const report = { source: 'fixture_autoral_codex', url, viewports: [] };
try {
  for (const viewport of [{ name: 'desktop', width: 1440, height: 900 }, { name: 'mobile', width: 390, height: 844 }]) {
    const page = await browser.newPage({ viewport, deviceScaleFactor: 1 });
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => { if (message.type() === 'error' && !/fonts\.googleapis|fonts\.gstatic/.test(message.text())) errors.push(message.text()); });
    await page.goto(url, { waitUntil: 'load' });
    await page.locator('.service-card').first().waitFor();
    const initial = await page.evaluate(() => ({
      cards: document.querySelectorAll('.service-card').length,
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
      logoLoaded: [...document.querySelectorAll('.brand-zone img, .footer-grid img')].every((img) => img.complete && img.naturalWidth > 0),
      firstHref: document.querySelector('.service-card .card-link')?.getAttribute('href'),
    }));
    await page.screenshot({ path: path.join(dir, `preview-${viewport.name}-dobra.png`) });
    await page.screenshot({ path: path.join(dir, `preview-${viewport.name}.png`), fullPage: true });
    await page.locator('#serviceSearch').fill('Consulta societária');
    const searchCount = await page.locator('.service-card').count();
    const searchLabels = await page.locator('.service-card h3').allTextContents();
    await page.locator('#serviceSearch').fill('');
    const categories = await page.locator('.filter').allTextContents();
    if (categories.length > 1) await page.locator('.filter').nth(1).click();
    const filterCount = await page.locator('.service-card').count();
    const checked = { ...viewport, ...initial, errors, searchCount, searchLabels, categories, filterCount };
    report.viewports.push(checked);
    await page.close();
  }
} finally {
  await browser.close();
}
report.ok = report.viewports.every((item) => item.cards === 14 && item.scrollWidth <= item.clientWidth && item.logoLoaded && item.errors.length === 0 && item.searchCount === 2 && item.filterCount > 0 && item.filterCount < 14 && item.firstHref?.includes('wa.me/5500000000000'));
await writeFile(path.join(dir, 'auditoria-visual.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report));
if (!report.ok) process.exitCode = 1;
