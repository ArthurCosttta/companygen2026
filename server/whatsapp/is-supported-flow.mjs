export function isSupportedWhatsappFlow(flow) {
  if (!flow || typeof flow !== 'object') return false;
  const id = String(flow.id || '');
  return id.startsWith('cg1_') || id.startsWith('custom-flow-') || id.startsWith('custom_') || id.startsWith('user_') ||
    flow.intentTag === 'custom_rule' || flow.intentTag === 'custom_template';
}
