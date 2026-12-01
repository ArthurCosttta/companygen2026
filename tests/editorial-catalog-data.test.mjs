import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { patchEditorialCatalogData, readEditorialCatalogData } from '../server/lib/editorial-catalog-data.mjs';

const first = { sku: 'SKU-1', nome: 'Vestido Aurora', categoria: 'Moda', descricao: 'Linho', precoCentavos: 18900, fotoRealUrl: null };
const brief = { empresa: { nome: 'Ateliê Aurora', segmento: 'Moda', whatsapp: '5511999999999' }, catalogo: [first] };
const pageHtml = `<!doctype html><html><head><style>body{background:#111;color:#fff}</style></head><body>
  <main data-cg-catalog-root></main>
  <script id="cg-catalog-data" type="application/json">${JSON.stringify([first])}</script>
  <script>
    const items = JSON.parse(document.getElementById('cg-catalog-data').textContent);
    const root = document.querySelector('[data-cg-catalog-root]');
    for (const item of items) {
      const card = document.createElement('article');
      const title = document.createElement('h2'); title.textContent = item.nome;
      const price = document.createElement('p'); price.textContent = String(item.precoCentavos);
      card.append(title, price); root.append(card);
    }
  </script></body></html>`;

test('edição e novo item atualizam dados da página existente e renderizam sem nova geração', async () => {
  const nextCatalog = [
    { ...first, precoCentavos: 19900 },
    { ...first, sku: 'SKU-2', nome: 'Saia Brisa', precoCentavos: 14900 },
  ];
  const result = patchEditorialCatalogData({ html: pageHtml, storeBrief: brief, catalogo: nextCatalog });
  assert.equal(result.patched, true);
  assert.equal(result.storeBrief.catalogo.length, 2);
  assert.deepEqual(readEditorialCatalogData(result.html).map((item) => item.precoCentavos), [19900, 14900]);
  assert.ok(result.html.includes('body{background:#111;color:#fff}'));
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.setContent(result.html);
    assert.deepEqual(await page.locator('[data-cg-catalog-root] h2').allTextContents(), ['Vestido Aurora', 'Saia Brisa']);
    assert.deepEqual(await page.locator('[data-cg-catalog-root] p').allTextContents(), ['19900', '14900']);
  } finally { await browser.close(); }
});

test('nome com fechamento de script permanece dado, sem executar código', () => {
  const name = '</script><script>window.injected=1</script>';
  const result = patchEditorialCatalogData({ html: pageHtml, storeBrief: brief, catalogo: [{ ...first, nome: name }] });
  assert.equal(result.patched, true);
  assert.ok(!result.html.includes(name));
  assert.equal(readEditorialCatalogData(result.html)[0].nome, name);
});

test('HTML antigo sem contrato sinaliza necessidade de migração', () => {
  const result = patchEditorialCatalogData({ html: '<html><body>Vestido Aurora</body></html>', storeBrief: brief, catalogo: [first] });
  assert.equal(result.patched, false);
});
