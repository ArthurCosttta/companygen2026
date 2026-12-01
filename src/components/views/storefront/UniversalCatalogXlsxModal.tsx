import { useEffect, useRef, useState } from 'react';
import { authenticatedFetch } from '@/services/supabase-client';
import { workspaceUser } from '@/services/local-storage';
import {
  buildXlsxUint8Array,
  parsePriceToCents,
  parseUniversalSpreadsheet,
} from '@/utils/xlsx-io';
import {
  buildDefaultMensagemMolde,
  formatCurrencyBRL,
  type CatalogItemType,
  type CatalogProduct,
} from '@/schemas/profile.schema';
import { normalizeSpreadsheetItemType } from '@/schemas/formula-v9.schema';
import {
  useMultiSpreadsheetQueue,
  type NormalizedCatalogProduct,
  type SpreadsheetRole,
} from '@/hooks/useMultiSpreadsheetQueue';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  RotateCcw,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';

export interface TransformedCatalogProduct {
  sku: string;
  name: string;
  category: string;
  price_cents: number;
  price_brl: string;
  description: string;
  variants: string[];
  stock_qty: number;
  imageUrl?: string;
  itemType?: CatalogItemType;
  prazoOuDuracao?: string;
  itensInclusosKit?: string[];
  mensagemMolde?: string;
  active: boolean;
}

export interface ColumnMappingEntry {
  targetField: string;
  sourceColumn: string | null;
  sourceIndex: number;
  detectedBy: string;
}

interface TransformCatalogResponse {
  ok: boolean;
  modelUsed: string;
  usedFallback: boolean;
  format?: string;
  columnMapping: {
    nameCol: string | null;
    priceCol: string | null;
    categoryCol: string | null;
    descriptionCol: string | null;
    variationCol: string | null;
    skuCol: string | null;
    stockCol: string | null;
    suggestedCategoryFixes?: Record<string, string>;
    mappings?: ColumnMappingEntry[];
  };
  totalRows: number;
  products: TransformedCatalogProduct[];
  xlsxBase64: string;
  filename: string;
}

export interface UniversalCatalogXlsxModalProps {
  open: boolean;
  onClose?: () => void;
  onOpenChange?: (open: boolean) => void;
  onImportProducts: (products: CatalogProduct[]) => void | Promise<void>;
  ownerUser?: string;
  businessModel?: 'produtos' | 'servicos' | 'hibrido';
}

function toCatalogProductList(items: TransformedCatalogProduct[]): CatalogProduct[] {
  const now = new Date().toISOString();
  return items.map((item, idx) => {
    const variation = item.variants?.length ? item.variants.join(' / ') : 'Padrão';
    const itemType: CatalogItemType = item.itemType || 'produto_fisico';
    const prazoOuDuracao = item.prazoOuDuracao || '';
    const itensInclusosKit = Array.isArray(item.itensInclusosKit) ? item.itensInclusosKit : [];
    const mensagemMolde =
      String(item.mensagemMolde || '').trim() ||
      buildDefaultMensagemMolde({
        name: item.name,
        priceCents: item.price_cents,
        variation,
        itemType,
        prazoOuDuracao,
        itensInclusosKit,
      });

    return {
      id: `${item.sku || 'item'}-${idx + 1}`.toLowerCase().replace(/[^a-z0-9-_]+/g, '-'),
      sku: item.sku,
      name: item.name,
      category: item.category || 'Geral',
      description: item.description || item.name,
      priceCents: item.price_cents,
      variation,
      stock: Number.isFinite(item.stock_qty) ? item.stock_qty : 0,
      active: item.active !== false,
      imageUrl: String(item.imageUrl || '').trim(),
      approvedAsset: Boolean(item.imageUrl && !String(item.imageUrl).startsWith('data:image/svg+xml')),
      itemType,
      prazoOuDuracao,
      itensInclusosKit,
      mensagemMolde,
      updatedAt: now,
    };
  });
}

const TARGET_FIELD_LABEL: Record<string, string> = {
  name: 'Nome do Produto',
  price: 'Preço (Centavos / R$)',
  category: 'Categoria',
  description: 'Descrição',
  variation: 'Variações / Grade',
  sku: 'SKU / Código',
  stock: 'Estoque',
};

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function downloadBase64Xlsx(base64: string, filename: string) {
  const clean = base64.replace(/^data:[^;]+;base64,/, '');
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  const blob = new Blob([bytes], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function normalizeHeader(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

async function localFallbackTransform(
  bytes: Uint8Array,
  filename: string,
  businessModel: 'produtos' | 'servicos' | 'hibrido' = 'produtos'
): Promise<TransformCatalogResponse> {
  const parsed = await parseUniversalSpreadsheet(bytes, filename);
  const sheet = parsed.sheets[0];
  if (!sheet) {
    throw new Error('Nenhuma planilha com dados encontrada no arquivo enviado.');
  }

  const normalized = sheet.headers.map(normalizeHeader);
  const findCol = (patterns: RegExp[]) => {
    for (const re of patterns) {
      const idx = normalized.findIndex(h => re.test(h));
      if (idx >= 0) return sheet.headers[idx];
    }
    return null;
  };

  const nameCol =
    findCol([
      /\b(nome|produto|titulo|mercadoria|servico|cardapio|prato|name|title|product)\b/,
      /^(?!.*\b(id|cod|codigo|ref|sku)\b).*\b(peca|item|desc)\b/,
    ]) ||
    sheet.headers[0] ||
    null;
  const priceCol = findCol([/\b(preco|valor|price|unit|custo|venda|vlr|r)\b/]);
  const categoryCol = findCol([/\b(categoria|grupo|departamento|linha|colecao|secao|category)\b/]);
  const descriptionCol = findCol([/\b(obs|detalhes|descricao|especificacao|ingredientes|porcao|composicao|description)\b/]);
  const variationCol = findCol([/\b(variacao|variacoes|grade|tam|tamanho|cor|sabor|opcao|opcoes|peso|medida)\b/]);
  const skuCol = findCol([/\b(sku|codigo|cod|ref|referencia)\b/, /\b(id_item|id)\b/]);
  const stockCol = findCol([/\b(estoque|qtd|quantidade|saldo|disponivel|stock)\b/]);
  const imageCol = findCol([/\b(imagem|image|foto|photo|url|img|picture|thumbnail|image_url|imageurl)\b/]);

  const idxOf = (col: string | null) => (col ? sheet.headers.indexOf(col) : -1);
  const products: TransformedCatalogProduct[] = [];

  sheet.rows.forEach((row, idx) => {
    const nIdx = idxOf(nameCol);
    const name = (nIdx >= 0 ? row[nIdx] : '').trim();
    if (!name) return;
    const pIdx = idxOf(priceCol);
    const priceCents = parsePriceToCents(pIdx >= 0 ? row[pIdx] : '');
    const cIdx = idxOf(categoryCol);
    const dIdx = idxOf(descriptionCol);
    const vIdx = idxOf(variationCol);
    const sIdx = idxOf(skuCol);
    const qIdx = idxOf(stockCol);
    const imgIdx = idxOf(imageCol);
    const rawImage = (imgIdx >= 0 ? row[imgIdx] : '').trim();
    const safeImageUrl = /^https?:\/\/|^data:image\/(?!svg\+xml)/i.test(rawImage) ? rawImage : '';
    const rawVar = (vIdx >= 0 ? row[vIdx] : '').trim();
    const qtyParsed = parseInt(((qIdx >= 0 ? row[qIdx] : '') || '').replace(/\D/g, ''), 10);

    const itemName = name;
    const itemCat = (cIdx >= 0 ? row[cIdx] : '').trim() || 'Geral';
    const itemDesc = (dIdx >= 0 ? row[dIdx] : '').trim() || name;
    const inferredType: CatalogItemType = normalizeSpreadsheetItemType({
      name: itemName,
      category: itemCat,
      description: itemDesc,
      defaultBusinessModel: businessModel,
      sourceHint: filename,
    }) as CatalogItemType;
    const variantsList = rawVar ? rawVar.split(/[,;|/]+/).map(x => x.trim()).filter(Boolean) : [];
    const varLabel = variantsList.length ? variantsList.join(' / ') : 'Padrão';

    products.push({
      sku: (sIdx >= 0 ? row[sIdx] : '').trim() || `ITEM-${String(idx + 1).padStart(3, '0')}`,
      name: itemName,
      category: itemCat,
      price_cents: priceCents,
      price_brl: `R$ ${(priceCents / 100).toFixed(2).replace('.', ',')}`,
      description: itemDesc,
      variants: variantsList,
      stock_qty: Number.isFinite(qtyParsed) ? qtyParsed : 10,
      imageUrl: safeImageUrl,
      itemType: inferredType,
      prazoOuDuracao: '',
      itensInclusosKit: [],
      mensagemMolde: buildDefaultMensagemMolde({
        name: itemName,
        priceCents,
        variation: varLabel,
        itemType: inferredType,
      }),
      active: true,
    });
  });

  const outBytes = await buildXlsxUint8Array([
    {
      name: 'Catalogo_Padronizado',
      headers: ['SKU', 'Nome', 'Categoria', 'Preco_BRL', 'Preco_Centavos', 'Descricao', 'Variacoes', 'Estoque'],
      rows: products.map(p => [
        p.sku,
        p.name,
        p.category,
        p.price_brl,
        p.price_cents,
        p.description,
        p.variants.join(', '),
        p.stock_qty,
      ]),
    },
  ]);

  const mappings: ColumnMappingEntry[] = [
    { targetField: 'name', sourceColumn: nameCol, sourceIndex: idxOf(nameCol), detectedBy: 'deterministic' },
    { targetField: 'price', sourceColumn: priceCol, sourceIndex: idxOf(priceCol), detectedBy: 'deterministic' },
    { targetField: 'category', sourceColumn: categoryCol, sourceIndex: idxOf(categoryCol), detectedBy: 'deterministic' },
    { targetField: 'description', sourceColumn: descriptionCol, sourceIndex: idxOf(descriptionCol), detectedBy: 'deterministic' },
    { targetField: 'variation', sourceColumn: variationCol, sourceIndex: idxOf(variationCol), detectedBy: 'deterministic' },
    { targetField: 'sku', sourceColumn: skuCol, sourceIndex: idxOf(skuCol), detectedBy: 'deterministic' },
    { targetField: 'stock', sourceColumn: stockCol, sourceIndex: idxOf(stockCol), detectedBy: 'deterministic' },
  ];

  return {
    ok: true,
    modelUsed: 'deterministic-browser-fallback',
    usedFallback: true,
    format: parsed.format,
    columnMapping: {
      nameCol,
      priceCol,
      categoryCol,
      descriptionCol,
      variationCol,
      skuCol,
      stockCol,
      mappings,
    },
    totalRows: products.length,
    products,
    xlsxBase64: uint8ToBase64(outBytes),
    filename: 'catalogo_padronizado_companygen.xlsx',
  };
}

const SPREADSHEET_ROLE_OPTIONS: Array<{ id: SpreadsheetRole; label: string }> = [
  { id: 'catalog', label: 'Catálogo' },
  { id: 'price_variant', label: 'Preços / Grade' },
  { id: 'stock', label: 'Estoque' },
  { id: 'shipping', label: 'Frete' },
  { id: 'promotion', label: 'Promoções' },
];

function normalizedDocToCatalogProducts(
  items: NormalizedCatalogProduct[],
  enrichedBySku: Map<string, { resumoComercial?: string; mensagensWhatsApp?: { apresentacao?: string } }>,
): CatalogProduct[] {
  const now = new Date().toISOString();
  return items.map((item, idx) => {
    const rich = enrichedBySku.get(item.sku);
    const priceCents = item.priceCents ?? 0;
    const variation = item.variantLabel || 'Padrão';
    const itemImageUrl = String((item as { imageUrl?: string }).imageUrl || '').trim();
    return {
      id: item.productId || `${item.sku}-${idx + 1}`.toLowerCase().replace(/[^a-z0-9-_]+/g, '-'),
      sku: item.sku,
      name: item.name,
      category: item.categoryId || 'Geral',
      description: rich?.resumoComercial || item.description || item.name,
      priceCents,
      variation,
      stock: item.stockTracked && item.stockQty !== null ? item.stockQty : 0,
      active: true,
      imageUrl: itemImageUrl,
      approvedAsset: Boolean(itemImageUrl && !itemImageUrl.startsWith('data:image/svg+xml')),
      itemType: 'produto_fisico',
      mensagemMolde:
        rich?.mensagensWhatsApp?.apresentacao ||
        buildDefaultMensagemMolde({
          name: item.name,
          priceCents,
          variation,
          itemType: 'produto_fisico',
        }),
      updatedAt: now,
    };
  });
}

export function UniversalCatalogXlsxModal({
  open,
  onClose,
  onOpenChange,
  onImportProducts,
  ownerUser,
  businessModel = 'produtos',
}: UniversalCatalogXlsxModalProps) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [entered, setEntered] = useState(false);
  const [loading, setLoading] = useState(false);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sourceFilename, setSourceFilename] = useState('');
  const [result, setResult] = useState<TransformCatalogResponse | null>(null);

  const {
    queue,
    catalogDoc,
    enrichedItems,
    enrichSummary,
    ingesting,
    enriching,
    canUndo,
    queueError,
    enqueueFiles,
    setItemRole,
    removeQueueItem,
    ingestQueue,
    resolveConflict,
    undoLastIngest,
    run100PercentEnrich,
  } = useMultiSpreadsheetQueue(ownerUser);

  const handleClose = () => {
    onClose?.();
    onOpenChange?.(false);
  };

  useEffect(() => {
    if (!open) {
      setEntered(false);
      return;
    }
    const raf = requestAnimationFrame(() => setEntered(true));
    return () => cancelAnimationFrame(raf);
  }, [open]);

  if (!open) return null;

  const processSpreadsheet = async (bytes: Uint8Array, filename: string) => {
    setLoading(true);
    setError(null);
    setSourceFilename(filename);

    try {
      const base64Content = uint8ToBase64(bytes);
      const owner = ownerUser || workspaceUser();
      const response = await authenticatedFetch(
        '/api/ai/spreadsheet/transform-catalog',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ filename, base64Content, businessModel }),
        },
        owner
      );

      if (response.ok) {
        const data = (await response.json()) as TransformCatalogResponse;
        setResult(data);
        return;
      }

      if (response.status === 404 || response.status >= 500) {
        const fallbackData = await localFallbackTransform(bytes, filename, businessModel);
        setResult(fallbackData);
        return;
      }

      const errPayload = (await response.json().catch(() => ({}))) as { error?: string; message?: string };
      throw new Error(errPayload.error || errPayload.message || `Falha HTTP ${response.status}`);
    } catch (err) {
      try {
        const fallbackData = await localFallbackTransform(bytes, filename, businessModel);
        setResult(fallbackData);
      } catch (innerErr) {
        setError(innerErr instanceof Error ? innerErr.message : String(err));
      }
    } finally {
      setLoading(false);
    }
  };

  const handleFilesSelected = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    await enqueueFiles(fileList);
    if (fileList.length === 1 && queue.length === 0) {
      const first = fileList[0];
      const buf = await first.arrayBuffer();
      await processSpreadsheet(new Uint8Array(buf), first.name);
    }
    if (fileRef.current) fileRef.current.value = '';
  };

  const handleLoadComplexSample = async () => {
    const sampleBytes = await buildXlsxUint8Array([
      {
        name: 'Fornecedor_Bruto',
        headers: [
          'Cod Ref',
          'Desc. do Produto / Item',
          'Categoria Fornecedor',
          'Valor Unit. (R$)',
          'Grade / Tam',
          'Obs Técnica',
          'Saldo Qtd',
        ],
        rows: [
          ['FORN-901', 'Cesta Café Artesanal Manhã', 'Kits e Cestas', 'R$ 189,90', 'P / M / G', 'Caixa kraft com laço e cartão personalizado', 18],
          ['FORN-902', 'Conjunto Xícaras Porcelana Fosca', 'Mesa Posta', '1290.50', 'Preto / Areia', 'Jogo com 6 peças esmaltadas à mão', 7],
          ['FORN-903', 'Vela Aromática Lavanda 220g', 'Aromas', '49,90', '220g / Refil', 'Cera vegetal de coco e pavio de algodão', 42],
          ['FORN-904', 'Sabonete Líquido Botânico Alecrim', 'Banho e Cuidado', 'R$ 64,00', '300ml', 'Frasco âmbar reutilizável', 25],
          ['FORN-905', 'Caneca Cerâmica Pintada à Mão', 'Mesa Posta', '79,50', 'Azul / Terracota', 'Alta resistência térmica 320ml', 31],
          ['FORN-906', 'Difusor de Ambientes Capim-Limão', 'Aromas', '119.00', '250ml', 'Acompanha 6 varetas de fibra preta', 14],
        ],
      },
    ]);
    await processSpreadsheet(sampleBytes, 'fornecedor_catalogo_complexo.xlsx');
  };

  const handleLoadMultiSampleConflict = async () => {
    const sheetCatalog = await buildXlsxUint8Array([
      {
        name: 'Catalogo_Principal',
        headers: ['SKU', 'Produto', 'Categoria', 'Preco', 'Estoque'],
        rows: [
          ['0042', 'Vela Lavanda Artesanal 220g', 'Aromas', '49,90', 30],
          ['0091', 'Difusor Capim-Limão 250ml', 'Aromas', '119,00', 12],
        ],
      },
    ]);
    const sheetPromoPrice = await buildXlsxUint8Array([
      {
        name: 'Tabela_Atualizada',
        headers: ['SKU', 'Produto', 'Preco', 'Saldo'],
        rows: [
          ['0042', 'Vela Lavanda Artesanal 220g', '44,90', 22],
          ['0091', 'Difusor Capim-Limão 250ml', '119,00', 12],
        ],
      },
    ]);
    const fileA = new File([sheetCatalog as unknown as BlobPart], 'catalogo_loja.xlsx');
    const fileB = new File([sheetPromoPrice as unknown as BlobPart], 'tabela_precos_atualizada.xlsx');
    await enqueueFiles([fileA, fileB]);
  };

  const handleImportToStore = async () => {
    const enrichedMap = new Map(enrichedItems.map((it) => [it.sku, it]));
    const hasNormalized = Boolean(catalogDoc && catalogDoc.products.length > 0);
    if (!hasNormalized && !result?.products.length) return;
    setImporting(true);
    try {
      const payload = hasNormalized
        ? normalizedDocToCatalogProducts(catalogDoc!.products, enrichedMap)
        : toCatalogProductList(result!.products);
      await onImportProducts(payload);
      handleClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao importar produtos na loja.');
    } finally {
      setImporting(false);
    }
  };

  const mappingEntries: ColumnMappingEntry[] = result?.columnMapping.mappings || [
    { targetField: 'name', sourceColumn: result?.columnMapping.nameCol || null, sourceIndex: 0, detectedBy: 'ai' },
    { targetField: 'price', sourceColumn: result?.columnMapping.priceCol || null, sourceIndex: 1, detectedBy: 'ai' },
    { targetField: 'category', sourceColumn: result?.columnMapping.categoryCol || null, sourceIndex: 2, detectedBy: 'ai' },
    { targetField: 'description', sourceColumn: result?.columnMapping.descriptionCol || null, sourceIndex: 3, detectedBy: 'ai' },
    { targetField: 'variation', sourceColumn: result?.columnMapping.variationCol || null, sourceIndex: 4, detectedBy: 'ai' },
    { targetField: 'sku', sourceColumn: result?.columnMapping.skuCol || null, sourceIndex: 5, detectedBy: 'ai' },
    { targetField: 'stock', sourceColumn: result?.columnMapping.stockCol || null, sourceIndex: 6, detectedBy: 'ai' },
  ];

  const activeError = queueError || error;
  const unresolvedConflicts = (catalogDoc?.conflicts || []).filter((c) => c.status === 'unresolved');
  const importableCount = catalogDoc?.products.length || result?.products.length || 0;

  return (
    <div
      data-testid="tela-08-xls-universal-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/25 p-3 sm:p-6"
      style={{
        opacity: entered ? 1 : 0,
        transition: 'opacity 180ms cubic-bezier(0.22, 1, 0.36, 1)',
      }}
      onMouseDown={e => {
        if (e.target === e.currentTarget) handleClose();
      }}
      onKeyDown={e => {
        if (e.key === 'Escape') handleClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Importador de Planilhas do Catálogo"
        className="w-full max-w-5xl max-h-[92vh] flex flex-col rounded-2xl border border-[#E2E8F0] bg-white text-[#0F172A] shadow-lg overflow-hidden"
        style={{
          transform: entered
            ? 'translate3d(0, 0, 0) scale3d(1, 1, 1)'
            : 'translate3d(0, 12px, 0) scale3d(0.985, 0.985, 1)',
          transition: 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1), opacity 220ms ease',
          willChange: 'transform, opacity',
        }}
      >
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E8F0] bg-[#F8FAFC] px-5 py-4">
          <div className="min-w-0">
            <h2 className="text-lg font-extrabold text-[#0F172A] flex items-center gap-2">
              <FileSpreadsheet className="w-5 h-5 text-[#0B4DB8]" />
              Importar Planilhas do Catálogo (até 5 arquivos)
            </h2>
            <p className="text-xs text-[#475569] mt-0.5">
              Envie catálogo, preços, estoque, frete ou promoções em .xlsx, .xls, .csv ou .tsv (máx. 10 MB/arquivo · 25 MB no lote).
            </p>
          </div>

          <button
            type="button"
            onClick={handleClose}
            aria-label="Fechar janela"
            className="min-h-[44px] rounded-xl border border-[#E2E8F0] bg-white px-4 text-xs font-bold text-[#0F172A] hover:bg-slate-50 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <X className="w-4 h-4" />
            Fechar
          </button>
        </header>

        <div className="flex-1 min-h-0 overflow-y-auto p-5 space-y-5 bg-white">
          {/* Upload múltiplo 1..5 + Exemplos */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-stretch">
            <div className="md:col-span-7 rounded-2xl border-2 border-dashed border-[#CBD5E1] hover:border-[#0B4DB8] bg-[#F8FAFC] p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
              <div className="space-y-1">
                <p className="text-xs font-bold text-[#0F172A]">
                  Adicionar planilhas na fila ({queue.length}/5 arquivos)
                </p>
                <p className="text-[11px] text-[#475569]">
                  {sourceFilename
                    ? `Último arquivo lido: ${sourceFilename}`
                    : 'Você pode enviar 1 arquivo único ou combinar até 5 tabelas.'}
                </p>
              </div>
              <input
                ref={fileRef}
                data-testid="xlsx-catalog-upload-input"
                type="file"
                multiple
                accept=".xlsx,.xls,.csv,.tsv"
                className="hidden"
                onChange={e => void handleFilesSelected(e.target.files)}
              />
              <button
                type="button"
                disabled={loading || ingesting || queue.length >= 5}
                onClick={() => fileRef.current?.click()}
                className="shrink-0 min-h-[44px] rounded-xl border border-[#CBD5E1] bg-white hover:border-[#0B4DB8] px-4 text-xs font-bold text-[#0F172A] inline-flex items-center gap-2 cursor-pointer"
              >
                <Upload className="w-4 h-4 text-[#0B4DB8]" />
                {loading ? 'Lendo...' : 'Escolher Arquivos'}
              </button>
            </div>

            <div className="md:col-span-5 flex flex-col gap-2">
              <button
                type="button"
                data-testid="load-complex-xlsx-sample-btn"
                disabled={loading}
                onClick={() => void handleLoadComplexSample()}
                className="min-h-[44px] rounded-xl border border-[#CBD5E1] bg-[#F8FAFC] hover:border-[#0B4DB8] px-4 py-2 text-left flex items-center justify-between gap-3 cursor-pointer"
              >
                <div className="text-xs font-bold text-[#0F172A]">
                  Carregar Planilha Externa de Exemplo (.XLSX Complexo)
                </div>
                <Sparkles className="w-4 h-4 shrink-0 text-[#0B4DB8]" />
              </button>

              <button
                type="button"
                data-testid="load-multi-xlsx-sample-btn"
                disabled={loading || ingesting}
                onClick={() => void handleLoadMultiSampleConflict()}
                className="min-h-[44px] rounded-xl border border-[#E2E8F0] bg-white hover:border-[#0B4DB8] px-4 py-2 text-left flex items-center justify-between gap-3 cursor-pointer"
              >
                <span className="text-xs font-semibold text-[#334155]">
                  Simular 2 Planilhas + Conflito de Preço
                </span>
                <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600" />
              </button>
            </div>
          </div>

          {activeError && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-800">
              {activeError}
            </div>
          )}

          {/* Fila de 1..5 planilhas */}
          {queue.length > 0 && (
            <section data-testid="multi-xlsx-queue-panel" className="rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-bold text-[#0F172A]">
                  Planilhas selecionadas ({queue.length}/5)
                </h3>
                <div className="flex flex-wrap items-center gap-2">
                  {canUndo && (
                    <button
                      type="button"
                      onClick={() => void undoLastIngest()}
                      className="min-h-[44px] rounded-xl border border-[#CBD5E1] bg-white px-3 text-xs font-semibold text-[#334155] hover:bg-slate-50 inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      Desfazer última unificação
                    </button>
                  )}
                  <button
                    type="button"
                    data-testid="ingest-multi-xlsx-btn"
                    disabled={ingesting}
                    onClick={() => void ingestQueue()}
                    className="min-h-[44px] rounded-xl bg-[#0B4DB8] hover:bg-[#083B9A] disabled:opacity-40 px-4 text-xs font-bold text-white inline-flex items-center gap-2 cursor-pointer"
                  >
                    {ingesting ? 'Unificando...' : 'Unificar Planilhas no Catálogo'}
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                {queue.map((item) => (
                  <div key={item.id} className="rounded-xl border border-[#E2E8F0] bg-white p-3 flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-[#0F172A] truncate">{item.filename}</p>
                      <p className="text-[11px] text-[#64748B]">{(item.bytes / 1024).toFixed(1)} KB</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {SPREADSHEET_ROLE_OPTIONS.map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setItemRole(item.id, opt.id)}
                          className={`min-h-[36px] px-2.5 rounded-lg border text-[11px] font-semibold cursor-pointer ${
                            item.role === opt.id
                              ? 'border-[#0B4DB8] bg-[#EFF6FF] text-[#0B4DB8]'
                              : 'border-[#E2E8F0] bg-white text-[#475569]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                      <button
                        type="button"
                        aria-label={`Remover ${item.filename}`}
                        onClick={() => removeQueueItem(item.id)}
                        className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg border border-[#E2E8F0] text-[#64748B] hover:text-rose-700 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Painel Lado a Lado de Conflitos */}
          {catalogDoc && catalogDoc.conflicts.length > 0 && (
            <section data-testid="catalog-conflicts-panel" className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-bold text-amber-950">
                  Conflitos entre planilhas ({unresolvedConflicts.length} pendente(s))
                </h3>
                <span className="text-[11px] text-amber-800">
                  Escolha qual valor vale sem sobrescrever em silêncio
                </span>
              </div>
              <div className="space-y-2">
                {catalogDoc.conflicts.map((conf) => (
                  <div key={conf.id} className="rounded-xl border border-amber-200 bg-white p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <p className="text-xs font-bold text-[#0F172A]">
                        Código {conf.sku} · {conf.field === 'priceCents' ? 'Preço diferente' : 'Estoque diferente'}
                      </p>
                      <p className="text-[11px] text-[#64748B]">
                        {conf.status === 'resolved' ? 'Resolvido' : 'Escolha o valor oficial:'}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {conf.candidates.map((cand, idx) => {
                        const label = conf.field === 'priceCents'
                          ? formatCurrencyBRL(Number(cand.value))
                          : `${cand.value} un.`;
                        const active = conf.status === 'resolved' && conf.resolution === cand.value;
                        return (
                          <button
                            key={`${conf.id}-${idx}`}
                            type="button"
                            onClick={() => void resolveConflict(conf.id, cand.value)}
                            className={`min-h-[44px] px-3 py-1.5 rounded-xl border text-xs font-bold cursor-pointer ${
                              active
                                ? 'border-[#0B4DB8] bg-[#EFF6FF] text-[#0B4DB8]'
                                : 'border-[#CBD5E1] bg-white text-[#0F172A] hover:border-[#0B4DB8]'
                            }`}
                          >
                            {label} · {cand.source.sheet}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Analisador 100% do Catálogo em Lotes */}
          {catalogDoc && catalogDoc.products.length > 0 && (
            <section data-testid="catalog-100-enrich-panel" className="rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-xs font-bold text-[#0F172A]">
                    Preparar argumentos e respostas para 100% dos produtos ({catalogDoc.products.length} itens)
                  </h3>
                  <p className="text-[11px] text-[#475569]">
                    Percorre todo o catálogo em lotes sem pular nenhum produto, gerando 5 mensagens de atendimento por item.
                  </p>
                </div>
                <button
                  type="button"
                  data-testid="enrich-catalog-100-btn"
                  disabled={enriching}
                  onClick={() => void run100PercentEnrich()}
                  className="min-h-[44px] rounded-xl border border-[#0B4DB8] bg-white hover:bg-[#EFF6FF] px-4 text-xs font-bold text-[#0B4DB8] cursor-pointer"
                >
                  {enriching ? 'Analisando catálogo...' : 'Analisar 100% dos Produtos'}
                </button>
              </div>
              {enrichSummary && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-900">
                  Cobertura concluída: {enrichSummary.processedCount} de {enrichSummary.totalProducts} produtos ({enrichSummary.coveragePercent}%).
                </div>
              )}
              {enrichedItems.length > 0 && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                  {enrichedItems.slice(0, 4).map((it) => (
                    <div key={it.sku} className="rounded-xl border border-[#E2E8F0] bg-white p-3 space-y-1">
                      <p className="text-xs font-bold text-[#0F172A]">{it.sku} — {it.resumoComercial}</p>
                      <p className="text-[11px] text-[#475569]">{it.mensagensWhatsApp.apresentacao}</p>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {result && (
            <div className="space-y-5">
              {/* Auditable Mapping Table */}
              <section className="rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] overflow-hidden">
                <div className="border-b border-[#E2E8F0] bg-white px-4 py-3 flex items-center justify-between">
                  <h3 className="text-xs font-bold text-[#0F172A]">
                    Mapeamento de Colunas Detectado
                  </h3>
                  <span className="text-[11px] font-mono text-[#0B4DB8]">
                    {result.totalRows} produto(s) padronizados
                  </span>
                </div>
                <div className="overflow-x-auto bg-white">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-[#E2E8F0] text-[#64748B]">
                        <th className="px-4 py-2.5 font-semibold">Coluna Original</th>
                        <th className="px-2 py-2.5"></th>
                        <th className="px-4 py-2.5 font-semibold">Campo na Loja</th>
                        <th className="px-4 py-2.5 font-semibold">Origem</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2E8F0]">
                      {mappingEntries.map(entry => (
                        <tr key={entry.targetField}>
                          <td className="px-4 py-2 font-mono text-[#0F172A]">
                            {entry.sourceColumn || <span className="text-[#94A3B8]">(não detectada)</span>}
                          </td>
                          <td className="px-2 py-2 text-[#0B4DB8]">
                            <ArrowRight className="w-3.5 h-3.5" />
                          </td>
                          <td className="px-4 py-2 font-semibold text-[#0F172A]">
                            {TARGET_FIELD_LABEL[entry.targetField] || entry.targetField}
                          </td>
                          <td className="px-4 py-2 text-[11px] text-[#64748B]">
                            {entry.detectedBy}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>

              {/* Normalized Products Preview */}
              <section className="rounded-2xl border border-[#E2E8F0] bg-white overflow-hidden">
                <div className="border-b border-[#E2E8F0] bg-[#F8FAFC] px-4 py-3 flex items-center justify-between">
                  <h3 className="text-xs font-bold text-[#0F172A]">
                    Prévia dos Produtos Padronizados
                  </h3>
                  <span className="text-[11px] text-[#64748B]">
                    Valores em centavos BRL
                  </span>
                </div>
                <div className="max-h-64 overflow-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="sticky top-0 bg-[#F8FAFC] border-b border-[#E2E8F0] text-[#475569]">
                      <tr>
                        <th className="px-4 py-2.5 font-semibold">SKU</th>
                        <th className="px-4 py-2.5 font-semibold">Nome</th>
                        <th className="px-4 py-2.5 font-semibold">Categoria</th>
                        <th className="px-4 py-2.5 font-semibold">Preço</th>
                        <th className="px-4 py-2.5 font-semibold">Variações</th>
                        <th className="px-4 py-2.5 font-semibold text-right">Estoque</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2E8F0]">
                      {result.products.map((prod, idx) => (
                        <tr key={`${prod.sku}-${idx}`} className="hover:bg-slate-50">
                          <td className="px-4 py-2 font-mono text-[11px] text-[#0B4DB8]">{prod.sku}</td>
                          <td className="px-4 py-2 font-semibold text-[#0F172A]">{prod.name}</td>
                          <td className="px-4 py-2 text-[#475569]">{prod.category}</td>
                          <td className="px-4 py-2 font-mono font-bold text-[#0F172A]">{prod.price_brl}</td>
                          <td className="px-4 py-2 text-[#64748B]">
                            {prod.variants.length ? prod.variants.join(', ') : '—'}
                          </td>
                          <td className="px-4 py-2 text-right font-mono text-[#334155]">{prod.stock_qty}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          )}
        </div>

        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E2E8F0] bg-[#F8FAFC] px-5 py-3.5">
          <button
            type="button"
            disabled={!result?.xlsxBase64}
            onClick={() => result && downloadBase64Xlsx(result.xlsxBase64, result.filename)}
            className="min-h-[44px] rounded-xl border border-[#CBD5E1] bg-white hover:border-[#0B4DB8] disabled:opacity-40 px-4 text-xs font-bold text-[#0F172A] inline-flex items-center gap-2 cursor-pointer"
          >
            <Download className="w-4 h-4 text-[#0B4DB8]" />
            Baixar Catálogo Padronizado (.XLSX)
          </button>

          <button
            type="button"
            data-testid="import-standardized-products-btn"
            disabled={importableCount === 0 || importing}
            onClick={() => void handleImportToStore()}
            className="min-h-[44px] rounded-xl bg-[#0B4DB8] hover:bg-[#083B9A] disabled:opacity-40 px-5 text-xs font-bold text-white inline-flex items-center gap-2 transition-colors cursor-pointer"
          >
            <CheckCircle2 className="w-4 h-4" />
            {importing ? 'Importando...' : `Importar Produtos na Loja (${importableCount})`}
          </button>
        </footer>
      </div>
    </div>
  );
}
