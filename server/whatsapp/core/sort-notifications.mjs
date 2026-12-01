

export function sortNotifications(items = []) {
  const priorityFor = (level) =>
    level === 'HUMAN_ESCALATION' ? 1 : level === 'PURCHASE_MESSAGE_ARRIVED' ? 2 : 3;
  return [...items].sort((a, b) => {
    const aAck = a.acknowledged ? 1 : 0;
    const bAck = b.acknowledged ? 1 : 0;
    if (aAck !== bAck) return aAck - bAck;
    const pDiff = priorityFor(a.level) - priorityFor(b.level);
    if (pDiff !== 0) return pDiff;
    return new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime();
  });
}
