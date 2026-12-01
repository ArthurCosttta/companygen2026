import { useCallback, useEffect, useState } from 'react';
import { authenticatedFetch } from '@/services/supabase-client';

export interface CgStorefrontCompiledState {
  schemaVersion: string;
  storeId: string;
  baseRevision: string;
  architectUsed?: string;
  htmlEditor?: string;
  htmlPublic?: string;
  slots?: Array<{ placementId: string; role: string; ratio: string; assetKey: string }>;
  pages?: Array<{ id: string; slug: string; title: string }>;
  extraPages?: Record<string, string>;
  storeBrief?: { paginasSolicitadas?: Array<{ id: string; titulo: string; objetivo?: string }> };
  whatsappPack?: unknown;
  rendererMode?: string;
  blueprint?: unknown;
  promptId?: string | null;
  promptHashes?: { storefront?: string | null; whatsapp?: string | null };
  staleCatalog?: boolean;
  staleWhatsapp?: boolean;
  publishedRevision?: number;
}

const cg1StateMemoryCache = new Map<string, CgStorefrontCompiledState>();

function getCacheKey(ownerId?: string): string {
  return String(ownerId || 'self').trim() || 'self';
}

export async function invalidateAndRecompileCg1(ownerId?: string): Promise<CgStorefrontCompiledState | null> {
  const cacheKey = getCacheKey(ownerId);
  cg1StateMemoryCache.delete(cacheKey);
  if (!ownerId || ownerId === 'default') {
    try {
      window.dispatchEvent(new CustomEvent('companygen:cg1-state-refresh'));
    } catch {}
    return null;
  }
  try {
    const currentRes = await authenticatedFetch('/api/workspace/cg1/state', { method: 'GET' }, ownerId);
    const currentData = await currentRes.json().catch(() => null);
    const currentDoc = currentData?.stateDoc as CgStorefrontCompiledState | undefined;
    if (!currentRes.ok) return null;
    if (currentDoc?.htmlPublic) cg1StateMemoryCache.set(cacheKey, currentDoc);
    window.dispatchEvent(new CustomEvent('companygen:cg1-state-refresh', { detail: { ownerId, stateDoc: currentDoc || null } }));
    return currentDoc || null;
  } catch {
    // fallback to normal refresh event
  }
  try {
    window.dispatchEvent(new CustomEvent('companygen:cg1-state-refresh'));
  } catch {}
  return null;
}

export function useCgStorefrontCompiler(enabled = true, ownerId?: string) {
  const cacheKey = getCacheKey(ownerId);
  const cachedInitial = enabled ? cg1StateMemoryCache.get(cacheKey) || null : null;
  const [stateDoc, setStateDoc] = useState<CgStorefrontCompiledState | null>(cachedInitial);
  const [loading, setLoading] = useState(Boolean(enabled && !cachedInitial));
  const [initialized, setInitialized] = useState(Boolean(!enabled || cachedInitial));
  const [compiling, setCompiling] = useState(false);
  const [generatingSlot, setGeneratingSlot] = useState<string | null>(null);
  const [error, setError] = useState('');

  const commitStateDoc = useCallback(
    (doc: CgStorefrontCompiledState | null) => {
      if (doc && (doc.htmlPublic || doc.htmlEditor)) {
        cg1StateMemoryCache.set(cacheKey, doc);
      }
      setStateDoc(doc);
    },
    [cacheKey],
  );

  const refreshState = useCallback(async () => {
    if (!enabled) {
      setLoading(false);
      setInitialized(true);
      return;
    }
    if (!cg1StateMemoryCache.has(cacheKey)) {
      setLoading(true);
    }
    try {
      const res = await authenticatedFetch('/api/workspace/cg1/state', { method: 'GET' }, ownerId);
      const data = await res.json().catch(() => null);
      if (res.ok && data?.ok && data?.stateDoc) {
        commitStateDoc(data.stateDoc as CgStorefrontCompiledState);
      }
    } catch {
      // Optional state
    } finally {
      setLoading(false);
      setInitialized(true);
    }
  }, [cacheKey, commitStateDoc, enabled, ownerId]);

  useEffect(() => {
    void refreshState();
    const onStoreSynced = (ev: Event) => {
      const detail = (ev as CustomEvent)?.detail as { stateDoc?: CgStorefrontCompiledState } | undefined;
      if (detail?.stateDoc && (detail.stateDoc.htmlPublic || detail.stateDoc.htmlEditor)) {
        commitStateDoc(detail.stateDoc);
        setLoading(false);
        setInitialized(true);
        return;
      }
      cg1StateMemoryCache.delete(cacheKey);
      void refreshState();
    };
    window.addEventListener('companygen:cg1-state-refresh', onStoreSynced);
    return () => window.removeEventListener('companygen:cg1-state-refresh', onStoreSynced);
  }, [cacheKey, commitStateDoc, refreshState]);

  const compileNow = useCallback(async (skipGlm = true) => {
    setCompiling(true);
    setError('');
    try {
      const res = await authenticatedFetch(
        '/api/workspace/cg1/compile',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ skipGlm, rendererMode: 'editorial_html_v18' }),
        },
        ownerId,
      );
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok || !data?.stateDoc) {
        throw new Error(data?.error || 'Não foi possível compilar a vitrine.');
      }
      commitStateDoc(data.stateDoc as CgStorefrontCompiledState);
      return data.stateDoc as CgStorefrontCompiledState;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao compilar vitrine.';
      setError(msg);
      return null;
    } finally {
      setCompiling(false);
    }
  }, [commitStateDoc, ownerId]);

  const generateSlot = useCallback(
    async (placementId: string) => {
      setGeneratingSlot(placementId);
      setError('');
      try {
        const res = await authenticatedFetch(
          '/api/workspace/cg1/generate-slot',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ placementId }),
          },
          ownerId,
        );
        const data = await res.json().catch(() => null);
        if (!res.ok || !data?.ok || !data?.stateDoc) {
          throw new Error(data?.error || 'Não foi possível gerar a imagem do espaço.');
        }
        commitStateDoc(data.stateDoc as CgStorefrontCompiledState);
        return data.stateDoc as CgStorefrontCompiledState;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Erro ao gerar imagem do espaço.';
        setError(msg);
        return null;
      } finally {
        setGeneratingSlot(null);
      }
    },
    [commitStateDoc, ownerId],
  );

  const applyDelta = useCallback(
    async (delta: Record<string, unknown>) => {
      const res = await authenticatedFetch(
        '/api/workspace/cg1/delta',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ delta }),
        },
        ownerId,
      );
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok || !data?.stateDoc) {
        throw new Error(data?.error || 'Falha ao aplicar alteração pontual.');
      }
      commitStateDoc(data.stateDoc as CgStorefrontCompiledState);
      return data.stateDoc as CgStorefrontCompiledState;
    },
    [commitStateDoc, ownerId],
  );

  const uploadSlot = useCallback(
    async (placementId: string, dataUrl: string) => {
      setGeneratingSlot(placementId);
      setError('');
      try {
        const res = await authenticatedFetch(
          '/api/workspace/cg1/upload-slot',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ placementId, dataUrl }),
          },
          ownerId,
        );
        const data = await res.json().catch(() => null);
        if (!res.ok || !data?.ok || !data?.stateDoc) {
          throw new Error(data?.error || 'Não foi possível enviar a imagem para o espaço.');
        }
        commitStateDoc(data.stateDoc as CgStorefrontCompiledState);
        if (data.profile) {
          try {
            window.dispatchEvent(new CustomEvent('companygen:profile-updated-remote', { detail: data.profile }));
          } catch {}
        }
        return data.stateDoc as CgStorefrontCompiledState;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Erro ao subir imagem no espaço.';
        setError(msg);
        return null;
      } finally {
        setGeneratingSlot(null);
      }
    },
    [commitStateDoc, ownerId],
  );

  return {
    stateDoc,
    loading,
    initialized,
    compiling,
    generatingSlot,
    error,
    refreshState,
    compileNow,
    generateSlot,
    uploadSlot,
    applyDelta,
  };
}
