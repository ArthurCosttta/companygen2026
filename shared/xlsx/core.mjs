import JSZip from 'jszip';

function decodeBase64ToUint8Array(b64) {
  const cleanB64 = String(b64 || '')
    .replace(/^data:[^;]+;base64,/i, '')
    .replace(/\s+/g, '');
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(cleanB64, 'base64'));
  }
  const binary = atob(cleanB64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function escapeXml(raw) {
  const cleaned = String(raw ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
  return cleaned
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function unescapeEntities(raw) {
  return String(raw ?? '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&apos;|&#39;/gi, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)));
}

function sanitizeSheetName(raw, fallbackIndex, used) {
  const base =
    (String(raw || '') || `Planilha_${fallbackIndex}`)
      .replace(/[[\]:*?/\\]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 31) || `Planilha_${fallbackIndex}`;
  let candidate = base;
  let suffix = 2;
  while (used.has(candidate.toLowerCase())) {
    const tag = `_${suffix}`;
    candidate = `${base.slice(0, 31 - tag.length)}${tag}`;
    suffix += 1;
  }
  used.add(candidate.toLowerCase());
  return candidate;
}

function indexToColLetter(colIndex) {
  let n = colIndex + 1;
  let out = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

function colRefToIndex(ref) {
  const letters = String(ref || '').replace(/[^A-Za-z]/g, '').toUpperCase();
  let col = 0;
  for (let i = 0; i < letters.length; i += 1) {
    col = col * 26 + (letters.charCodeAt(i) - 64);
  }
  return Math.max(0, col - 1);
}

function parseAttrs(attrString) {
  const attrs = {};
  const attrRe = /([A-Za-z_:][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let m;
  while ((m = attrRe.exec(attrString)) !== null) {
    attrs[m[1]] = unescapeEntities(m[2] ?? m[3] ?? '');
  }
  return attrs;
}

function scoreCatalogHeaderRow(cells) {
  const nonEmpty = cells.filter(Boolean);
  if (nonEmpty.length < 2) return -1;
  // Linhas de dados contêm números puros, preços ou datas — cabeçalhos são textuais
  const dataLikeCells = nonEmpty.filter((c) =>
    /^(?:\d+(?:[.,]\d+)?|R\$\s*[\d.,]+|\d{2}\/\d{2}\/\d{4}|\d{4}-\d{2}-\d{2}|[A-Z]{2,5}-\d{2,})$/i.test(c),
  ).length;
  if (dataLikeCells >= Math.max(1, Math.floor(nonEmpty.length / 3))) {
    return -20;
  }
  const norm = nonEmpty.map((c) =>
    c
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .trim(),
  );
  const joined = norm.join(' | ');
  let score = nonEmpty.length * 3;
  if (/\b(nome|produto|item|servico|mercadoria|title|product|name)\b/.test(joined)) score += 12;
  if (/\b(sku|codigo|cod|ean|barcode|ref)\b/.test(joined)) score += 10;
  if (/\b(preco|valor|venda|price|custo)\b/.test(joined)) score += 10;
  if (/\b(categoria|marca|estoque|qtd|quantidade|apresentacao|embalagem|unidade)\b/.test(joined)) score += 6;
  // Penaliza quadros-resumo executivos acima da tabela real
  if (/\b(total de produtos|potencial de venda|qtd\.?\s*skus|margem media|valor custo estoque|valor venda estoque)\b/.test(joined)) {
    score -= 16;
  }
  return score;
}

function rowsToSheet(name, matrix, rawRowNums, includeRowMap = false) {
  const indexedRows = matrix
    .map((row, idx) => ({
      cells: row.map((cell) => String(cell ?? '').trim()),
      excelRowZero: rawRowNums && Number.isInteger(rawRowNums[idx]) ? rawRowNums[idx] : idx,
    }))
    .filter((item) => item.cells.some((cell) => cell.length > 0));
  if (!indexedRows.length) return null;

  let headerIdx = 0;
  const countNonEmpty = (r) => r.filter(Boolean).length;
  const maxWidth = Math.max(...indexedRows.slice(0, 40).map((it) => countNonEmpty(it.cells)), 1);
  const row0Count = countNonEmpty(indexedRows[0].cells);
  // Só procura cabeçalho abaixo da linha 0 se a linha 0 estiver incompleta (< 65% da largura da tabela)
  if (row0Count === 1 || row0Count < Math.ceil(maxWidth * 0.65)) {
    const scanLimit = Math.min(indexedRows.length, 40);
    let bestIdx = 0;
    let bestScore = scoreCatalogHeaderRow(indexedRows[0].cells);
    for (let i = 1; i < scanLimit; i += 1) {
      const candCells = indexedRows[i].cells;
      if (countNonEmpty(candCells) < 2) continue;
      const remaining = indexedRows.length - 1 - i;
      if (remaining <= 0) continue;
      let candScore = scoreCatalogHeaderRow(candCells);
      const nextNonEmpty = countNonEmpty(indexedRows[i + 1].cells);
      if (nextNonEmpty >= Math.min(3, countNonEmpty(candCells))) candScore += 4;
      if (candScore > bestScore + 3) {
        bestScore = candScore;
        bestIdx = i;
      }
    }
    headerIdx = bestIdx;
    if (headerIdx === 0 && indexedRows.length >= 2 && row0Count === 1) {
      const better = indexedRows.slice(1, 5).findIndex((it) => countNonEmpty(it.cells) >= 2);
      if (better >= 0) headerIdx = better + 1;
    }
  }

  const sliceRows = indexedRows.slice(headerIdx);
  const maxCols = Math.max(...sliceRows.map((r) => r.cells.length), 1);
  const pad = (row) => Array.from({ length: maxCols }, (_, idx) => row[idx] ?? '');
  const [headerItem, ...dataItems] = sliceRows;
  const sheet = {
    name,
    headers: pad(headerItem.cells).map((h, idx) => h || `Coluna_${idx + 1}`),
    rows: dataItems.map((d) => pad(d.cells)),
  };
  if (includeRowMap) {
    sheet._excelRowByDataRow = dataItems.map((d) => d.excelRowZero);
  }
  return sheet;
}

export async function buildXlsxUint8Array(sheets) {
  const effectiveSheets =
    Array.isArray(sheets) && sheets.length > 0 ? sheets : [{ name: 'Dados', headers: ['Coluna'], rows: [] }];

  const zip = new JSZip();
  const sharedStrings = [];
  const sharedIndexMap = new Map();

  const registerSharedString = (value) => {
    const existing = sharedIndexMap.get(value);
    if (existing !== undefined) return existing;
    const idx = sharedStrings.length;
    sharedStrings.push(value);
    sharedIndexMap.set(value, idx);
    return idx;
  };

  const usedNames = new Set();
  const normalizedSheets = effectiveSheets.map((sheet, idx) => ({
    name: sanitizeSheetName(sheet.name, idx + 1, usedNames),
    headers: (sheet.headers || []).map((h) => String(h ?? '')),
    rows: sheet.rows || [],
  }));

  const worksheetXmls = [];
  for (const sheet of normalizedSheets) {
    const colCount = Math.max(sheet.headers.length, ...sheet.rows.map((r) => r.length), 1);
    const colWidths = Array.from({ length: colCount }, (_, colIdx) => {
      const headerLen = (sheet.headers[colIdx] || '').length;
      const maxRowLen = sheet.rows.reduce(
        (max, row) => Math.max(max, String(row[colIdx] ?? '').length),
        8,
      );
      return Math.min(48, Math.max(12, Math.max(headerLen, maxRowLen) + 4));
    });

    const colsXml = `<cols>${colWidths
      .map((w, idx) => `<col min="${idx + 1}" max="${idx + 1}" width="${w}" customWidth="1"/>`)
      .join('')}</cols>`;

    const rowXmlParts = [];
    const headerCells = sheet.headers.map((headerText, colIdx) => {
      const ref = `${indexToColLetter(colIdx)}1`;
      const sIdx = registerSharedString(headerText);
      return `<c r="${ref}" t="s" s="1"><v>${sIdx}</v></c>`;
    });
    rowXmlParts.push(`<row r="1" ht="24" customHeight="1">${headerCells.join('')}</row>`);

    sheet.rows.forEach((row, rowIdx) => {
      const excelRowNum = rowIdx + 2;
      const cellParts = [];
      for (let colIdx = 0; colIdx < colCount; colIdx += 1) {
        const val = row[colIdx];
        if (val === undefined || val === null || val === '') continue;
        const ref = `${indexToColLetter(colIdx)}${excelRowNum}`;
        if (typeof val === 'number' && Number.isFinite(val)) {
          cellParts.push(`<c r="${ref}" s="0"><v>${val}</v></c>`);
        } else {
          const sIdx = registerSharedString(String(val));
          cellParts.push(`<c r="${ref}" t="s" s="0"><v>${sIdx}</v></c>`);
        }
      }
      if (cellParts.length > 0) {
        rowXmlParts.push(`<row r="${excelRowNum}">${cellParts.join('')}</row>`);
      }
    });

    const lastColLetter = indexToColLetter(Math.max(0, colCount - 1));
    const lastRowNum = Math.max(1, sheet.rows.length + 1);
    worksheetXmls.push(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
        `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
        `<dimension ref="A1:${lastColLetter}${lastRowNum}"/>` +
        `<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>` +
        colsXml +
        `<sheetData>${rowXmlParts.join('')}</sheetData>` +
        `</worksheet>`,
    );
  }

  const sheetOverrides = normalizedSheets
    .map(
      (_, idx) =>
        `<Override PartName="/xl/worksheets/sheet${idx + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
    )
    .join('');

  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
      `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
      `<Default Extension="xml" ContentType="application/xml"/>` +
      `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
      `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>` +
      `<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>` +
      sheetOverrides +
      `</Types>`,
  );

  zip.file(
    '_rels/.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
      `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>` +
      `</Relationships>`,
  );

  const workbookSheetsXml = normalizedSheets
    .map(
      (sheet, idx) =>
        `<sheet name="${escapeXml(sheet.name)}" sheetId="${idx + 1}" r:id="rId${idx + 1}"/>`,
    )
    .join('');

  zip.file(
    'xl/workbook.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
      `<sheets>${workbookSheetsXml}</sheets>` +
      `</workbook>`,
  );

  const sheetRelsXml = normalizedSheets
    .map(
      (_, idx) =>
        `<Relationship Id="rId${idx + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${idx + 1}.xml"/>`,
    )
    .join('');
  const stylesRelId = `rId${normalizedSheets.length + 1}`;
  const stringsRelId = `rId${normalizedSheets.length + 2}`;

  zip.file(
    'xl/_rels/workbook.xml.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
      sheetRelsXml +
      `<Relationship Id="${stylesRelId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
      `<Relationship Id="${stringsRelId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/>` +
      `</Relationships>`,
  );

  zip.file(
    'xl/styles.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
      `<fonts count="2">` +
      `<font><sz val="11"/><color rgb="FF18181B"/><name val="Calibri"/></font>` +
      `<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>` +
      `</fonts>` +
      `<fills count="3">` +
      `<fill><patternFill patternType="none"/></fill>` +
      `<fill><patternFill patternType="gray125"/></fill>` +
      `<fill><patternFill patternType="solid"><fgColor rgb="FF18181B"/><bgColor indexed="64"/></patternFill></fill>` +
      `</fills>` +
      `<borders count="2">` +
      `<border><left/><right/><top/><bottom/><diagonal/></border>` +
      `<border><left/><right/><top/><bottom style="thin"><color rgb="FF27272A"/></bottom><diagonal/></border>` +
      `</borders>` +
      `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
      `<cellXfs count="2">` +
      `<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>` +
      `<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>` +
      `</cellXfs>` +
      `</styleSheet>`,
  );

  const siXml = sharedStrings
    .map((str) => {
      const escaped = escapeXml(str);
      const needsPreserve = /^\s|\s$/.test(str);
      return `<si><t${needsPreserve ? ' xml:space="preserve"' : ''}>${escaped}</t></si>`;
    })
    .join('');

  zip.file(
    'xl/sharedStrings.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${sharedStrings.length}" uniqueCount="${sharedStrings.length}">` +
      siXml +
      `</sst>`,
  );

  worksheetXmls.forEach((xml, idx) => {
    zip.file(`xl/worksheets/sheet${idx + 1}.xml`, xml);
  });

  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

function parseSharedStringsXml(xml) {
  const strings = [];
  const siRegex = /<si(?:\s[^>]*)?>([\s\S]*?)<\/si>/gi;
  let siMatch;
  while ((siMatch = siRegex.exec(xml)) !== null) {
    const inner = siMatch[1].replace(/<rPh[\s\S]*?<\/rPh>/gi, '');
    const tRegex = /<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/gi;
    let text = '';
    let tMatch;
    while ((tMatch = tRegex.exec(inner)) !== null) {
      text += unescapeEntities(tMatch[1]);
    }
    strings.push(text);
  }
  return strings;
}

function parseWorksheetXml(xml, sharedStrings, sheetName) {
  const matrix = [];
  const rawRowNums = [];
  const rowRegex = /<row(\s[^>]*)?>([\s\S]*?)<\/row>/gi;
  let rowMatch;
  let seqRowZero = 0;

  while ((rowMatch = rowRegex.exec(xml)) !== null) {
    const rowAttrs = parseAttrs(rowMatch[1] || '');
    const explicitRowNum = rowAttrs.r ? Number(rowAttrs.r) - 1 : seqRowZero;
    const rowZero = Number.isFinite(explicitRowNum) && explicitRowNum >= 0 ? explicitRowNum : seqRowZero;
    seqRowZero = rowZero + 1;
    const rowBody = rowMatch[2];
    const rowCells = [];
    const cellRegex = /<c(\s[^>]*)?(?:\/>|>([\s\S]*?)<\/c>)/gi;
    let cellMatch;
    let seqCol = 0;

    while ((cellMatch = cellRegex.exec(rowBody)) !== null) {
      const attrs = parseAttrs(cellMatch[1] || '');
      const body = cellMatch[2] || '';
      const colIdx = attrs.r ? colRefToIndex(attrs.r) : seqCol;
      seqCol = colIdx + 1;

      const type = attrs.t || '';
      let value = '';
      if (type === 's') {
        const vMatch = body.match(/<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/i);
        const sIdx = vMatch ? Number(vMatch[1].trim()) : -1;
        value = Number.isInteger(sIdx) && sIdx >= 0 && sIdx < sharedStrings.length ? sharedStrings[sIdx] : '';
      } else if (type === 'inlineStr') {
        const tParts = [];
        const tRe = /<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/gi;
        let tm;
        while ((tm = tRe.exec(body)) !== null) {
          tParts.push(unescapeEntities(tm[1]));
        }
        value = tParts.join('');
      } else {
        const vMatch = body.match(/<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/i);
        if (vMatch) {
          value = unescapeEntities(vMatch[1].trim());
          if (type === 'b') value = value === '1' ? 'TRUE' : 'FALSE';
        }
      }

      while (rowCells.length <= colIdx) rowCells.push('');
      rowCells[colIdx] = value;
    }

    if (rowCells.some((c) => c.trim().length > 0)) {
      matrix.push(rowCells);
      rawRowNums.push(rowZero);
    }
  }

  return rowsToSheet(sheetName, matrix, rawRowNums, true);
}

function guessImageMimeFromPath(filePath) {
  const lower = String(filePath || '').toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  return null;
}

async function extractWorksheetEmbeddedImages(zip, sheetPath) {
  const byExcelRowZero = new Map();
  const normalizedSheetPath = String(sheetPath || '').replace(/^\/+/, '');
  const sheetDir = normalizedSheetPath.split('/').slice(0, -1).join('/');
  const sheetFile = normalizedSheetPath.split('/').pop() || '';
  const sheetRelsPath = `${sheetDir}/_rels/${sheetFile}.rels`;

  const drawingPaths = [];
  const sheetRelsFile = zip.file(sheetRelsPath);
  if (sheetRelsFile) {
    const relsXml = await sheetRelsFile.async('string');
    const relRegex = /<Relationship\s+([^>]+?)\/?>/gi;
    let rm;
    while ((rm = relRegex.exec(relsXml)) !== null) {
      const attrs = parseAttrs(rm[1]);
      if (attrs.Target && /drawing/i.test(attrs.Target)) {
        const clean = attrs.Target.replace(/^\.\.\//, 'xl/').replace(/^\/+/, '');
        drawingPaths.push(clean.startsWith('xl/') ? clean : `xl/${clean}`);
      }
    }
  }

  for (const drawingPath of drawingPaths) {
    const drawingFile = zip.file(drawingPath);
    if (!drawingFile) continue;
    const drawingXml = await drawingFile.async('string');
    const drawingDir = drawingPath.split('/').slice(0, -1).join('/');
    const drawingName = drawingPath.split('/').pop() || '';
    const drawingRelsFile = zip.file(`${drawingDir}/_rels/${drawingName}.rels`);
    const embedToMedia = new Map();
    if (drawingRelsFile) {
      const dRelsXml = await drawingRelsFile.async('string');
      const relRegex = /<Relationship\s+([^>]+?)\/?>/gi;
      let rm;
      while ((rm = relRegex.exec(dRelsXml)) !== null) {
        const attrs = parseAttrs(rm[1]);
        if (attrs.Id && attrs.Target) {
          const clean = attrs.Target.replace(/^\.\.\//, 'xl/').replace(/^\/+/, '');
          embedToMedia.set(attrs.Id, clean.startsWith('xl/') ? clean : `xl/${clean}`);
        }
      }
    }

    const anchorRe = /<xdr:(?:twoCellAnchor|oneCellAnchor)[^>]*>([\s\S]*?)<\/xdr:(?:twoCellAnchor|oneCellAnchor)>/gi;
    let am;
    while ((am = anchorRe.exec(drawingXml)) !== null) {
      const block = am[1];
      const rowMatch = block.match(/<xdr:from>[\s\S]*?<xdr:row>(\d+)<\/xdr:row>/i);
      const blipMatch = block.match(/<a:blip[^>]*r:embed=["']([^"']+)["']/i);
      if (!rowMatch || !blipMatch) continue;
      const excelRowZero = Number(rowMatch[1]);
      const mediaPath = embedToMedia.get(blipMatch[1]);
      if (!mediaPath) continue;
      const mediaFile = zip.file(mediaPath);
      const mime = guessImageMimeFromPath(mediaPath);
      if (!mediaFile || !mime) continue;
      const b64 = await mediaFile.async('base64');
      if (b64 && !byExcelRowZero.has(excelRowZero)) {
        byExcelRowZero.set(excelRowZero, `data:${mime};base64,${b64}`);
      }
    }
  }

  return byExcelRowZero;
}

export async function parseUniversalSpreadsheet(input, filename) {
  if (typeof input !== 'string') {
    const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
    const isPkZip = bytes.length >= 2 && bytes[0] === 0x50 && bytes[1] === 0x4b;
    if (isPkZip || (filename || '').toLowerCase().endsWith('.xlsx')) {
      const zip = await JSZip.loadAsync(bytes);
      const sharedStringsFile = zip.file('xl/sharedStrings.xml');
      const sharedStrings = sharedStringsFile
        ? parseSharedStringsXml(await sharedStringsFile.async('string'))
        : [];

      const relsMap = new Map();
      const workbookRelsFile = zip.file('xl/_rels/workbook.xml.rels');
      if (workbookRelsFile) {
        const relsXml = await workbookRelsFile.async('string');
        const relRegex = /<Relationship\s+([^>]+?)\/?>/gi;
        let relMatch;
        while ((relMatch = relRegex.exec(relsXml)) !== null) {
          const attrs = parseAttrs(relMatch[1]);
          if (attrs.Id && attrs.Target) {
            const normalizedTarget = attrs.Target.replace(/^\/+/, '');
            relsMap.set(
              attrs.Id,
              normalizedTarget.startsWith('xl/') ? normalizedTarget : `xl/${normalizedTarget}`,
            );
          }
        }
      }

      const orderedEntries = [];
      const workbookFile = zip.file('xl/workbook.xml');
      if (workbookFile) {
        const wbXml = await workbookFile.async('string');
        const sheetTagRe = /<sheet\s+([^>]+?)\/?>/gi;
        let sMatch;
        while ((sMatch = sheetTagRe.exec(wbXml)) !== null) {
          const attrs = parseAttrs(sMatch[1]);
          const resolvedPath = relsMap.get(attrs['r:id'] || '');
          if (resolvedPath && zip.file(resolvedPath)) {
            orderedEntries.push({
              name: attrs.name || `Planilha_${orderedEntries.length + 1}`,
              path: resolvedPath,
            });
          }
        }
      }

      if (!orderedEntries.length) {
        Object.keys(zip.files)
          .filter((p) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(p))
          .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
          .forEach((p, idx) => orderedEntries.push({ name: `Planilha_${idx + 1}`, path: p }));
      }

      const sheets = [];
      for (const entry of orderedEntries) {
        const file = zip.file(entry.path);
        if (!file) continue;
        const parsed = parseWorksheetXml(await file.async('string'), sharedStrings, entry.name);
        if (!parsed) continue;
        const embeddedMap = await extractWorksheetEmbeddedImages(zip, entry.path);
        const imagesByRow = {};
        if (embeddedMap.size > 0 && Array.isArray(parsed._excelRowByDataRow)) {
          parsed._excelRowByDataRow.forEach((excelRowZero, dataIdx) => {
            const uri = embeddedMap.get(excelRowZero);
            if (uri) imagesByRow[dataIdx] = uri;
          });
        }
        sheets.push({
          name: parsed.name,
          headers: parsed.headers,
          rows: parsed.rows,
          ...(Object.keys(imagesByRow).length > 0 ? { imagesByRow } : {}),
        });
      }
      return { format: 'xlsx', sheets };
    }

    const decoded = new TextDecoder('utf-8').decode(bytes);
    return parseUniversalSpreadsheet(decoded, filename);
  }

  const trimmed = input.trim();
  if (
    trimmed.startsWith('UEsDB') ||
    /^data:application\/vnd\.openxmlformats-officedocument\.spreadsheetml\.sheet;base64,/i.test(trimmed)
  ) {
    const bytes = decodeBase64ToUint8Array(trimmed);
    if (bytes.length >= 2 && bytes[0] === 0x50 && bytes[1] === 0x4b) {
      return parseUniversalSpreadsheet(bytes, filename);
    }
  }

  const cleanText = input.replace(/^\uFEFF/, '');
  if (/<Workbook[\s>]/i.test(cleanText) && /<Row[\s>]/i.test(cleanText)) {
    const sheets = [];
    const wsRegex = /<Worksheet(?:\s([^>]*))?>([\s\S]*?)<\/Worksheet>/gi;
    let wsMatch;
    let count = 0;
    while ((wsMatch = wsRegex.exec(cleanText)) !== null) {
      count += 1;
      const wsAttrs = parseAttrs(wsMatch[1] || '');
      const matrix = [];
      const rowRe = /<Row(?:\s[^>]*)?>([\s\S]*?)<\/Row>/gi;
      let rMatch;
      while ((rMatch = rowRe.exec(wsMatch[2])) !== null) {
        const rowCells = [];
        const cellRe = /<Cell(?:\s([^>]*))?(?:\/>|>([\s\S]*?)<\/Cell>)/gi;
        let cMatch;
        let seqCol = 0;
        while ((cMatch = cellRe.exec(rMatch[1])) !== null) {
          const attrs = parseAttrs(cMatch[1] || '');
          const explicitIdx = attrs['ss:Index'] || attrs.Index;
          const colIdx = explicitIdx ? Math.max(0, Number(explicitIdx) - 1) : seqCol;
          seqCol = colIdx + 1;
          const dataMatch = (cMatch[2] || '').match(/<Data(?:\s[^>]*)?>([\s\S]*?)<\/Data>/i);
          const val = dataMatch ? unescapeEntities(dataMatch[1].replace(/<[^>]+>/g, '')) : '';
          while (rowCells.length <= colIdx) rowCells.push('');
          rowCells[colIdx] = val;
        }
        if (rowCells.some((c) => c.trim().length > 0)) matrix.push(rowCells);
      }
      const parsed = rowsToSheet(wsAttrs['ss:Name'] || wsAttrs.Name || `Planilha_${count}`, matrix);
      if (parsed) sheets.push(parsed);
    }
    return { format: 'xls-xml', sheets };
  }

  if (/<table[\s>]/i.test(cleanText) && /<tr[\s>]/i.test(cleanText)) {
    const html = cleanText
      .replace(/<style[\s\S]*?<\/style>/gi, '')
      .replace(/<script[\s\S]*?<\/script>/gi, '');
    const tables = html.match(/<table[\s\S]*?<\/table>/gi) || [html];
    const sheets = [];
    tables.forEach((tbl, idx) => {
      const matrix = [];
      const trRe = /<tr(?:\s[^>]*)?>([\s\S]*?)<\/tr>/gi;
      let trMatch;
      while ((trMatch = trRe.exec(tbl)) !== null) {
        const rowCells = [];
        const cellRe = /<(?:th|td)(?:\s[^>]*)?>([\s\S]*?)<\/(?:th|td)>/gi;
        let cMatch;
        while ((cMatch = cellRe.exec(trMatch[1])) !== null) {
          rowCells.push(unescapeEntities(cMatch[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()));
        }
        if (rowCells.some((c) => c.length > 0)) matrix.push(rowCells);
      }
      const parsed = rowsToSheet(`Planilha_${idx + 1}`, matrix);
      if (parsed) sheets.push(parsed);
    });
    return { format: 'xls-html', sheets };
  }

  const sampleLines = cleanText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 5);
  let delim = (filename || '').toLowerCase().endsWith('.tsv') ? '\t' : ',';
  if (!(filename || '').toLowerCase().endsWith('.tsv')) {
    let bestScore = -1;
    for (const candidate of [';', '\t', ',']) {
      const counts = sampleLines.map((line) => {
        let inQuotes = false;
        let cnt = 0;
        for (let i = 0; i < line.length; i += 1) {
          if (line[i] === '"') inQuotes = !inQuotes;
          else if (line[i] === candidate && !inQuotes) cnt += 1;
        }
        return cnt;
      });
      const total = counts.reduce((a, b) => a + b, 0);
      const min = counts.length ? Math.min(...counts) : 0;
      const score = (min > 0 ? 100 : 0) + total;
      if (score > bestScore && total > 0) {
        bestScore = score;
        delim = candidate;
      }
    }
  }

  const matrix = [];
  let row = [];
  let cell = '';
  let inQuotes = false;
  for (let i = 0; i < cleanText.length; i += 1) {
    const ch = cleanText[i];
    if (ch === '"') {
      if (inQuotes && cleanText[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delim && !inQuotes) {
      row.push(cell);
      cell = '';
    } else if ((ch === '\n' || ch === '\r') && !inQuotes) {
      if (ch === '\r' && cleanText[i + 1] === '\n') i += 1;
      row.push(cell);
      if (row.some((c) => c.trim().length > 0)) matrix.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    if (row.some((c) => c.trim().length > 0)) matrix.push(row);
  }
  const sheet = rowsToSheet('Dados', matrix);
  return {
    format: delim === '\t' ? 'tsv' : 'csv',
    sheets: sheet ? [sheet] : [],
  };
}

export function parsePriceToCents(raw) {
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw < 0) return 0;
    return Math.round(raw * 100);
  }
  const str = String(raw ?? '').trim();
  if (!str) return 0;
  const cleaned = str.replace(/[^\d.,-]/g, '');
  if (!cleaned || cleaned === '-') return 0;

  const hasComma = cleaned.includes(',');
  const hasDot = cleaned.includes('.');
  let normalized = cleaned;

  if (hasComma && hasDot) {
    normalized =
      cleaned.lastIndexOf(',') > cleaned.lastIndexOf('.')
        ? cleaned.replace(/\./g, '').replace(',', '.')
        : cleaned.replace(/,/g, '');
  } else if (hasComma) {
    normalized = /^\d{1,3}(,\d{3})+$/.test(cleaned)
      ? cleaned.replace(/,/g, '')
      : cleaned.replace(',', '.');
  } else if (hasDot) {
    if (/^\d{1,3}(\.\d{3})+$/.test(cleaned) && !/^0\.\d+$/.test(cleaned)) {
      normalized = cleaned.replace(/\./g, '');
    }
  }

  const parsed = Number(normalized);
  if (!Number.isFinite(parsed) || parsed < 0) return 0;
  return Math.round(parsed * 100);
}

export function parseSpreadsheetPriceToCents(raw, columnName = '') {
  const header = String(columnName).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const parsed = parsePriceToCents(raw);
  return /\b(centavos|cents)\b/.test(header) ? Math.round(parsed / 100) : parsed;
}
