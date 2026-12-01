import path from 'node:path';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';

const base = process.env.CG_QA_BASE || 'http://127.0.0.1:5175';
const out = path.resolve('scratch/live-publication-qa');
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1600);
  await page.screenshot({ path: path.join(out, 'painel-inicial.png') });
  await page.getByPlaceholder('AI10-XXXX-XXXX').fill('AI10-V943-QHLV');
  await page.getByRole('button', { name: 'Entrar com código' }).click();
  await page.waitForTimeout(1800);
  await page.screenshot({ path: path.join(out, 'painel-loja-desktop.png') });
  const publishButton = await page.getByTestId('editorial-refresh-publish-btn').count();
  await page.getByText('WhatsApp', { exact: true }).first().click();
  await page.waitForTimeout(600);
  await page.screenshot({ path: path.join(out, 'whatsapp-desktop.png') });
  const whatsappText = (await page.locator('body').innerText()).slice(0, 1800);
  await page.getByText('Minha Loja', { exact: true }).first().click();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(out, 'painel-loja-mobile.png') });
  const mobileOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  console.log(JSON.stringify({ publishButton, whatsappText, mobileOverflow, errors }));
} finally { await browser.close(); }
