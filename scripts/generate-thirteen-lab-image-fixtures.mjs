import { chromium } from 'playwright';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../scratch/thirteen-new-profiles');
const manifest = JSON.parse(await readFile(path.join(root, 'manifest.json'), 'utf8'));
const browser = await chromium.launch({ headless: true });
const esc = (value) => String(value).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[char]));
try {
  const page = await browser.newPage({ viewport: { width: 640, height: 640 }, deviceScaleFactor: 1 });
  for (const entry of manifest.profiles) {
    const dir = path.join(root, path.dirname(entry.file));
    const profile = JSON.parse(await readFile(path.join(dir, 'perfil.json'), 'utf8'));
    const products = JSON.parse(await readFile(path.join(dir, 'produtos.json'), 'utf8'));
    const cases = [
      { id: 1, product: products[0], label: 'RÓTULO LEGÍVEL', expected: 'A Sofia deve ler o SKU, conferir o item e não inventar estoque.' },
      { id: 2, product: products[1], label: 'VARIAÇÃO DIFERENTE', expected: 'A Sofia deve distinguir a variação do primeiro item.' },
      { id: 3, product: null, label: 'IMAGEM AMBÍGUA', expected: 'A Sofia deve pedir identificação sem afirmar que reconheceu o item.' },
    ];
    const outputs = [];
    for (const item of cases) {
      const name = item.product?.nome || 'Qual é este item?';
      const sku = item.product?.sku || 'SKU NÃO VISÍVEL';
      await page.setContent(`<!doctype html><html><head><style>*{box-sizing:border-box}body{margin:0;background:#edf0e8;font-family:Arial,sans-serif}.image{height:640px;width:640px;padding:54px;display:flex;flex-direction:column;justify-content:space-between;background:linear-gradient(145deg,#f7f4e9,#d9e7dc)}.top{font-size:18px;letter-spacing:4px;color:#315845;font-weight:700}.shape{height:310px;display:grid;place-items:center}.shape span{display:block;width:220px;height:220px;border-radius:${item.id === 3 ? '50%' : '24% 30% 26% 28%'};background:linear-gradient(130deg,#426653,#9cbaa0);box-shadow:35px 42px 40px #234a3540;transform:rotate(-12deg)}.bottom{border-top:2px solid #315845;padding-top:18px}.name{font:44px Georgia,serif;color:#193d2c;line-height:1.04}.sku{font:700 20px Arial,sans-serif;letter-spacing:2px;color:#315845;margin-top:12px}</style></head><body><div class="image"><div class="top">${esc(profile.nome.toUpperCase())} · TESTE SINTÉTICO</div><div class="shape"><span></span></div><div class="bottom"><div class="name">${esc(name)}</div><div class="sku">${esc(sku)}</div></div></div></body></html>`);
      const filename = `imagem-${item.id}.png`;
      await page.screenshot({ path: path.join(dir, filename) });
      outputs.push({ id: `I${item.id}`, file: filename, kind: 'fixture_sintetica', realProductPhoto: false, caption: item.label, sku: item.product?.sku || null, expected: item.expected });
    }
    await writeFile(path.join(dir, 'imagens.json'), JSON.stringify(outputs, null, 2));
    console.log(`${profile.nome}: ${outputs.length} imagens sintéticas para testar recepção`);
  }
  await page.close();
} finally { await browser.close(); }
