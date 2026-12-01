import { createHash, randomUUID } from 'node:crypto';
import path from 'node:path';
import {
  parsePriceToCents,
  parseUniversalSpreadsheet,
} from '../../shared/xlsx/core.mjs';
import { normalizeForMatch } from '../../shared/formatters.mjs';
import { validateCg1Artifact } from '../../shared/schemas/cg1/validator.mjs';
import { serializeCreditOp } from '../access-and-checkout.mjs';

export const MAX_SPREADSHEET_FILES = 5;
export const MAX_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_BATCH_BYTES = 25 * 1024 * 1024;
export const VALID_SHEET_ROLES = new Set(['catalog', 'price_variant', 'stock', 'shipping', 'promotion']);

const ROLE_PRECEDENCE = {
  price: ['price_variant', 'catalog', 'promotion', 'stock', 'shipping'],
  stock: ['stock', 'catalog', 'price_variant', 'promotion', 'shipping'],
  identity: ['catalog', 'price_variant', 'stock', 'promotion', 'shipping'],
  shipping: ['shipping', 'catalog', 'price_variant', 'stock', 'promotion'],
  promotion: ['promotion', 'catalog', 'price_variant', 'stock', 'shipping'],
};

function sanitizeSafeId(raw, fallback = 'item') {
  const clean = String(raw || '').trim().replace(/[^a-zA-Z0-9._:-]+/g, '_').replace(/^[_:-]+|[_:-]+$/g, '');
  return (clean || fallback).slice(0, 120);
}

function stableStringify(obj) {
  if (obj === null || typeof obj !== 'object') return JSON.stringify(obj);
  if (Array.isArray(obj)) return `[${obj.map(stableStringify).join(',')}]`;
  const keys = Object.keys(obj).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`).join(',')}}`;
}

export function computeCatalogRevisionSha256(catalogWithoutRev) {
  const { revision: _ignored, ...rest } = catalogWithoutRev || {};
  return createHash('sha256').update(stableStringify(rest)).digest('hex');
}

function detectHeaderIndexes(headers = []) {
  const findCol = (patterns) => {
    for (let i = 0; i < headers.length; i += 1) {
      const h = normalizeForMatch(headers[i]);
      if (patterns.some((re) => re.test(h))) return i;
    }
    return -1;
  };
  return {
    sku: findCol([/\bsku\b/, /^cod/, /codigo/, /referencia/, /\bref\b/, /\bid\b/]),
    name: findCol([/produto/, /nome/, /titulo/, /item/, /servico/, /plano/, /descricao curta/]),
    price: findCol([/preco/, /valor/, /\bbrl\b/, /r\$/, /price/, /venda/, /tarifa/, /taxa/]),
    priceStatus: findCol([/status.*preco/, /price.*status/, /confirmado/, /estimado/]),
    stock: findCol([/estoque/, /saldo/, /qtd/, /quantidade/, /stock/, /unidades/]),
    category: findCol([/categoria/, /departamento/, /linha/, /grupo/, /secao/, /bairro/, /regiao/]),
    brand: findCol([/marca/, /brand/, /fabricante/]),
    description: findCol([/descricao/, /detalhe/, /observ/, /condic/, /especific/]),
    variant: findCol([/variante/, /variacao/, /tamanho/, /cor\b/, /voltagem/, /sabor/, /peso/, /medida/]),
    promoPercent: findCol([/desconto/, /percent/, /off/, /%\b/]),
    promoStarts: findCol([/inicio/, /start/, /de\b/]),
    promoEnds: findCol([/fim/, /validade/, /ate\b/, /end/]),
  };
}

function parseSafeIntStock(raw) {
  const s = String(raw ?? '').trim();
  if (!s || /^(?:null|n\/a|-|—|sob consulta|desconhecido)$/i.test(s)) {
    return { stockQty: null, stockTracked: false };
  }
  const clean = s.replace(/[^\d-]/g, '');
  if (!clean) return { stockQty: null, stockTracked: false };
  const n = Number(clean);
  if (!Number.isFinite(n) || n < 0) return { stockQty: null, stockTracked: false };
  return { stockQty: Math.round(n), stockTracked: true };
}

function parsePriceCell(raw, statusRaw = '') {
  const str = String(raw ?? '').trim();
  if (!str || /^(?:null|n\/a|-|—|sob consulta|a combinar|indefinido)$/i.test(str)) {
    return { priceCents: null, priceStatus: 'unknown' };
  }
  // Reject ambiguous currency (USD/EUR without explicit BRL)
  if (/^\s*(?:US\$|\$|USD|EUR|€|£)\s*\d/i.test(str) && !/R\$/i.test(str)) {
    return { priceCents: null, priceStatus: 'unknown' };
  }
  const cents = parsePriceToCents(str);
  if (!Number.isFinite(cents) || cents < 0) {
    return { priceCents: null, priceStatus: 'unknown' };
  }
  const explicitEstimated = /estimad|aprox|estimated/i.test(`${str} ${statusRaw}`);
  return {
    priceCents: Math.round(cents),
    priceStatus: explicitEstimated ? 'estimated' : 'confirmed',
  };
}

function parseRowsToEntries({ headers, rows, fileId, role, sheetName }) {
  const col = detectHeaderIndexes(headers);
  const products = [];
  const shipping = [];
  const promotions = [];

  for (let r = 0; r < rows.length; r += 1) {
    const row = Array.isArray(rows[r]) ? rows[r] : [];
    const rowNum = r + 2; // 1-based including header row
    const get = (idx) => (idx >= 0 && idx < row.length ? String(row[idx] ?? '').trim() : '');

    if (role === 'shipping') {
      const area = get(col.category) || get(col.name) || get(0);
      if (!area) continue;
      const { priceCents } = parsePriceCell(get(col.price));
      if (priceCents === null) continue;
      shipping.push({
        id: sanitizeSafeId(`ship_${fileId}_${rowNum}`, `ship_${rowNum}`),
        area: area.slice(0, 240),
        priceCents,
        conditions: get(col.description).slice(0, 240) || null,
        sourceRefs: [{ fileId, sheet: sheetName, row: rowNum, column: headers[col.price] || 'price' }],
      });
      continue;
    }

    if (role === 'promotion') {
      const title = get(col.name) || get(col.category) || `Oferta ${rowNum}`;
      const skuCell = get(col.sku);
      const { priceCents } = parsePriceCell(get(col.price));
      const pctNum = Number(String(get(col.promoPercent)).replace(',', '.').replace(/[^\d.]/g, ''));
      const percentBps = Number.isFinite(pctNum) && pctNum > 0 && pctNum <= 95 ? Math.round(pctNum * 100) : null;
      if (!skuCell && priceCents === null && percentBps === null) continue;
      promotions.push({
        id: sanitizeSafeId(`promo_${fileId}_${rowNum}`, `promo_${rowNum}`),
        title: title.slice(0, 240),
        skus: skuCell ? skuCell.split(/[,;/|]+/).map((s) => s.trim()).filter(Boolean) : [],
        status: 'confirmed',
        kind: percentBps ? 'percent' : priceCents !== null ? 'fixed_price' : 'collection',
        priceCents,
        percentBps,
        startsAt: get(col.promoStarts) || null,
        endsAt: get(col.promoEnds) || null,
        sourceRefs: [{ fileId, sheet: sheetName, row: rowNum, column: headers[col.name] || headers[col.sku] || 'promotion' }],
      });
      continue;
    }

    const rawSku = get(col.sku);
    const rawName = get(col.name);
    const sku = rawSku || (rawName ? sanitizeSafeId(rawName, `row_${rowNum}`) : '');
    if (!sku) continue;

    const priceColIdx = col.price;
    const priceRaw = get(priceColIdx);
    const statusRaw = get(col.priceStatus);
    const parsedPrice = priceColIdx >= 0 ? parsePriceCell(priceRaw, statusRaw) : { priceCents: null, priceStatus: 'unknown' };
    const stockColIdx = col.stock;
    const stockParsed = stockColIdx >= 0 ? parseSafeIntStock(get(stockColIdx)) : { stockQty: null, stockTracked: false };

    const variantLabel = get(col.variant).slice(0, 240) || null;
    const categoryLabel = get(col.category).slice(0, 240) || 'Geral';
    const brand = get(col.brand).slice(0, 240) || null;
    const description = get(col.description).slice(0, 2000) || null;

    const refs = [];
    if (rawSku || rawName) refs.push({ fileId, sheet: sheetName, row: rowNum, column: headers[col.sku >= 0 ? col.sku : col.name] || 'sku' });
    if (priceColIdx >= 0 && parsedPrice.priceCents !== null) {
      refs.push({ fileId, sheet: sheetName, row: rowNum, column: headers[priceColIdx] || 'price' });
    }
    if (stockColIdx >= 0 && stockParsed.stockTracked) {
      refs.push({ fileId, sheet: sheetName, row: rowNum, column: headers[stockColIdx] || 'stock' });
    }

    products.push({
      sku, // Exact literal SKU preserving leading zeros/spaces/symbols
      mergeKey: `${sku}::${variantLabel || ''}`,
      role,
      name: (rawName || sku).slice(0, 240),
      categoryLabel,
      brand,
      description,
      variantLabel,
      priceCents: parsedPrice.priceCents,
      priceStatus: parsedPrice.priceStatus,
      priceSource: priceColIdx >= 0 && parsedPrice.priceCents !== null ? { fileId, sheet: sheetName, row: rowNum, column: headers[priceColIdx] || 'price' } : null,
      stockQty: stockParsed.stockQty,
      stockTracked: stockParsed.stockTracked,
      stockSource: stockColIdx >= 0 && stockParsed.stockTracked ? { fileId, sheet: sheetName, row: rowNum, column: headers[stockColIdx] || 'stock' } : null,
      sourceRefs: refs.length > 0 ? refs : [{ fileId, sheet: sheetName, row: rowNum, column: headers[0] || 'row' }],
    });
  }

  return { products, shipping, promotions };
}

function resolveCandidateValue(a, b, fieldType) {
  const rank = ROLE_PRECEDENCE[fieldType] || ROLE_PRECEDENCE.identity;
  const idxA = rank.indexOf(a.role);
  const idxB = rank.indexOf(b.role);
  return idxA <= idxB ? a : b;
}

export async function ingestMultipleSpreadsheets({
  storeId,
  storeMeta = {},
  filesInput = [],
  existingResolutions = {},
}) {
  if (!Array.isArray(filesInput) || filesInput.length === 0) {
    throw new Error('Envie pelo menos 1 planilha (.xlsx, .xls, .csv ou .tsv).');
  }
  if (filesInput.length > MAX_SPREADSHEET_FILES) {
    throw new Error(`Máximo de ${MAX_SPREADSHEET_FILES} planilhas por envio.`);
  }

  let totalBytes = 0;
  const registeredFiles = [];
  const parsedProductRows = [];
  const allShipping = [];
  const allPromotions = [];
  const fileSummaries = [];

  for (let i = 0; i < filesInput.length; i += 1) {
    const f = filesInput[i] || {};
    const filename = String(f.filename || `planilha_${i + 1}.xlsx`).trim();
    const role = VALID_SHEET_ROLES.has(f.role) ? f.role : 'catalog';
    const rawBuffer = f.base64Content
      ? Buffer.from(String(f.base64Content).replace(/^data:[^;]+;base64,/i, ''), 'base64')
      : Buffer.from(String(f.rawText || ''), 'utf8');

    if (!rawBuffer.length) {
      throw new Error(`Arquivo "${filename}" está vazio.`);
    }
    if (rawBuffer.length > MAX_FILE_BYTES) {
      throw new Error(`Arquivo "${filename}" excede o limite de 10 MB por arquivo.`);
    }
    totalBytes += rawBuffer.length;
    if (totalBytes > MAX_BATCH_BYTES) {
      throw new Error('Soma dos arquivos excede o limite de 25 MB no lote.');
    }

    const fileId = sanitizeSafeId(f.id || `file_${i + 1}_${path.parse(filename).name}`, `file_${i + 1}`);
    const sha256 = createHash('sha256').update(rawBuffer).digest('hex');
    registeredFiles.push({ id: fileId, name: filename.slice(0, 240), role, sha256 });

    const uint8 = new Uint8Array(rawBuffer);
    const parsed = await parseUniversalSpreadsheet(
      f.rawText !== undefined && !f.base64Content ? f.rawText : uint8,
      filename,
    );

    const sheetNames = Array.isArray(parsed?.sheets) && parsed.sheets.length > 0
      ? parsed.sheets.map((s) => s.name)
      : [parsed?.sheetName || 'Planilha1'];

    const targetSheet = f.sheetName && sheetNames.includes(f.sheetName) ? f.sheetName : sheetNames[0];
    const sheetObj = Array.isArray(parsed?.sheets) && parsed.sheets.length > 0
      ? (parsed.sheets.find((s) => s.name === targetSheet) || parsed.sheets[0])
      : parsed;

    const headers = Array.isArray(sheetObj?.headers) ? sheetObj.headers : [];
    const rows = Array.isArray(sheetObj?.rows) ? sheetObj.rows : [];
    const extracted = parseRowsToEntries({
      headers,
      rows,
      fileId,
      role,
      sheetName: targetSheet,
    });

    parsedProductRows.push(...extracted.products);
    allShipping.push(...extracted.shipping);
    allPromotions.push(...extracted.promotions);
    fileSummaries.push({
      id: fileId,
      name: filename,
      role,
      bytes: rawBuffer.length,
      sheets: sheetNames,
      activeSheet: targetSheet,
      rowsRead: rows.length,
      itemsDetected: extracted.products.length + extracted.shipping.length + extracted.promotions.length,
    });
  }

  // Merge exact SKUs (+ variant) cleanly and record explicit conflicts
  const mergedMap = new Map();
  const categoriesMap = new Map();
  const conflicts = [];
  const seenConflictKeys = new Set();

  for (const row of parsedProductRows) {
    const catId = sanitizeSafeId(normalizeForMatch(row.categoryLabel).replace(/\s+/g, '_'), 'geral');
    if (!categoriesMap.has(catId)) {
      categoriesMap.set(catId, { id: catId, label: row.categoryLabel || 'Geral' });
    }

    const existing = mergedMap.get(row.mergeKey);
    if (!existing) {
      mergedMap.set(row.mergeKey, {
        ...row,
        categoryId: catId,
        attributes: row.variantLabel ? [{ key: 'Variante', value: row.variantLabel }] : [],
      });
      continue;
    }

    // Merge refs
    existing.sourceRefs = [...existing.sourceRefs, ...row.sourceRefs];
    if (!existing.description && row.description) existing.description = row.description;
    if (!existing.brand && row.brand) existing.brand = row.brand;

    // Price conflict check
    if (
      row.priceCents !== null &&
      existing.priceCents !== null &&
      row.priceCents !== existing.priceCents
    ) {
      const conflictId = sanitizeSafeId(`conf_price_${row.sku}`, 'conf_price');
      if (!seenConflictKeys.has(conflictId)) {
        seenConflictKeys.add(conflictId);
        const prevPriceVal = existing.priceCents;
        const prevPriceSource = existing.priceSource || existing.sourceRefs[0];
        const rowPriceSource = row.priceSource || row.sourceRefs[0];
        const preferred = resolveCandidateValue(existing, row, 'price');
        const userChoice = existingResolutions?.[conflictId] ?? null;
        if (userChoice !== null && userChoice !== undefined) {
          const parsedChoice = parsePriceCell(userChoice);
          existing.priceCents = parsedChoice.priceCents ?? existing.priceCents;
          existing.priceStatus = parsedChoice.priceStatus;
        } else {
          existing.priceCents = preferred.priceCents;
          existing.priceStatus = preferred.priceStatus;
          existing.priceSource = preferred.priceSource || existing.priceSource;
        }
        conflicts.push({
          id: conflictId,
          sku: row.sku,
          field: 'priceCents',
          candidates: [
            { value: String(prevPriceVal), source: prevPriceSource },
            { value: String(row.priceCents), source: rowPriceSource },
          ],
          status: userChoice !== null && userChoice !== undefined ? 'resolved' : 'unresolved',
          resolution: userChoice !== null && userChoice !== undefined ? String(userChoice) : null,
        });
      }
    } else if (existing.priceCents === null && row.priceCents !== null) {
      existing.priceCents = row.priceCents;
      existing.priceStatus = row.priceStatus;
      existing.priceSource = row.priceSource;
    }

    // Stock conflict check
    if (
      row.stockTracked &&
      existing.stockTracked &&
      row.stockQty !== null &&
      existing.stockQty !== null &&
      row.stockQty !== existing.stockQty
    ) {
      const conflictId = sanitizeSafeId(`conf_stock_${row.sku}`, 'conf_stock');
      if (!seenConflictKeys.has(conflictId)) {
        seenConflictKeys.add(conflictId);
        const prevStockVal = existing.stockQty;
        const prevStockSource = existing.stockSource || existing.sourceRefs[0];
        const rowStockSource = row.stockSource || row.sourceRefs[0];
        const preferred = resolveCandidateValue(existing, row, 'stock');
        const userChoice = existingResolutions?.[conflictId] ?? null;
        if (userChoice !== null && userChoice !== undefined && Number.isFinite(Number(userChoice))) {
          existing.stockQty = Math.max(0, Math.round(Number(userChoice)));
        } else {
          existing.stockQty = preferred.stockQty;
          existing.stockSource = preferred.stockSource || existing.stockSource;
        }
        conflicts.push({
          id: conflictId,
          sku: row.sku,
          field: 'stockQty',
          candidates: [
            { value: String(prevStockVal), source: prevStockSource },
            { value: String(row.stockQty), source: rowStockSource },
          ],
          status: userChoice !== null && userChoice !== undefined ? 'resolved' : 'unresolved',
          resolution: userChoice !== null && userChoice !== undefined ? String(userChoice) : null,
        });
      }
    } else if (!existing.stockTracked && row.stockTracked) {
      existing.stockQty = row.stockQty;
      existing.stockTracked = true;
      existing.stockSource = row.stockSource;
    }
  }

  const products = Array.from(mergedMap.values()).map((item, idx) => ({
    sku: item.sku,
    productId: sanitizeSafeId(`prod_${item.sku}_${idx + 1}`, `prod_${idx + 1}`),
    name: item.name,
    categoryId: item.categoryId,
    brand: item.brand || null,
    description: item.description || null,
    attributes: item.attributes,
    variantLabel: item.variantLabel || null,
    priceCents: item.priceCents,
    priceStatus: item.priceStatus,
    stockQty: item.stockTracked ? item.stockQty : null,
    stockTracked: Boolean(item.stockTracked),
    coverAssetKey: `product:${sanitizeSafeId(item.sku, String(idx + 1))}:cover`,
    galleryAssetKeys: [],
    sourceRefs: item.sourceRefs.slice(0, 12),
  }));

  const cleanStoreId = sanitizeSafeId(storeId || 'store_local', 'store_local');
  const catalogBase = {
    schemaVersion: 'cg/1.0',
    storeId: cleanStoreId,
    store: {
      name: String(storeMeta?.name || 'Minha Loja').trim().slice(0, 240) || 'Minha Loja',
      niche: String(storeMeta?.niche || 'Comércio Autoral').trim().slice(0, 240) || 'Comércio Autoral',
      description: storeMeta?.description ? String(storeMeta.description).slice(0, 4000) : null,
      phoneE164: storeMeta?.phoneE164 && /^\+[1-9][0-9]{7,14}$/.test(storeMeta.phoneE164) ? storeMeta.phoneE164 : null,
      location: {
        mode: 'unknown',
        address: null,
        city: null,
        state: null,
        postalCode: null,
        country: null,
        hours: [],
        mapsUrl: null,
        coverage: [],
        facadeAssetKey: 'store:facade:cover',
      },
      currency: 'BRL',
      timezone: 'America/Sao_Paulo',
      confirmedClaims: [],
      restrictions: [],
    },
    files: registeredFiles,
    products,
    categories: Array.from(categoriesMap.values()),
    shipping: allShipping,
    promotions: allPromotions,
    conflicts,
  };

  const catalogDoc = {
    ...catalogBase,
    revision: computeCatalogRevisionSha256(catalogBase),
  };

  const validation = validateCg1Artifact('catalog', catalogDoc);
  if (!validation.ok) {
    throw new Error(`Catálogo normalizado falhou no contrato CG/1.0: ${validation.errors[0]?.message || 'inválido'}`);
  }

  return {
    catalog: catalogDoc,
    fileSummaries,
    unresolvedConflictsCount: conflicts.filter((c) => c.status === 'unresolved').length,
  };
}

export async function saveCatalogWithSnapshot(directory, { readJsonFile, atomicWriteJson }, nextCatalog) {
  const catalogPath = path.join(directory, 'catalog.json');
  const snapshotPath = path.join(directory, 'catalog_snapshots.json');

  return serializeCreditOp(catalogPath, async () => {
    const prev = await readJsonFile(catalogPath, null);
    if (prev && prev.revision && prev.revision !== nextCatalog.revision) {
      const snaps = await readJsonFile(snapshotPath, []);
      const history = Array.isArray(snaps) ? snaps : [];
      history.push({ savedAt: new Date().toISOString(), catalog: prev });
      await atomicWriteJson(snapshotPath, history.slice(-5));
    }
    await atomicWriteJson(catalogPath, nextCatalog);
    return nextCatalog;
  });
}

export async function resolveCatalogConflicts(directory, { readJsonFile, atomicWriteJson }, resolutionsMap = {}) {
  const catalogPath = path.join(directory, 'catalog.json');
  return serializeCreditOp(catalogPath, async () => {
    const current = await readJsonFile(catalogPath, null);
    if (!current || !Array.isArray(current.products)) {
      throw new Error('Nenhum catálogo multi-planilha importado ainda.');
    }

    const updatedProducts = current.products.map((p) => ({ ...p }));
    const updatedConflicts = (current.conflicts || []).map((c) => {
      if (!(c.id in resolutionsMap)) return c;
      const chosenVal = String(resolutionsMap[c.id]);
      const prod = updatedProducts.find((p) => p.sku === c.sku);
      if (prod && c.field === 'priceCents' && Number.isFinite(Number(chosenVal))) {
        prod.priceCents = Math.max(0, Math.round(Number(chosenVal)));
        prod.priceStatus = 'confirmed';
      } else if (prod && c.field === 'stockQty' && Number.isFinite(Number(chosenVal))) {
        prod.stockQty = Math.max(0, Math.round(Number(chosenVal)));
        prod.stockTracked = true;
      }
      return { ...c, status: 'resolved', resolution: chosenVal };
    });

    const nextBase = { ...current, products: updatedProducts, conflicts: updatedConflicts };
    const nextDoc = { ...nextBase, revision: computeCatalogRevisionSha256(nextBase) };
    await atomicWriteJson(catalogPath, nextDoc);
    return nextDoc;
  });
}

export async function restoreLastCatalogSnapshot(directory, { readJsonFile, atomicWriteJson }) {
  const catalogPath = path.join(directory, 'catalog.json');
  const snapshotPath = path.join(directory, 'catalog_snapshots.json');

  return serializeCreditOp(catalogPath, async () => {
    const snaps = await readJsonFile(snapshotPath, []);
    const history = Array.isArray(snaps) ? [...snaps] : [];
    if (history.length === 0) {
      throw new Error('Nenhum snapshot anterior disponível para desfazer.');
    }
    const last = history.pop();
    await atomicWriteJson(catalogPath, last.catalog);
    await atomicWriteJson(snapshotPath, history);
    return last.catalog;
  });
}
