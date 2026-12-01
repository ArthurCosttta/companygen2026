import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { readFile } from 'node:fs/promises';
import {
  sanitizePublicStorefrontHtml,
  resolveExportIndexHtml,
} from '../../shared/storefront-public-export.mjs';

test('sanitizePublicStorefrontHtml strips .slot-actions, data-slot-action, #cg-local-slot-file, and editor mode markers', () => {
  const dirtyHtml = `<!doctype html>
<html>
<body class="light editor-mode" data-editor-mode="true">
  <main>
    <div class="slot-frame">
      <img src="https://example.com/vela.jpg" alt="Vela" />
      <div class="slot-actions">
        <button type="button" data-slot-action="upload" data-slot-id="hero-1">Subir foto</button>
        <button type="button" data-slot-action="generate" data-slot-id="hero-1">Regenerar</button>
      </div>
    </div>
    <input id="cg-local-slot-file" type="file" accept="image/*" hidden />
  </main>
</body>
</html>`;

  const clean = sanitizePublicStorefrontHtml(dirtyHtml);
  assert.doesNotMatch(clean, /class="slot-actions"/i);
  assert.doesNotMatch(clean, /data-slot-action/i);
  assert.doesNotMatch(clean, /cg-local-slot-file/i);
  assert.doesNotMatch(clean, /Subir foto/i);
  assert.doesNotMatch(clean, /data-editor-mode="true"/i);
  assert.match(clean, /<img src="https:\/\/example\.com\/vela\.jpg" alt="Vela" \/>/);

  const resolved = resolveExportIndexHtml({
    publicHtml: dirtyHtml,
    fallbackHtml: '<html><body>Fallback legado</body></html>',
  });
  assert.equal(resolved.usedPublicCg1, true);
  assert.doesNotMatch(resolved.indexHtml, /data-slot-action|slot-actions|Subir foto|cg-local-slot-file/i);
  assert.doesNotMatch(resolved.indexHtml, /Fallback legado/);

  const fallbackResolved = resolveExportIndexHtml({
    publicHtml: null,
    fallbackHtml: '<html><body>Fallback legado</body></html>',
  });
  assert.equal(fallbackResolved.usedPublicCg1, false);
  assert.match(fallbackResolved.indexHtml, /Fallback legado/);
});

test('storefront-zip-builder uses public CG1 html as root index.html instead of only vitrine-publica.html', async () => {
  const src = await readFile(
    path.resolve(process.cwd(), 'src/components/views/storefront/storefront-zip-builder.ts'),
    'utf8',
  );
  assert.match(src, /resolveExportIndexHtml\s*\(/);
  assert.match(src, /zip\.file\(\s*'index\.html'\s*,\s*(indexHtml|sanitizePublicStorefrontHtml\(cg1Data\.htmlPublic\))/);
  assert.match(src, /zip\.file\('whatsapp-pack\.json'/);
  assert.match(src, /Object\.entries\(stateDoc\.extraPages/);
  assert.doesNotMatch(src, /authenticatedFetch\('\/api\/store-molde\/state'/);
  assert.doesNotMatch(src, /ensureFormulaV9|Fallback para gerador in-memory/);
});
