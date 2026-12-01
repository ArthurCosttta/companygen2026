import { chromium } from 'playwright';
import path from 'node:path';
import { readFile } from 'node:fs/promises';
import JSZip from 'jszip';
import assert from 'node:assert/strict';

const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  const traffic = [];
  const errors = [];
  page.on('response', (res) => { if (res.status() >= 400) traffic.push({ status: res.status(), url: res.url() }); });
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(process.env.CG_QA_BASE || 'http://127.0.0.1:5175/', { waitUntil: 'domcontentloaded' });
  await page.getByPlaceholder('AI10-XXXX-XXXX').fill('AI10-V943-QHLV');
  await page.getByRole('button', { name: 'Entrar com código' }).click();
  await page.getByTestId('editorial-download-zip-btn').waitFor();
  for (const id of ['editorial-download-zip-btn', 'central-store-zip-btn']) {
    const downloadWait = page.waitForEvent('download', { timeout: 1500 }).catch(() => null);
    await page.getByTestId(id).click();
    await page.waitForTimeout(250);
    const download = await downloadWait;
    assert.ok(download, `${id} não iniciou download`);
    const saved = path.resolve(`scratch/live-publication-qa/${download.suggestedFilename()}`);
    await download.saveAs(saved);
    const zip = await JSZip.loadAsync(await readFile(saved));
    const files = Object.keys(zip.files).filter((name) => !zip.files[name].dir);
    for (const required of ['index.html', 'vitrine.html', 'oferta-entrada-downsell.html', 'whatsapp-pack.json', 'ATENCAO-RASCUNHO.txt']) {
      assert.ok(files.includes(required), `${id}: ${required} ausente`);
    }
    assert.match(await zip.file('ATENCAO-RASCUNHO.txt').async('string'), /desatualizad/);
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.resolve(`scratch/live-publication-qa/zip-${id}.png`) });
    assert.deepEqual(traffic.splice(0), [], `${id}: resposta HTTP falhou`);
    assert.deepEqual(errors.splice(0), [], `${id}: erro JavaScript`);
    console.log(JSON.stringify({ button: id, filename: download.suggestedFilename(), fileCount: files.length, status: 'ok' }));
  }
} finally { await browser.close(); }
