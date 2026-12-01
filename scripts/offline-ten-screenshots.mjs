import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../scratch/offline-ten-pipeline');
const cases = JSON.parse(readFileSync(path.join(root, 'report.json'), 'utf8'));
const browser = await chromium.launch({ headless: true });
const report = [];
try {
  for (const entry of cases) {
    for (const [mode, viewport] of [['desktop', { width: 1440, height: 900 }], ['mobile', { width: 390, height: 844 }]]) {
      const page = await browser.newPage({ viewport, deviceScaleFactor: 1 });
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await page.goto(`file:///${path.join(root, entry.id, 'vitrine.html').replaceAll('\\', '/')}`, { waitUntil: 'domcontentloaded' });
      await page.screenshot({ path: path.join(root, entry.id, `${mode}.png`), fullPage: true });
      const horizontalOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
      report.push({ id: entry.id, mode, horizontalOverflow, errors });
      await page.close();
    }
  }
} finally { await browser.close(); }
writeFileSync(path.join(root, 'visual-report.json'), JSON.stringify(report, null, 2));
const cards = cases.map((entry) => `<article><img src="${entry.id}/desktop.png" alt="Prévia de ${entry.brand}"><div><small>${entry.niche}</small><h2>${entry.brand}</h2><p>4 HTMLs · 30 mensagens · 0 créditos</p><a href="${entry.id}/vitrine.html">Vitrine</a><a href="${entry.id}/mobile.png">Print mobile</a><a href="${entry.id}/catalogo.csv">Catálogo CSV</a><a href="${entry.id}/whatsapp-pack.json">WhatsApp</a></div></article>`).join('');
writeFileSync(path.join(root, 'index.html'), `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>CompanyGen · fixtures técnicas rejeitadas</title><style>*{box-sizing:border-box}body{margin:0;background:#101921;color:#edf3ed;font-family:Arial,sans-serif}header{padding:4rem max(4vw,20px)}h1{font-size:clamp(2.5rem,7vw,6rem);margin:.2em 0}header p{max-width:720px;color:#b7c5c1;line-height:1.6}main{display:grid;grid-template-columns:repeat(auto-fit,minmax(290px,1fr));gap:20px;padding:0 max(4vw,20px) 5rem}article{background:#f8f5ef;color:#17242a;border-radius:20px;overflow:hidden}img{width:100%;height:320px;object-fit:cover;object-position:top}article div{padding:24px}small{text-transform:uppercase;letter-spacing:.16em;color:#607370}h2{font-size:1.6rem}a{display:inline-block;color:#113d56;margin:0 12px 10px 0;font-weight:bold}</style></head><body><header><small>CompanyGen · diagnóstico técnico</small><h1>Fixtures rejeitadas<br>para qualidade visual.</h1><p>Estes dez casos testam somente o transporte de dados entre entendimento, HTML e WhatsApp. As páginas manuais foram rejeitadas pelo usuário como genéricas. Não são gerações do GLM/RunPod nem resultados finais aprovados.</p></header><main>${cards}</main></body></html>`);
const failures = report.filter((entry) => entry.horizontalOverflow || entry.errors.length);
console.log(JSON.stringify({ screenshots: report.length, failures, reportFile: path.join(root, 'visual-report.json') }, null, 2));
if (failures.length) process.exitCode = 1;
