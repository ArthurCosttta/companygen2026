import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { buildXlsxUint8Array } from '../../shared/xlsx/core.mjs';
import { validateCg1Artifact } from '../../shared/schemas/cg1/validator.mjs';
import {
  ingestMultipleSpreadsheets,
  resolveCatalogConflicts,
  restoreLastCatalogSnapshot,
  saveCatalogWithSnapshot,
} from '../../server/stores/catalog-store.mjs';
import { enrichCatalogInBatches } from '../../server/catalog-batch-enricher.mjs';

async function jsonIo() {
  const { readFile, writeFile } = await import('node:fs/promises');
  return {
    readJsonFile: async (p, fallback) => {
      try {
        return JSON.parse(await readFile(p, 'utf8'));
      } catch {
        return fallback;
      }
    },
    atomicWriteJson: async (p, data) => {
      await writeFile(p, JSON.stringify(data, null, 2), 'utf8');
    },
  };
}

test('Onda 2: ingests multiple spreadsheets (up to 5), preserves leading-zero SKU, surfaces conflicts & supports undo', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'cg-onda2-cat-'));
  const io = await jsonIo();
  try {
    const file1 = await buildXlsxUint8Array([
      {
        name: 'Catalogo',
        headers: ['SKU', 'Produto', 'Categoria', 'Preco', 'Estoque'],
        rows: [
          ['0042', 'Vela Lavanda 220g', 'Aromas', '49,90', 30],
          ['0091', 'Difusor 250ml', 'Aromas', '119,00', 12],
        ],
      },
    ]);
    const file2 = await buildXlsxUint8Array([
      {
        name: 'Precos_V2',
        headers: ['SKU', 'Produto', 'Preco', 'Estoque'],
        rows: [
          ['0042', 'Vela Lavanda 220g', '44,90', 25],
        ],
      },
    ]);
    const file3 = await buildXlsxUint8Array([
      {
        name: 'Frete',
        headers: ['Regiao', 'Taxa'],
        rows: [['Centro SP', '15,00']],
      },
    ]);

    const res = await ingestMultipleSpreadsheets({
      storeId: 'store_onda2',
      storeMeta: { name: 'Atelier Lume', niche: 'Aromas' },
      filesInput: [
        { filename: 'catalogo.xlsx', role: 'catalog', base64Content: Buffer.from(file1).toString('base64') },
        { filename: 'precos.xlsx', role: 'price_variant', base64Content: Buffer.from(file2).toString('base64') },
        { filename: 'frete.xlsx', role: 'shipping', base64Content: Buffer.from(file3).toString('base64') },
      ],
    });

    assert.equal(validateCg1Artifact('catalog', res.catalog).ok, true);
    assert.equal(res.catalog.products[0].sku, '0042');
    assert.equal(res.catalog.shipping.length, 1);
    assert.equal(res.catalog.shipping[0].priceCents, 1500);
    assert.ok(res.unresolvedConflictsCount >= 1);

    await saveCatalogWithSnapshot(dir, io, res.catalog);
    const secondUpload = await ingestMultipleSpreadsheets({
      storeId: 'store_onda2',
      filesInput: [{ filename: 'catalogo_v2.xlsx', role: 'catalog', base64Content: Buffer.from(file1).toString('base64') }],
    });
    await saveCatalogWithSnapshot(dir, io, secondUpload.catalog);

    const restored = await restoreLastCatalogSnapshot(dir, io);
    assert.equal(restored.revision, res.catalog.revision);

    const conflict = res.catalog.conflicts[0];
    const resolved = await resolveCatalogConflicts(dir, io, { [conflict.id]: '4990' });
    assert.equal(resolved.conflicts.find((c) => c.id === conflict.id)?.status, 'resolved');
    assert.equal(resolved.products.find((p) => p.sku === '0042')?.priceCents, 4990);

    await assert.rejects(
      () => ingestMultipleSpreadsheets({
        storeId: 'store_onda2',
        filesInput: Array.from({ length: 6 }, (_, i) => ({
          filename: `p_${i}.csv`,
          role: 'catalog',
          rawText: 'SKU,Produto,Preco\nSKU1,Item,10,00',
        })),
      }),
      /Máximo de 5 planilhas/,
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('Onda 2: catalog-batch-enricher guarantees 100% SKU coverage across multiple batches and validates CG/1.0 schema', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'cg-onda2-enrich-'));
  const io = await jsonIo();
  try {
    const rows = Array.from({ length: 16 }, (_, i) => [
      `SKU-${String(i + 1).padStart(3, '0')}`,
      `Produto Teste ${i + 1}`,
      'Linha Teste',
      `${(i + 1) * 10},00`,
      5,
    ]);
    const sheetBytes = await buildXlsxUint8Array([
      { name: 'Full', headers: ['SKU', 'Produto', 'Categoria', 'Preco', 'Estoque'], rows },
    ]);
    const ing = await ingestMultipleSpreadsheets({
      storeId: 'store_batch',
      storeMeta: { name: 'Loja 16 Itens', niche: 'Geral' },
      filesInput: [{ filename: 'full.xlsx', role: 'catalog', base64Content: Buffer.from(sheetBytes).toString('base64') }],
    });

    const out = await enrichCatalogInBatches({
      catalogDoc: ing.catalog,
      directory: dir,
      ...io,
      skipGlm: true,
    });

    assert.equal(out.ok, true);
    assert.equal(out.totalProducts, 16);
    assert.equal(out.processedCount, 16);
    assert.equal(out.coveragePercent, 100);
    assert.equal(out.totalBatches, 2);
    assert.equal(validateCg1Artifact('catalog-enrichment', out.enriched).ok, true);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
