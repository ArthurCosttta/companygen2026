import { chromium } from 'playwright';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../scratch/thirteen-new-profiles');
const port = Number(process.env.CG_LAB_PORT || 5186);
const browser = await chromium.launch({ headless: true });
const report = [];
try {
  for (const [name, width, height] of [['desktop', 1440, 900], ['mobile', 390, 844]]) {
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
    const errors = [];
    page.on('pageerror', (error) => errors.push(String(error)));
    await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'networkidle' });
    await page.locator('.card').first().waitFor();
    const cards = await page.locator('.card').count();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    await page.screenshot({ path: path.join(root, `dashboard-${name}.png`), fullPage: true });
    report.push({ name, cards, overflow, errors, screenshot: path.join(root, `dashboard-${name}.png`) });
    await page.close();
  }
} finally { await browser.close(); }
console.log(JSON.stringify(report, null, 2));
if (report.some((item) => item.cards !== 13 || item.overflow > 0 || item.errors.length)) process.exitCode = 1;
