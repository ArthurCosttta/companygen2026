import { useCallback, useState } from 'react';
import { authenticatedFetch } from '@/services/supabase-client';
import { workspaceUser } from '@/services/local-storage';
import {
  recordTelemetryBreadcrumb,
  updateTelemetryAppContext,
} from '@/utils/crash-telemetry';

export type SpreadsheetRole = 'catalog' | 'price_variant' | 'stock' | 'shipping' | 'promotion';

export const MAX_SPREADSHEET_FILES = 5;
export const MAX_SPREADSHEET_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_SPREADSHEET_BATCH_BYTES = 25 * 1024 * 1024;

export interface QueuedSpreadsheetItem {
  id: string;
  filename: string;
  role: SpreadsheetRole;
  bytes: number;
  base64Content: string;
  sheetName?: string;
}

export interface CatalogConflictCandidate {
  value: string;
  source: { fileId: string; sheet: string; row: number; column: string };
}

export interface CatalogConflictItem {
  id: string;
  sku: string | null;
  field: string;
  candidates: CatalogConflictCandidate[];
  status: 'unresolved' | 'resolved';
  resolution: string | null;
}

export interface NormalizedCatalogProduct {
  sku: string;
  productId: string;
  name: string;
  categoryId: string;
  brand: string | null;
  description: string | null;
  variantLabel: string | null;
  priceCents: number | null;
  priceStatus: 'confirmed' | 'estimated' | 'unknown';
  stockQty: number | null;
  stockTracked: boolean;
}

export interface NormalizedCatalogDoc {
  schemaVersion: 'cg/1.0';
  storeId: string;
  revision: string;
  files: Array<{ id: string; name: string; role: SpreadsheetRole; sha256: string }>;
  products: NormalizedCatalogProduct[];
  categories: Array<{ id: string; label: string }>;
  shipping: Array<{ id: string; area: string; priceCents: number }>;
  promotions: Array<{ id: string; title: string; skus: string[] }>;
  conflicts: CatalogConflictItem[];
}

export interface EnrichedSkuItem {
  sku: string;
  resumoComercial: string;
  complementaresSkus: string[];
  mensagensWhatsApp: {
    apresentacao: string;
    tirarDuvida: string;
    recomendarUso: string;
    sugestaoComplementar: string;
    conducaoCompra: string;
  };
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function inferRoleFromFilename(name: string): SpreadsheetRole {
  const clean = name.toLowerCase();
  if (/frete|entrega|bairro|envio|ship/i.test(clean)) return 'shipping';
  if (/promo|oferta|desconto|campanha/i.test(clean)) return 'promotion';
  if (/estoque|saldo|inventario|stock/i.test(clean)) return 'stock';
  if (/preco|tabela|variac/i.test(clean)) return 'price_variant';
  return 'catalog';
}

export function useMultiSpreadsheetQueue(ownerUser?: string) {
  const [queue, setQueue] = useState<QueuedSpreadsheetItem[]>([]);
  const [catalogDoc, setCatalogDoc] = useState<NormalizedCatalogDoc | null>(null);
  const [enrichedItems, setEnrichedItems] = useState<EnrichedSkuItem[]>([]);
  const [ingesting, setIngesting] = useState(false);
  const [enriching, setEnriching] = useState(false);
  const [canUndo, setCanUndo] = useState(false);
  const [queueError, setQueueError] = useState<string | null>(null);
  const [enrichSummary, setEnrichSummary] = useState<{
    processedCount: number;
    totalProducts: number;
    coveragePercent: number;
  } | null>(null);

  const enqueueFiles = useCallback(async (fileList: FileList | File[]) => {
    setQueueError(null);
    const incoming = Array.from(fileList || []);
    if (incoming.length === 0) return;

    if (queue.length + incoming.length > MAX_SPREADSHEET_FILES) {
      setQueueError(`Você pode enviar até ${MAX_SPREADSHEET_FILES} planilhas por vez.`);
      return;
    }

    let runningBytes = queue.reduce((sum, item) => sum + item.bytes, 0);
    const added: QueuedSpreadsheetItem[] = [];

    for (const file of incoming) {
      if (file.size > MAX_SPREADSHEET_FILE_BYTES) {
        setQueueError(`A planilha "${file.name}" passa de 10 MB.`);
        return;
      }
      runningBytes += file.size;
      if (runningBytes > MAX_SPREADSHEET_BATCH_BYTES) {
        setQueueError('A soma dos arquivos passa de 25 MB no lote.');
        return;
      }
      const bytes = new Uint8Array(await file.arrayBuffer());
      added.push({
        id: `q_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        filename: file.name,
        role: inferRoleFromFilename(file.name),
        bytes: file.size,
        base64Content: uint8ToBase64(bytes),
      });
    }

    setQueue((prev) => [...prev, ...added].slice(0, MAX_SPREADSHEET_FILES));
    recordTelemetryBreadcrumb('action', `Adicionou ${added.length} planilha(s) na fila`, {
      phase: 'F0_SPREADSHEET',
    });
  }, [queue]);

  const setItemRole = useCallback((id: string, role: SpreadsheetRole) => {
    setQueue((prev) => prev.map((it) => (it.id === id ? { ...it, role } : it)));
  }, []);

  const removeQueueItem = useCallback((id: string) => {
    setQueue((prev) => prev.filter((it) => it.id !== id));
    setQueueError(null);
  }, []);

  const ingestQueue = useCallback(async () => {
    if (queue.length === 0) return null;
    setIngesting(true);
    setQueueError(null);
    try {
      const owner = ownerUser || workspaceUser();
      const res = await authenticatedFetch(
        '/api/workspace/catalog/ingest',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            files: queue.map((q) => ({
              id: q.id,
              filename: q.filename,
              role: q.role,
              base64Content: q.base64Content,
              ...(q.sheetName ? { sheetName: q.sheetName } : {}),
            })),
          }),
        },
        owner,
      );
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) {
        throw new Error(json?.error || 'Não foi possível unificar as planilhas.');
      }
      setCatalogDoc(json.catalog);
      setCanUndo(true);
      updateTelemetryAppContext({
        catalogRevision: json.catalog?.revision,
        productsCount: json.catalog?.products?.length || 0,
      });
      return json.catalog as NormalizedCatalogDoc;
    } catch (err) {
      setQueueError(err instanceof Error ? err.message : 'Erro ao processar planilhas.');
      return null;
    } finally {
      setIngesting(false);
    }
  }, [ownerUser, queue]);

  const resolveConflict = useCallback(async (conflictId: string, chosenValue: string) => {
    setQueueError(null);
    try {
      const owner = ownerUser || workspaceUser();
      const res = await authenticatedFetch(
        '/api/workspace/catalog/resolve-conflicts',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ resolutions: { [conflictId]: chosenValue } }),
        },
        owner,
      );
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) {
        throw new Error(json?.error || 'Erro ao aplicar escolha.');
      }
      setCatalogDoc(json.catalog);
      updateTelemetryAppContext({ catalogRevision: json.catalog?.revision });
    } catch (err) {
      setQueueError(err instanceof Error ? err.message : 'Erro ao resolver conflito.');
    }
  }, [ownerUser]);

  const undoLastIngest = useCallback(async () => {
    setQueueError(null);
    try {
      const owner = ownerUser || workspaceUser();
      const res = await authenticatedFetch(
        '/api/workspace/catalog/undo',
        { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' },
        owner,
      );
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) {
        throw new Error(json?.error || 'Sem versão anterior para restaurar.');
      }
      setCatalogDoc(json.catalog);
      setCanUndo(false);
    } catch (err) {
      setQueueError(err instanceof Error ? err.message : 'Não foi possível desfazer.');
    }
  }, [ownerUser]);

  const run100PercentEnrich = useCallback(async () => {
    setEnriching(true);
    setQueueError(null);
    try {
      const owner = ownerUser || workspaceUser();
      const res = await authenticatedFetch(
        '/api/workspace/catalog/enrich-batch',
        { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' },
        owner,
      );
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) {
        throw new Error(json?.error || 'Não foi possível analisar os produtos.');
      }
      setEnrichedItems(Array.isArray(json.enriched?.items) ? json.enriched.items : []);
      setEnrichSummary({
        processedCount: Number(json.processedCount || 0),
        totalProducts: Number(json.totalProducts || 0),
        coveragePercent: Number(json.coveragePercent || 100),
      });
    } catch (err) {
      setQueueError(err instanceof Error ? err.message : 'Falha na análise do catálogo.');
    } finally {
      setEnriching(false);
    }
  }, [ownerUser]);

  return {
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
  };
}
