import path from 'node:path';
import { buildXlsxUint8Array, parseUniversalSpreadsheet, parsePriceToCents, parseSpreadsheetPriceToCents } from '../shared/xlsx/core.mjs';
import { formatBRL, normalizeForMatch as normalizeHeaderKey } from '../shared/formatters.mjs';
import { buildDefaultMensagemMoldeServer } from './sync-engine.mjs';
import { callGlm53Json } from './storefront-molde-fs.mjs';
import { normalizeSpreadsheetItemType } from '../shared/formula-ir/composer-schema.mjs';
import {
  buildRecommendedPagesForProfile,
  classifyBusinessArchetype,
  extractSpreadsheetSignals,
} from '../shared/formula-ir/spreadsheet-intelligence.mjs';

function inferItemTypeForSpreadsheetRow({
  rawType = '',
  name = '',
  category = '',
  description = '',
  defaultBusinessModel = 'produtos',
  sourceHint = '',
}) {
  return normalizeSpreadsheetItemType({
    rawType,
    name,
    category,
    description,
    defaultBusinessModel,
    sourceHint,
  });
}
export { buildXlsxUint8Array, parseUniversalSpreadsheet, parsePriceToCents };

function fuzzyMatchCatalogColumns(headers) {
  const normalized = headers.map(normalizeHeaderKey);
  const findCol = patterns => {
    for (const pattern of patterns) {
      const idx = normalized.findIndex(h => pattern.test(h));
      if (idx >= 0) return headers[idx];
    }
    return null;
  };

  return {
    nameCol: findCol([
      /\b(nome\s*(?:do\s*)?produto|produto|nome|titulo|mercadoria|servico|cardapio|prato|name|title|product)\b/,
      /^(?!.*\b(id|cod|codigo|ref|sku)\b).*\b(peca|item|desc)\b/,
    ]),
    priceCol: findCol([
      /\b(preco\s*(?:de\s*)?venda|valor\s*(?:de\s*)?venda|vlr\s*venda|sale\s*price|preco\s*unit)\b/,
      /\b(preco|valor|price|unit|venda|vlr|r)\b/,
      /\bcusto\b/,
    ]),
    categoryCol: findCol([/\b(categoria|grupo|departamento|linha|colecao|secao|category)\b/]),
    descriptionCol: findCol([/\b(descricao|detalhes|resumo|obs|observacao|especificacao|ingredientes|porcao|composicao|description|apresentacao|embalagem)\b/]),
    variationCol: findCol([/\b(variacao|variacoes|tamanho|cor|sabor|modelo|grade|opcao|opcoes|peso|medida|variant|apresentacao)\b/]),
    skuCol: findCol([/\b(sku|codigo\s*sku|codigo|cod|ref|referencia)\b/, /\b(ean|barcode|id_item|id)\b/]),
    stockCol: findCol([/\b(estoque\s*atual|estoque|qtd|quantidade|saldo|disponivel|stock|qty)\b/]),
    imageCol: findCol([/\b(foto|imagem|image|thumb|miniatura|url_imagem|foto_url|link_foto|img)\b/]),
  };
}

const MAX_CATALOG_BATCH_ITEMS = 120;

function classifyNonCatalogHeaders(headers, deterministicCols) {
  const joined = headers.map(normalizeHeaderKey).join(' | ');
  const looksFinancial =
    /\b(receita|despesa|saldo|extrato|dre|contas a pagar|contas a receber|boleto|vencimento|fluxo de caixa|folha|imposto|irpf|pix enviado)\b/.test(
      joined,
    );
  const hasCatalogAnchor = Boolean(deterministicCols.nameCol && deterministicCols.priceCol);
  if (looksFinancial && !hasCatalogAnchor) {
    return {
      isNonCatalog: true,
      reactiveCode: 'NON_CATALOG_FINANCIAL_SHEET',
      message:
        'Identificamos uma planilha financeira/fluxo de caixa com colunas como [' +
        headers.slice(0, 4).join(', ') +
        '] e sem lista de produtos. Por favor, envie sua tabela de catálogo com Nome e Preço.',
    };
  }
  if (!deterministicCols.nameCol && !deterministicCols.priceCol) {
    return {
      isNonCatalog: true,
      reactiveCode: 'NO_CATALOG_ITEMS_FOUND',
      message:
        'Não encontramos colunas reconhecíveis de Nome do Produto e Preço nos cabeçalhos [' +
        headers.slice(0, 5).join(', ') +
        ']. Envie uma planilha de catálogo ou renomeie as colunas.',
    };
  }
  return { isNonCatalog: false };
}

function classifyImageCandidate(raw) {
  const val = String(raw || '').trim();
  if (!val) return { status: 'empty', url: '' };
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(val)) {
    return { status: 'embedded', url: val };
  }
  if (/^https?:\/\/[^\s"'<>]+/i.test(val)) {
    return { status: 'public_url', url: val };
  }
  if (/^(file:\/\/|[a-z]:\\|\/users\/|fakepath)/i.test(val) || /\.(png|jpe?g|webp)$/i.test(val)) {
    return { status: 'invalid_local_path', url: '' };
  }
  return { status: 'empty', url: '' };
}

function normalizeTextValue(raw) {
  return String(raw ?? '').replace(/\s+/g, ' ').trim();
}

function buildSkuFromName(name, rowIndex) {
  const base = normalizeHeaderKey(name).replace(/\s+/g, '-').slice(0, 18).toUpperCase();
  return `${base || 'ITEM'}-${String(rowIndex + 1).padStart(3, '0')}`;
}

function findFirstPriceLikeColumnIndex(headers, rows) {
  if (!Array.isArray(headers) || !Array.isArray(rows) || !rows.length) return -1;
  const sample = rows.slice(0, 10);
  for (let col = 0; col < headers.length; col += 1) {
    let priceHits = 0;
    for (const r of sample) {
      const cell = String(r?.[col] ?? '').trim();
      if (!cell) continue;
      if (/^(?:r\$\s*)?\d{1,6}(?:[.,]\d{2})?$/i.test(cell) || /r\$\s*\d+/i.test(cell)) {
        priceHits += 1;
      }
    }
    if (priceHits >= Math.max(1, Math.floor(sample.length / 2))) {
      return col;
    }
  }
  return -1;
}

async function inferCatalogMappingWithGlm({
  headers = [],
  sampleRows = [],
  storeName = '',
  filename = '',
  deterministicCols = {},
}) {
  if (!headers.length || !sampleRows.length) return null;
  const mappedFields = ['nameCol', 'priceCol', 'categoryCol', 'descriptionCol', 'variationCol', 'skuCol', 'stockCol', 'imageCol']
    .filter((key) => deterministicCols[key] && headers.includes(deterministicCols[key]));
  if (deterministicCols.nameCol && deterministicCols.priceCol && mappedFields.length >= 4) return null;
  const validHeader = (col) => (col && headers.includes(String(col)) ? String(col) : null);
  const compactSample = sampleRows.slice(0, 6).map((row) => {
    const obj = {};
    headers.forEach((h, i) => {
      const val = String(row?.[i] ?? '').trim();
      if (val) obj[h] = val.slice(0, 80);
    });
    return obj;
  });

  const hasStrongDeterministic = Boolean(deterministicCols.nameCol && deterministicCols.priceCol);
  const timeoutMs = hasStrongDeterministic ? 9000 : 18000;

  try {
    const glm = await callGlm53Json({
      stage: 'catalog',
      systemPrompt:
        'Você é Especialista em Engenharia de Dados e Catálogo de Lojas BR. Sua missão é ler cabeçalhos e amostras reais de QUALQUER planilha de produtos/serviços (inclusive planilhas desorganizadas de farmácias, oficinas, lojas, clínicas, distribuidoras ou restaurantes) e mapear exatamente para o esquema padrão do sistema. Retorne APENAS JSON válido.',
      userPrompt: JSON.stringify({
        filename: String(filename || '').slice(0, 80),
        storeName: String(storeName || '').slice(0, 80),
        headers,
        sampleRows: compactSample,
        instruction:
          'Responda JSON: {"isCatalogSheet":boolean,"rejectionReasonPt":string,"detectedNicheLabel":string,"columnMapping":{"nameCol":string|null,"priceCol":string|null,"categoryCol":string|null,"descriptionCol":string|null,"variationCol":string|null,"skuCol":string|null,"stockCol":string|null,"imageCol":string|null},"suggestedCategoryFixes":{}}. Use SOMENTE nomes exatos presentes em `headers` (ou null se ausente). Só marque isCatalogSheet=false se for claramente extrato financeiro, RH ou contas a pagar sem itens vendáveis.',
      }),
      maxTokens: 650,
      timeoutMs,
    });
    if (!glm?.ok || !glm?.data || typeof glm.data !== 'object') return null;
    const cm = glm.data.columnMapping && typeof glm.data.columnMapping === 'object' ? glm.data.columnMapping : {};
    const rawFixes =
      glm.data.suggestedCategoryFixes && typeof glm.data.suggestedCategoryFixes === 'object'
        ? glm.data.suggestedCategoryFixes
        : {};
    const cleanFixes = {};
    for (const [k, v] of Object.entries(rawFixes)) {
      if (k && typeof v === 'string' && v.trim()) cleanFixes[String(k)] = v.trim().slice(0, 48);
    }
    return {
      isCatalogSheet: glm.data.isCatalogSheet !== false,
      rejectionReasonPt: String(glm.data.rejectionReasonPt || '').trim(),
      detectedNicheLabel: String(glm.data.detectedNicheLabel || '').trim().slice(0, 80),
      columnMapping: {
        nameCol: validHeader(cm.nameCol),
        priceCol: validHeader(cm.priceCol),
        categoryCol: validHeader(cm.categoryCol),
        descriptionCol: validHeader(cm.descriptionCol),
        variationCol: validHeader(cm.variationCol),
        skuCol: validHeader(cm.skuCol),
        stockCol: validHeader(cm.stockCol),
        imageCol: validHeader(cm.imageCol),
      },
      suggestedCategoryFixes: cleanFixes,
    };
  } catch {
    return null;
  }
}

export async function transformCatalogData({
  filename,
  base64Content,
  rawText,
  headers: directHeaders,
  rows: directRows,
  businessModel = 'produtos',
  storeName = '',
  segment = '',
}) {
  let headers = Array.isArray(directHeaders) ? directHeaders.map(h => String(h ?? '').trim()) : [];
  let rows = Array.isArray(directRows)
    ? directRows.map(r => (Array.isArray(r) ? r.map(c => String(c ?? '').trim()) : []))
    : [];
  let imagesByRow = {};
  let extraSheets = [];
  let detectedFormat = 'csv';

  if ((!headers.length || !rows.length) && (base64Content || rawText)) {
    const source = base64Content
      ? new Uint8Array(
          Buffer.from(String(base64Content).replace(/^data:[^;]+;base64,/, ''), 'base64')
        )
      : String(rawText || '');
    const parsed = await parseUniversalSpreadsheet(source, filename);
    detectedFormat = parsed.format;
    if (parsed.sheets.length > 0) {
      let bestSheet = parsed.sheets[0];
      if (parsed.sheets.length > 1) {
        let bestScore = -1;
        for (const sh of parsed.sheets) {
          const cols = fuzzyMatchCatalogColumns(sh.headers || []);
          const score =
            (cols.nameCol ? 50 : 0) +
            (cols.priceCol ? 40 : 0) +
            (cols.skuCol ? 10 : 0) +
            Math.min(100, (sh.rows?.length || 0));
          if (score > bestScore) {
            bestScore = score;
            bestSheet = sh;
          }
        }
      }
      headers = bestSheet.headers;
      rows = bestSheet.rows;
      imagesByRow = bestSheet.imagesByRow || {};
      extraSheets = parsed.sheets.filter((s) => s !== bestSheet);
    }
  }

  if (!headers.length || !rows.length) {
    return {
      ok: false,
      reactiveCode: 'EMPTY_OR_UNREADABLE',
      error: 'Planilha vazia ou sem linhas de produtos legíveis. Verifique se a aba principal possui cabeçalho e itens.',
    };
  }

  const deterministicCols = fuzzyMatchCatalogColumns(headers);
  const nonCatalogCheck = classifyNonCatalogHeaders(headers, deterministicCols);
  if (nonCatalogCheck.isNonCatalog && nonCatalogCheck.reactiveCode === 'NON_CATALOG_FINANCIAL_SHEET') {
    return {
      ok: false,
      reactiveCode: nonCatalogCheck.reactiveCode,
      detectedHeaders: headers,
      error: nonCatalogCheck.message,
    };
  }

  const glmMapping = await inferCatalogMappingWithGlm({
    headers,
    sampleRows: rows.slice(0, 6),
    storeName,
    filename,
    deterministicCols,
  });

  if (glmMapping && glmMapping.isCatalogSheet === false && !deterministicCols.nameCol && !deterministicCols.priceCol) {
    return {
      ok: false,
      reactiveCode: nonCatalogCheck?.reactiveCode || 'NON_CATALOG_SHEET',
      detectedHeaders: headers,
      error:
        glmMapping.rejectionReasonPt ||
        nonCatalogCheck.message ||
        'A planilha enviada não parece conter um catálogo de produtos ou serviços.',
    };
  }

  const gCols = glmMapping?.columnMapping || {};
  const fallbackPriceIdx = !deterministicCols.priceCol && !gCols.priceCol ? findFirstPriceLikeColumnIndex(headers, rows) : -1;

  const finalMap = {
    nameCol: gCols.nameCol || deterministicCols.nameCol || null,
    priceCol: gCols.priceCol || deterministicCols.priceCol || (fallbackPriceIdx >= 0 ? headers[fallbackPriceIdx] : null),
    categoryCol: gCols.categoryCol || deterministicCols.categoryCol || null,
    descriptionCol: gCols.descriptionCol || deterministicCols.descriptionCol || null,
    variationCol: gCols.variationCol || deterministicCols.variationCol || null,
    skuCol: gCols.skuCol || deterministicCols.skuCol || null,
    stockCol: gCols.stockCol || deterministicCols.stockCol || null,
    imageCol: gCols.imageCol || deterministicCols.imageCol || null,
    suggestedCategoryFixes: glmMapping?.suggestedCategoryFixes || {},
  };

  if (!finalMap.nameCol && !finalMap.priceCol && headers.length >= 2) {
    // Última tentativa apenas se houver ao menos um nome de item claro na coluna 0
    const nonEmptyTextRows = rows.slice(0, 5).filter((r) => /[a-zA-ZÀ-ÿ]{3,}/.test(String(r?.[0] || '')));
    if (nonEmptyTextRows.length === 0) {
      return {
        ok: false,
        reactiveCode: nonCatalogCheck.reactiveCode || 'NO_CATALOG_ITEMS_FOUND',
        detectedHeaders: headers,
        error: nonCatalogCheck.message,
      };
    }
  }

  if (!finalMap.nameCol && headers.length > 0) {
    finalMap.nameCol = headers.find((h) => h !== finalMap.priceCol) || headers[0];
  }

  const idxOf = colName => (colName ? headers.indexOf(colName) : -1);
  const nameIdx = idxOf(finalMap.nameCol);
  const priceIdx = idxOf(finalMap.priceCol);
  const categoryIdx = idxOf(finalMap.categoryCol);
  const descriptionIdx = idxOf(finalMap.descriptionCol);
  const variationIdx = idxOf(finalMap.variationCol);
  const skuIdx = idxOf(finalMap.skuCol);
  const stockIdx = idxOf(finalMap.stockCol);
  const imageIdx = idxOf(finalMap.imageCol);
  const typeIdx = headers.findIndex(h => /^(tipo|item_?type|modalidade|formato)$/i.test(String(h || '').trim()));
  const durationIdx = headers.findIndex(h => /^(prazo|duracao|dura[cç][aã]o|tempo|entrega)$/i.test(String(h || '').trim()));

  const mappingUsedGlm = Boolean(glmMapping && Object.values(gCols).some(Boolean));
  const mappings = [
    { targetField: 'name', sourceColumn: finalMap.nameCol },
    { targetField: 'price', sourceColumn: finalMap.priceCol },
    { targetField: 'category', sourceColumn: finalMap.categoryCol },
    { targetField: 'description', sourceColumn: finalMap.descriptionCol },
    { targetField: 'variation', sourceColumn: finalMap.variationCol },
    { targetField: 'sku', sourceColumn: finalMap.skuCol },
    { targetField: 'stock', sourceColumn: finalMap.stockCol },
    { targetField: 'image', sourceColumn: finalMap.imageCol },
  ].map(entry => ({
    ...entry,
    sourceIndex: entry.sourceColumn ? headers.indexOf(entry.sourceColumn) : -1,
    detectedBy: mappingUsedGlm && Object.values(gCols).includes(entry.sourceColumn) ? 'ai-semantic' : 'deterministic',
  }));

  const validRowCount = rows.filter(r => {
    const nm = normalizeTextValue(nameIdx >= 0 ? r[nameIdx] : '');
    return Boolean(nm && !/^[-=_*]+$/.test(nm));
  }).length;
  const exceedsBatchLimit = validRowCount > MAX_CATALOG_BATCH_ITEMS;
  const rowsToProcess = rows.slice(0, MAX_CATALOG_BATCH_ITEMS);

  let embeddedImagesCount = 0;
  let publicImageUrlsCount = 0;
  let invalidImageUrlsCount = 0;

  const products = [];
  rowsToProcess.forEach((row, rowIdx) => {
    const name = normalizeTextValue(nameIdx >= 0 ? row[nameIdx] : '');
    if (!name || /^[-=_*]+$/.test(name)) return;

    const rawPrice = priceIdx >= 0 ? row[priceIdx] : '';
    const priceCents = parseSpreadsheetPriceToCents(rawPrice, finalMap.priceCol);
    const rawCat = normalizeTextValue(categoryIdx >= 0 ? row[categoryIdx] : '');
    const fixedCat =
      (rawCat && finalMap.suggestedCategoryFixes[rawCat]) || rawCat || 'Geral';
    const description = normalizeTextValue(descriptionIdx >= 0 ? row[descriptionIdx] : '') || name;
    const rawVar = normalizeTextValue(variationIdx >= 0 ? row[variationIdx] : '');
    const variants = rawVar
      ? rawVar
          .split(/[,;|/]+/)
          .map(v => v.trim())
          .filter(Boolean)
      : [];
    const sku = normalizeTextValue(skuIdx >= 0 ? row[skuIdx] : '') || buildSkuFromName(name, rowIdx);
    const stockRaw = normalizeTextValue(stockIdx >= 0 ? row[stockIdx] : '');
    const stockParsed = stockRaw ? parseInt(stockRaw.replace(/\D/g, ''), 10) : NaN;
    const stockQty = Number.isFinite(stockParsed) ? stockParsed : 10;

    // Extract embedded .xlsx image or public cell image URL
    let resolvedImageUrl = '';
    if (imagesByRow[rowIdx]) {
      resolvedImageUrl = imagesByRow[rowIdx];
      embeddedImagesCount += 1;
    } else {
      const candidateCell =
        imageIdx >= 0
          ? row[imageIdx]
          : row.find(c => /^https?:\/\/[^\s"'<>]+/i.test(String(c || '').trim())) || '';
      const imgCheck = classifyImageCandidate(candidateCell);
      if (imgCheck.status === 'public_url') {
        resolvedImageUrl = imgCheck.url;
        publicImageUrlsCount += 1;
      } else if (imgCheck.status === 'embedded') {
        resolvedImageUrl = imgCheck.url;
        embeddedImagesCount += 1;
      } else if (imgCheck.status === 'invalid_local_path') {
        invalidImageUrlsCount += 1;
      }
    }

    const rawTypeVal = normalizeTextValue(typeIdx >= 0 ? row[typeIdx] : '');
    const prazoOuDuracao = normalizeTextValue(durationIdx >= 0 ? row[durationIdx] : '');
    const itemType = inferItemTypeForSpreadsheetRow({
      rawType: rawTypeVal,
      name,
      category: fixedCat,
      description,
      defaultBusinessModel: businessModel,
      sourceHint: filename,
    });
    const variationLabel = variants.length ? variants.join(' / ') : 'Padrão';
    const mensagemMolde = buildDefaultMensagemMoldeServer({
      name,
      variation: variationLabel,
      priceCents,
      itemType,
      prazoOuDuracao,
    });

    products.push({
      id: `${sku}-${rowIdx + 1}`.toLowerCase().replace(/[^a-z0-9-_]+/g, '-'),
      sku,
      name,
      category: fixedCat,
      price_cents: priceCents,
      priceCents,
      price_brl: formatBRL(priceCents),
      description,
      variants,
      variation: variationLabel,
      stock_qty: stockQty,
      stock: stockQty,
      itemType,
      prazoOuDuracao,
      itensInclusosKit: [],
      mensagemMolde,
      ...(resolvedImageUrl ? { imageUrl: resolvedImageUrl } : {}),
      approvedAsset: true,
      active: true,
    });
  });

  if (products.length === 0) {
    return {
      ok: false,
      reactiveCode: 'NO_CATALOG_ITEMS_FOUND',
      detectedHeaders: headers,
      error: 'Nenhum produto válido foi extraído da planilha. Confira se os nomes não estão vazios.',
    };
  }

  const clarifyingQuestions = [
    {
      id: 'flagship_sku',
      question: `Dos ${products.length} itens importados, qual é o seu produto carro-chefe para destacarmos no topo?`,
      options: products.slice(0, 3).map(p => ({ label: p.name, value: p.sku })),
    },
    ...(embeddedImagesCount + publicImageUrlsCount === 0
      ? [
          {
            id: 'missing_photos',
            question:
              invalidImageUrlsCount > 0
                ? `Encontramos ${invalidImageUrlsCount} caminhos locais de arquivo (que não abrem na web). Deseja buscar fotos públicas ou gerar capas com IA?`
                : 'Sua planilha não trouxe links de imagens ou fotos embutidas. Como prefere ilustrar a vitrine?',
            options: [
              { label: 'Manter vitrine minimalista e subir fotos depois', value: 'clean_minimal' },
              { label: 'Gerar fotos de estúdio com IA sob demanda', value: 'generate_ai' },
            ],
          },
        ]
      : []),
    {
      id: 'brand_voice',
      question: 'Qual clima visual combina mais com o seu cliente?',
      options: [
        { label: 'Editorial & Minimalista', value: 'editorial_minimal' },
        { label: 'Artesanal & Acolhedor', value: 'warm_artisan' },
        { label: 'Direto & Alta Rotatividade Pix', value: 'bold_modern' },
      ],
    },
  ];

  const xlsxBytes = await buildXlsxUint8Array([
    {
      name: 'Catalogo_Padronizado',
      headers: [
        'SKU',
        'Nome',
        'Tipo_Item',
        'Categoria',
        'Preco_BRL',
        'Preco_Centavos',
        'Descricao',
        'Variacoes',
        'Estoque',
        'Prazo_Duracao',
        'Mensagem_Molde',
        'Ativo',
      ],
      rows: products.map(p => [
        p.sku,
        p.name,
        p.itemType,
        p.category,
        p.price_brl,
        p.price_cents,
        p.description,
        p.variants.join(', '),
        p.stock_qty,
        p.prazoOuDuracao,
        p.mensagemMolde,
        p.active ? 'Sim' : 'Não',
      ]),
    },
  ]);

  const productArchetype = classifyBusinessArchetype({
    segment: glmMapping?.detectedNicheLabel || segment || '',
    storeName: String(storeName || ''),
    headers,
    products,
  });
  const spreadsheetSignals = extractSpreadsheetSignals({
    headers,
    rows: rowsToProcess,
    products,
    extraSheets,
    business: { segment: String(glmMapping?.detectedNicheLabel || productArchetype.nicheLabel || segment || ''), name: String(storeName || '') },
  });
  const resolvedNicheLabel =
    productArchetype.archetype !== 'varejo_geral'
      ? productArchetype.nicheLabel
      : glmMapping?.detectedNicheLabel || spreadsheetSignals.nicheLabel;
  const simulatedProfile = {
    business: { name: String(storeName || 'Sua Loja'), segment: resolvedNicheLabel },
    catalog: { products },
  };
  const recommendedSubpages = buildRecommendedPagesForProfile(simulatedProfile).pages;

  return {
    ok: true,
    reactiveCode: exceedsBatchLimit ? 'EXCEEDS_BATCH_LIMIT' : 'CATALOG_READY',
    ...(exceedsBatchLimit
      ? {
          warning: `Sua planilha possui ${validRowCount} itens, acima do limite de ${MAX_CATALOG_BATCH_ITEMS} por lote. Importamos os primeiros ${MAX_CATALOG_BATCH_ITEMS} itens para abrir a vitrine instantaneamente.`,
          totalRowsInSheet: validRowCount,
          truncatedCount: validRowCount - MAX_CATALOG_BATCH_ITEMS,
        }
      : { totalRowsInSheet: validRowCount, truncatedCount: 0 }),
    imageStats: {
      embeddedImagesCount,
      publicImageUrlsCount,
      invalidImageUrlsCount,
    },
    clarifyingQuestions,
    spreadsheetSignals,
    detectedSegment: resolvedNicheLabel,
    recommendedSubpages,
    modelUsed: mappingUsedGlm ? 'zai-org/GLM-5.3' : 'deterministic-fuzzy-mapper',
    usedFallback: !mappingUsedGlm,
    format: detectedFormat,
    columnMapping: {
      ...finalMap,
      mappings,
    },
    totalRows: products.length,
    products,
    xlsxBase64: Buffer.from(xlsxBytes).toString('base64'),
    filename: 'catalogo_padronizado_companygen.xlsx',
  };
}

const ORDER_STATUS_LABEL = {
  aguardando: 'Aguardando',
  aguardando_dados: 'Aguardando dados',
  aguardando_pagamento: 'Aguardando pagamento',
  confirmado: 'Confirmado',
  em_preparo: 'Em preparo',
  saiu_para_entrega: 'Saiu para entrega',
  entregue: 'Entregue',
  concluido: 'Concluído',
  cancelado: 'Cancelado',
};

function classifyOrderChannel(order) {
  const channelHints = `${order.channel || ''} ${order.source || ''} ${order.origin || ''} ${order.order_ref || ''}`;
  const jid = String(order.customer_jid || '');

  if (order.counted_in_d1 === false && /balc[aã]o|manual|pdv/i.test(channelHints)) {
    return { canalOrigem: 'Balcão Manual', contaNoD1: false };
  }
  if (/balc[aã]o|manual|pdv|presencial/i.test(channelHints)) {
    return { canalOrigem: 'Balcão Manual', contaNoD1: false };
  }
  if (
    order.counted_in_d1 === true ||
    /d1|whatsapp|wpp|bot/i.test(channelHints) ||
    /@(s\.whatsapp\.net|lid)/i.test(jid)
  ) {
    return { canalOrigem: 'WhatsApp D1', contaNoD1: true };
  }
  if (/site|vitrine|web|checkout/i.test(channelHints)) {
    return { canalOrigem: 'Vitrine Web', contaNoD1: false };
  }
  if (jid.replace(/\D/g, '').length >= 8) {
    return { canalOrigem: 'WhatsApp D1', contaNoD1: true };
  }
  return { canalOrigem: 'Balcão Manual', contaNoD1: false };
}

function deterministicOrderInsight(order, totalCents, canalOrigem) {
  const items = Array.isArray(order.items) ? order.items : [];
  const qtyTotal = items.reduce((sum, item) => sum + Number(item.quantity ?? item.qty ?? 1), 0);
  const firstNames = items.map(i => String(i.name || '')).join(' ').toLowerCase();

  let categoriaIA = 'Pedido Padrão';
  if (/kit|combo|box|cesta/i.test(firstNames)) categoriaIA = 'Kit / Combo';
  else if (/consulta|agendamento|sessao|servico|atendimento|reserva/i.test(firstNames)) categoriaIA = 'Serviço / Agendamento';
  else if (totalCents >= 30_000) categoriaIA = 'Ticket Alto';
  else if (canalOrigem === 'Balcão Manual') categoriaIA = 'Venda Balcão';
  else if (canalOrigem === 'WhatsApp D1') categoriaIA = 'Conversão WhatsApp D1';

  let prioridadeIA = 'Baixa';
  if (order.status === 'cancelado') prioridadeIA = 'Baixa';
  else if (totalCents >= 25_000 || qtyTotal >= 4 || String(order.status || '').startsWith('aguardando')) prioridadeIA = 'Alta';
  else if (totalCents >= 8_000 || qtyTotal >= 2) prioridadeIA = 'Média';

  const itemDesc = items.map(i => `${Number(i.quantity ?? i.qty ?? 1)}x ${i.name}`).join(', ') || 'Item avulso';
  const resumoIA = `${canalOrigem}: ${itemDesc} (${formatBRL(totalCents)})`;
  return { categoriaIA, prioridadeIA, resumoIA };
}

export function computeOrdersDreSummary(orders = []) {
  const toCents = (val) => {
    const n = Number(val);
    return Number.isFinite(n) ? Math.round(n * 100) : 0;
  };
  let grossRevenueCents = 0;
  let cmvCents = 0;
  let feesCents = 0;
  let lossesCents = 0;

  for (const order of Array.isArray(orders) ? orders : []) {
    if (!order || typeof order !== 'object') continue;
    const status = String(order.status || '').toLowerCase();
    const orderTotalCents =
      typeof order.total_cents === 'number'
        ? Math.round(order.total_cents)
        : toCents(order.total ?? order.amount ?? 0);

    const isCancelled = status === 'cancelled' || status === 'cancelado';
    if (!isCancelled && !order.isOperationalLoss) {
      grossRevenueCents += Math.max(0, orderTotalCents);
      if (Array.isArray(order.items)) {
        for (const item of order.items) {
          const qty = Math.max(1, Number(item?.qty ?? item?.quantity ?? 1) || 1);
          const unitCostCents =
            typeof item?.unit_cost_cents === 'number'
              ? Math.round(item.unit_cost_cents)
              : toCents(item?.unitCost ?? 0);
          cmvCents += Math.max(0, unitCostCents) * qty;
        }
      } else if (typeof order.cmv_cents === 'number' || order.unitCost !== undefined) {
        cmvCents += typeof order.cmv_cents === 'number' ? Math.round(order.cmv_cents) : toCents(order.unitCost);
      }
      feesCents +=
        typeof order.fee_cents === 'number' ? Math.max(0, Math.round(order.fee_cents)) : Math.max(0, toCents(order.feeAmount));
    }

    const explicitLossCents =
      typeof order.loss_cents === 'number' ? Math.max(0, Math.round(order.loss_cents)) : Math.max(0, toCents(order.lossAmount));
    lossesCents += explicitLossCents;
  }

  const netProfitCents = grossRevenueCents - cmvCents - feesCents - lossesCents;
  const marginPercent =
    grossRevenueCents > 0 ? Number(((netProfitCents / grossRevenueCents) * 100).toFixed(1)) : 0;

  return {
    grossRevenueCents,
    cmvCents,
    feesCents,
    lossesCents,
    netProfitCents,
    marginPercent,
  };
}

export async function catalogOrdersData(orders, profile) {
  const list = Array.isArray(orders) ? orders : [];
  const compactForAi = list.slice(0, 25).map((o, idx) => ({
    idx,
    ref: o.order_ref || o.id,
    status: o.status,
    total_cents: o.total_cents,
    items: (o.items || []).map(i => `${Number(i.quantity ?? i.qty ?? 1)}x ${i.name}`).join(', '),
  }));

  const businessName = profile?.business?.name || 'Loja CompanyGen';
  let glmOrdersMap = {};
  let glmOrdersModel = null;
  if (compactForAi.length > 0) {
    try {
      const glmRes = await callGlm53Json({
        stage: 'catalog',
        systemPrompt:
          'Você é analista de pedidos e DRE de e-commerce BR. Para cada pedido enviado, classifique categoriaIA, prioridadeIA ("Alta"|"Média"|"Baixa") e resumoIA curto em Português. Retorne APENAS JSON válido.',
        userPrompt: JSON.stringify({
          storeName: businessName,
          orders: compactForAi,
          instruction:
            'Responda JSON no formato: { "classifications": { "<idx>": { "categoriaIA": string, "prioridadeIA": "Alta"|"Média"|"Baixa", "resumoIA": string } } }',
        }),
        maxTokens: 700,
        timeoutMs: 14000,
      });
      if (glmRes?.ok && glmRes?.data?.classifications && typeof glmRes.data.classifications === 'object') {
        glmOrdersMap = glmRes.data.classifications;
        glmOrdersModel = glmRes.model || 'zai-org/GLM-5.3';
      }
    } catch {}
  }

  const productStats = new Map();
  let faturamentoLiquidoCents = 0;
  let pedidosCancelados = 0;
  let conversoesD1Wpp = 0;
  let balcaoManual = 0;
  let vitrineWeb = 0;

  const catalogedOrders = list.map((order, idx) => {
    const items = Array.isArray(order.items) ? order.items : [];
    const totalCents =
      Number.isFinite(Number(order.total_cents))
        ? Number(order.total_cents)
        : items.reduce(
            (sum, i) =>
              sum + Number(i.unitPriceCents ?? i.unit_price_cents ?? 0) * Number(i.quantity ?? i.qty ?? 1),
            0
          ) + Number(order.shipping_cents || 0);

    const { canalOrigem, contaNoD1 } = classifyOrderChannel(order);
    const statusKey = String(order.status || 'aguardando');
    const statusLabel = ORDER_STATUS_LABEL[statusKey] || statusKey;
    const isCancelled = statusKey === 'cancelado';

    if (isCancelled) {
      pedidosCancelados += 1;
    } else {
      faturamentoLiquidoCents += totalCents;
      if (contaNoD1) conversoesD1Wpp += 1;
      else if (canalOrigem === 'Balcão Manual') balcaoManual += 1;
      else vitrineWeb += 1;
    }

    if (!isCancelled) {
      for (const item of items) {
        const key = String(item.name || item.sku || 'Produto').trim();
        const qty = Number(item.quantity ?? item.qty ?? 1);
        const rev = Number(item.unitPriceCents ?? item.unit_price_cents ?? 0) * qty;
        const curr = productStats.get(key) || { name: key, qty: 0, revenueCents: 0, orders: 0 };
        curr.qty += qty;
        curr.revenueCents += rev;
        curr.orders += 1;
        productStats.set(key, curr);
      }
    }

    const fallback = deterministicOrderInsight(order, totalCents, canalOrigem);
    const aiRow = glmOrdersMap[String(idx)];
    const rawPhone = String(order.customer_jid || '').replace(/@.*$/, '');

    return {
      orderRef: String(order.order_ref || order.id || `PED-${idx + 1}`),
      createdAt: String(order.created_at || new Date().toISOString()),
      customerName: String(order.customer_name || 'Cliente'),
      customerPhone: rawPhone || 'Sem telefone',
      itemsSummary: items.map(i => `${Number(i.quantity ?? i.qty ?? 1)}x ${i.name}`).join(' | ') || 'Sem itens',
      totalCents,
      totalBRL: formatBRL(totalCents),
      statusLabel,
      canalOrigem,
      contaNoD1,
      categoriaIA:
        typeof aiRow?.categoriaIA === 'string' && aiRow.categoriaIA.trim()
          ? aiRow.categoriaIA.trim()
          : fallback.categoriaIA,
      prioridadeIA:
        aiRow?.prioridadeIA === 'Alta' || aiRow?.prioridadeIA === 'Média' || aiRow?.prioridadeIA === 'Baixa'
          ? aiRow.prioridadeIA
          : fallback.prioridadeIA,
      resumoIA:
        typeof aiRow?.resumoIA === 'string' && aiRow.resumoIA.trim()
          ? aiRow.resumoIA.trim()
          : fallback.resumoIA,
    };
  });

  const activeCount = Math.max(1, catalogedOrders.length - pedidosCancelados);
  const summary = {
    totalPedidos: catalogedOrders.length,
    pedidosCancelados,
    faturamentoLiquidoCents,
    faturamentoLiquidoBRL: formatBRL(faturamentoLiquidoCents),
    conversoesD1Wpp,
    balcaoManual,
    vitrineWeb,
    ticketMedioBRL: formatBRL(Math.round(faturamentoLiquidoCents / activeCount)),
  };

  const topProducts = [...productStats.values()].sort((a, b) => b.revenueCents - a.revenueCents);
  const dreSummary = computeOrdersDreSummary(orders);

  const xlsxBytes = await buildXlsxUint8Array([
    {
      name: 'Pedidos_Catalogados',
      headers: [
        'Ref_Pedido',
        'Data',
        'Cliente',
        'Telefone',
        'Itens',
        'Valor_BRL',
        'Status',
        'Canal_Origem',
        'Conta_no_D1',
        'Categoria_IA',
        'Prioridade_IA',
        'Resumo_IA',
      ],
      rows: catalogedOrders.map(o => [
        o.orderRef,
        o.createdAt,
        o.customerName,
        o.customerPhone,
        o.itemsSummary,
        o.totalBRL,
        o.statusLabel,
        o.canalOrigem,
        o.contaNoD1 ? 'Sim' : 'Não',
        o.categoriaIA,
        o.prioridadeIA,
        o.resumoIA,
      ]),
    },
    {
      name: 'Resumo_D1_e_Canais',
      headers: ['Indicador', 'Valor', 'Observacao'],
      rows: [
        ['Total de Pedidos', summary.totalPedidos, 'Inclui todos os registros avaliados'],
        ['Pedidos Cancelados', summary.pedidosCancelados, 'Excluídos do faturamento líquido'],
        ['Faturamento Líquido', summary.faturamentoLiquidoBRL, 'Soma de pedidos ativos'],
        ['Conversões D1 WPP', summary.conversoesD1Wpp, 'Pedidos contabilizados no funil WhatsApp D1'],
        ['Balcão Manual', summary.balcaoManual, 'Pedidos manuais/PDV fora do funil D1'],
        ['Vitrine Web', summary.vitrineWeb, 'Checkout web direto'],
        ['Ticket Médio Líquido', summary.ticketMedioBRL, 'Por pedido não cancelado'],
      ],
    },
    {
      name: 'Produtos_Mais_Vendidos',
      headers: ['Produto', 'Quantidade_Vendida', 'Receita_BRL', 'Pedidos'],
      rows: topProducts.map(item => [
        item.name,
        item.qty,
        formatBRL(item.revenueCents),
        item.orders,
      ]),
    },
    {
      name: 'DRE_Financeiro',
      headers: ['Linha_DRE', 'Valor_BRL', 'Observacao'],
      rows: [
        ['Faturamento Bruto', formatBRL(dreSummary.grossRevenueCents), 'Pedidos válidos (não cancelados)'],
        ['(-) CMV / Custo dos Produtos', formatBRL(dreSummary.cmvCents), 'Custo unitário x quantidade'],
        ['(-) Taxas', formatBRL(dreSummary.feesCents), 'Taxas de gateway, Pix e entrega'],
        ['(-) Prejuízos / Estornos', formatBRL(dreSummary.lossesCents), 'Avarias, perdas ou estornos registrados'],
        ['(=) Lucro Líquido', formatBRL(dreSummary.netProfitCents), 'Faturamento - CMV - Taxas - Prejuízos'],
        ['Margem Líquida (%)', `${dreSummary.marginPercent.toFixed(1)}%`, 'Sobre o faturamento bruto'],
      ],
    },
  ]);

  return {
    ok: true,
    modelUsed: glmOrdersModel || 'deterministic-order-classifier',
    usedFallback: !glmOrdersModel,
    summary,
    dreSummary,
    catalogedOrders,
    xlsxBase64: Buffer.from(xlsxBytes).toString('base64'),
    filename: 'pedidos_catalogados_companygen.xlsx',
  };
}

export async function handleSpreadsheetRoutes(
  req,
  res,
  { user, directory, readJson, send, ApiError, loadProfileState, readJsonFile }
) {
  const url = new URL(req.url || '/', 'http://localhost');
  const pathname = url.pathname;
  if (!pathname.startsWith('/api/ai/spreadsheet/')) return false;

  if (!user?.id) {
    throw new ApiError(401, 'Sessão autenticada necessária para usar a engine de planilhas.');
  }

  if (req.method === 'POST' && pathname === '/api/ai/spreadsheet/transform-catalog') {
    const body = await readJson(req, 15 * 1024 * 1024);
    const profileState = await loadProfileState(user, directory).catch(() => null);
    const fallbackModel = profileState?.current?.data?.business?.businessModel || 'produtos';
    const result = await transformCatalogData({
      filename: body?.filename,
      base64Content: body?.base64Content,
      rawText: body?.rawText,
      headers: body?.headers,
      rows: body?.rows,
      businessModel: body?.businessModel || fallbackModel,
      storeName: body?.storeName || profileState?.current?.data?.business?.name || '',
      segment: body?.segment || '',
    });
    if (!result.ok) {
      throw new ApiError(400, result.error || 'Não foi possível transformar a planilha.');
    }
    send(res, 200, result);
    return true;
  }

  if (req.method === 'POST' && pathname === '/api/ai/spreadsheet/catalog-orders') {
    let body = {};
    try {
      body = await readJson(req, 5 * 1024 * 1024);
    } catch {
      body = {};
    }
    const profileState = await loadProfileState(user, directory);
    const profile = profileState?.current?.data || {};
    const storedOrders = await readJsonFile(path.join(directory, 'orders.json'), []);
    const orders = Array.isArray(body?.ordersOverride) ? body.ordersOverride : storedOrders;

    const result = await catalogOrdersData(orders, profile);
    send(res, 200, result);
    return true;
  }

  return false;
}
