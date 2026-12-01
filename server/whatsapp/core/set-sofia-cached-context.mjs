import { sofiaContextCache, SOFIA_CACHE_TTL_MS } from './context-cache-state.mjs';

export function setSofiaCachedContext(userId, payload) {
  if (!userId || !payload) return;
  sofiaContextCache.set(String(userId), { ...payload, updatedAt: Date.now() });
}
