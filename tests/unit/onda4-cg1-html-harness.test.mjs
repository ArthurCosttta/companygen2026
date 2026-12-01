import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { mkdtemp, rm } from 'node:fs/promises';
import { clampSurfaceToLightOnly, relativeLuminanceHex } from '../../shared/color-math.mjs';
import { validateCg1Artifact } from '../../shared/schemas/cg1/validator.mjs';
import { sanitizeHtmlAst } from '../../server/storefront/cg-html-harness.mjs';
import {
  compileCg1Storefront,
  applyCg1InspectorDelta,
  generateImageForSlot,
} from '../../server/storefront/cg1-compiler-routes.mjs';
import { compileGlmV4DesignSystem } from '../../server/storefront/cg-v4-engine.mjs';

test('clampSurfaceToLightOnly enforces relative luminance >= 0.75', () => {
  const clamped = clampSurfaceToLightOnly('#111827');
  assert.ok(relativeLuminanceHex(clamped) >= 0.75, `expected luminance >= 0.75, got ${relativeLuminanceHex(clamped)}`);
  assert.equal(clampSurfaceToLightOnly('#FFFFFF'), '#FFFFFF');
});

test('sanitizeHtmlAst strips scripts, iframes, event handlers, and javascript URIs', () => {
  const dirty = '<div onclick="alert(1)"><a href="javascript:evil()">ok</a><script>eval("x")</script><iframe src="http://x"></iframe><span>Safe</span></div>';
  const clean = sanitizeHtmlAst(dirty);
  assert.doesNotMatch(clean, /<script/i);
  assert.doesNotMatch(clean, /<iframe/i);
  assert.doesNotMatch(clean, /onclick=/i);
  assert.doesNotMatch(clean, /javascript:/i);
  assert.match(clean, /<span>Safe<\/span>/);
});

test('compileCg1Storefront generates valid manifest, post-HTML image briefs, and strips editor controls in public mode', async () => {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), 'cg1-onda4-'));
  try {
    const profile = {
      business: { name: 'Botica Solar', segment: 'Perfumaria Natural' },
      whatsapp: { phoneE164: '+5511988887777' },
      catalog: {
        products: [
          { sku: '0015', name: 'Óleo de Lavanda 30ml', category: 'oleos', priceCents: 6490 },
          { sku: '0022', name: 'Vela Botânica Cedro', category: 'velas', priceCents: null },
        ],
      },
    };

    const atomicWriteJson = async (file, data) => {
      const { writeFile } = await import('node:fs/promises');
      await writeFile(file, JSON.stringify(data, null, 2), 'utf8');
    };

    const res = await compileCg1Storefront({
      storeId: 'store_botica',
      profile,
      skipGlm: true,
      directory: tmpDir,
      atomicWriteJson,
    });

    assert.equal(res.ok, true);
    assert.equal(validateCg1Artifact('manifest', res.manifest).ok, true);
    assert.equal(validateCg1Artifact('image-briefs', res.imageBriefs).ok, true);

    // Editor HTML has data-slot actions, Public HTML strips them and only includes authorized pages
    assert.match(res.stateDoc.htmlEditor, /data-slot-action="generate"/);
    assert.doesNotMatch(res.stateDoc.htmlPublic, /data-slot-action="generate"/);
    assert.match(res.stateDoc.htmlPublic, /data-catalog-grid/);
    assert.match(res.stateDoc.htmlPublic, /R\$ 64,90/);
    assert.match(res.stateDoc.htmlPublic, /Sob consulta/);
    assert.match(res.stateDoc.htmlPublic, /https:\/\/wa\.me\//);

    // Image briefs are on_demand_slot by default
    assert.ok(res.imageBriefs.briefs.length >= 2);
    assert.equal(res.imageBriefs.briefs.every((b) => b.executionMode === 'on_demand_slot'), true);

    // Stale baseRevision triggers 409 conflict
    const staleRes = await applyCg1InspectorDelta({
      stateDoc: res.stateDoc,
      deltaCandidate: {
        schemaVersion: 'cg/1.0',
        storeId: 'store_botica',
        baseRevision: '0'.repeat(64),
        pageId: 'home',
        sectionId: 'home_hero',
        status: 'ready',
        question: null,
        ops: [{ op: 'set_text', target: 'hero_title_home', text: 'Novo Título' }],
      },
    });
    assert.equal(staleRes.ok, false);
    assert.equal(staleRes.status, 409);

    // Valid delta updates headline cleanly without removing catalog grid
    const validDelta = await applyCg1InspectorDelta({
      stateDoc: res.stateDoc,
      deltaCandidate: {
        schemaVersion: 'cg/1.0',
        storeId: 'store_botica',
        baseRevision: res.stateDoc.baseRevision,
        pageId: 'home',
        sectionId: 'home_hero',
        status: 'ready',
        question: null,
        ops: [{ op: 'set_text', target: 'hero_title_home', text: 'Essências Reais para Sua Casa' }],
      },
      profile,
      directory: tmpDir,
      atomicWriteJson,
    });
    assert.equal(validDelta.ok, true);
    assert.match(validDelta.stateDoc.htmlPublic, /Essências Reais para Sua Casa/);
    assert.match(validDelta.stateDoc.htmlPublic, /Óleo de Lavanda 30ml/);

    // Clicking generate-slot fills image URL for only that slot
    const firstSlotId = res.stateDoc.slots[0].placementId;
    const imgOut = await generateImageForSlot({
      placementId: firstSlotId,
      imageBriefs: res.imageBriefs,
      stateDoc: validDelta.stateDoc,
      profile,
      directory: tmpDir,
      atomicWriteJson,
    });
    assert.equal(imgOut.ok, true);
    assert.ok(imgOut.stateDoc.slotAssetUrls[firstSlotId].startsWith('data:image/'));
  } finally {
    await rm(tmpDir, { recursive: true, force: true });
  }
});

test('compileGlmV4DesignSystem renders 5 pages (Home + 4 extraPages) with hash routing and zero upload controls in public mode', () => {
  const out = compileGlmV4DesignSystem({
    storeId: 'store_botica_v4',
    storeName: 'Botânica & Velas Artesanais',
    storeNiche: 'Velas & Aromas',
    storePhoneE164: '+5531999990000',
    catalogProducts: [
      { sku: 'VEL-01', name: 'Vela Lavanda 220g', categoryId: 'Velas', priceCents: 5890 },
      { sku: 'DIF-01', name: 'Difusor Alecrim 250ml', categoryId: 'Difusores', priceCents: 7490 },
      { sku: 'KIT-01', name: 'Kit Ritual Completo', categoryId: 'Kits', priceCents: 13990 },
    ],
    artSpec: {
      extraPages: [
        { id: 'presentes', label: 'Presentes', headline: 'Kits para presentear', highlightSkus: ['KIT-01'] },
        { id: 'rituais', label: 'Rituais', headline: 'Rituais da Casa', filterCategory: 'Velas' },
        { id: 'guia-aromas', label: 'Guia de Aromas', headline: 'Notas e blends', filterCategory: 'Difusores' },
        { id: 'atendimento', label: 'Retirada', headline: 'Retirada na Savassi' },
      ],
    },
    mode: 'public',
  });

  assert.equal(out.ok, true);
  assert.equal(out.renderedPagesCount, 5);
  assert.match(out.html, /data-page-view="home"/);
  assert.match(out.html, /data-page-view="presentes"/);
  assert.match(out.html, /data-page-view="rituais"/);
  assert.match(out.html, /data-page-view="guia-aromas"/);
  assert.match(out.html, /data-page-view="atendimento"/);
  assert.match(out.html, /href="#\/page\/presentes"/);
  assert.match(out.html, /data-cg-sacola/);
  assert.doesNotMatch(out.html, /data-slot-action|class="slot-actions"|Subir foto|cg-local-slot-file/i);
});

test('compileGlmV4DesignSystem renders spreadsheet product imageUrl directly without manual slot upload', () => {
  const out = compileGlmV4DesignSystem({
    storeId: 'store_alexandre',
    storeName: 'Alexandre Variedades',
    storeNiche: 'Utilidades',
    catalogProducts: [
      {
        sku: 'GAR-500',
        name: 'Garrafa Térmica Inox 500ml',
        categoryId: 'Cozinha',
        priceCents: 4990,
        imageUrl: 'https://cdn.example.com/produtos/garrafa-inox.jpg',
      },
    ],
    mode: 'public',
  });

  assert.equal(out.ok, true);
  assert.match(out.html, /class="asset[^"]*has-image"/);
  assert.match(out.html, /<img src="https:\/\/cdn\.example\.com\/produtos\/garrafa-inox\.jpg"/);
});
