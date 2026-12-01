const subscribersByOwner = new Map();

export function subscribePublishedStorefront(ownerId, callback) {
  const key = String(ownerId || '');
  if (!subscribersByOwner.has(key)) subscribersByOwner.set(key, new Set());
  const subscribers = subscribersByOwner.get(key);
  subscribers.add(callback);
  return () => {
    subscribers.delete(callback);
    if (subscribers.size === 0) subscribersByOwner.delete(key);
  };
}

export function publishStorefrontRevision(ownerId, revision) {
  const subscribers = subscribersByOwner.get(String(ownerId || ''));
  if (!subscribers) return;
  for (const callback of subscribers) {
    try { callback(revision); } catch {}
  }
}
