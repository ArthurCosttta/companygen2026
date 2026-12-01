export function detectNotificationLevel(classification = {}) {
  if (classification.intent === 'HUMAN_ESCALATION' || classification.requiresHuman) return 'HUMAN_ESCALATION';
  if (classification.intent === 'PURCHASE_ORDER') return 'PURCHASE_MESSAGE_ARRIVED';
  return 'NEW_MESSAGE_WAITING';
}
