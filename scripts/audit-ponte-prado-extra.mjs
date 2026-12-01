import path from 'node:path';
import { writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';

const root = path.resolve('scratch/thirteen-new-profiles/ponte-e-prado');
const url = pathToFileURL(path.join(root, 'oferta-entrada-downsell.html')).href;
const browser = await chromium.launch({ headless: true });
const viewports = [];
try {
  for (const [name, width, height] of [['desktop', 1440, 900], ['mobile', 390, 844]]) {
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(url, { waitUntil: 'load' });
    await page.evaluate(() => document.fonts.ready);
    const subject = page.locator('[data-subject="Consulta contratual"]');
    const mode = page.locator('[data-mode="online"]');
    await subject.click();
    await mode.click();
    await page.waitForTimeout(350);
    const href = await page.locator('#contact').getAttribute('href');
    const summary = await page.locator('#summary').textContent();
    const metrics = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth, logoLoaded: [...document.images].every((image) => image.complete && image.naturalWidth > 0) }));
    await page.screenshot({ path: path.join(root, `triagem-${name}.png`), fullPage: true });
    viewports.push({ name, width, height, ...metrics, errors, href, summary });
    await page.close();
  }
} finally {
  await browser.close();
}
const ok = viewports.every((item) => item.errors.length === 0 && item.scrollWidth === item.clientWidth && item.logoLoaded && item.href?.includes('wa.me/5500000000000?text=') && item.summary?.includes('Consulta contratual') && item.summary?.includes('online'));
await writeFile(path.join(root, 'auditoria-triagem.json'), JSON.stringify({ source: 'fixture_autoral_codex', viewports, ok }, null, 2));
console.log(JSON.stringify({ ok, viewports: viewports.map(({ name, width, scrollWidth, clientWidth, errors, logoLoaded }) => ({ name, width, scrollWidth, clientWidth, errors, logoLoaded })) }));
if (!ok) process.exitCode = 1;
