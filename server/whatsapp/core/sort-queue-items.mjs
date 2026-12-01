

export function sortQueueItems(items = []) {
  return [...items].sort((a, b) => {
    const aDone = a.status === 'resolved' || a.status === 'confirmed' ? 1 : 0;
    const bDone = b.status === 'resolved' || b.status === 'confirmed' ? 1 : 0;
    if (aDone !== bDone) return aDone - bDone;
    const pDiff = (Number(a.priority) || 3) - (Number(b.priority) || 3);
    if (pDiff !== 0) return pDiff;
    return new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime();
  });
}
