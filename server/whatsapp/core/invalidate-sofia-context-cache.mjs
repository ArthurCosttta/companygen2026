import { sofiaContextCache, SOFIA_CACHE_TTL_MS } from './context-cache-state.mjs';

export function invalidateSofiaContextCache(userId) {
  if (!userId) {
    sofiaContextCache.clear();
    return;
  }
  sofiaContextCache.delete(String(userId));
}
