import { sofiaContextCache, SOFIA_CACHE_TTL_MS } from './context-cache-state.mjs';

export function getSofiaCachedContext(userId) {
  if (!userId) return null;
  const hit = sofiaContextCache.get(String(userId));
  if (!hit) return null;
  if (Date.now() - hit.updatedAt > SOFIA_CACHE_TTL_MS) {
    sofiaContextCache.delete(String(userId));
    return null;
  }
  return hit;
}
