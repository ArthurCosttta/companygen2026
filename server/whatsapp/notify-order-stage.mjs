import path from 'node:path';

const pendingByDirectory = new Map();

export async function notifyOrderStageToWhatsapp(order, newStage, { directory, readJsonFile, atomicWriteJson, nowMs = Date.now() } = {}) {
  if (!order || !newStage || !directory || !readJsonFile || !atomicWriteJson) return { queued: false, reason: 'missing_params' };
  const orderId = String(order.order_ref || order.id || '').trim();
  if (!orderId) return { queued: false, reason: 'missing_order_id' };
  const sixHoursMs = 6 * 60 * 60 * 1000;
  const createdMs = order.stageChangedAt ? Date.parse(String(order.stageChangedAt)) : nowMs;
  if (Number.isFinite(createdMs) && nowMs - createdMs > sixHoursMs) return { queued: false, expired: true, reason: 'ttl_6h_expired' };
  const dedupeKey = `${orderId}:${String(newStage).trim().toLowerCase()}`;
  const queuePath = path.join(directory, 'wpp_stage_queue.json');
  const previous = pendingByDirectory.get(directory) || Promise.resolve();
  const next = previous.catch(() => {}).then(async () => {
    const raw = await readJsonFile(queuePath, { sentKeys: {}, pending: [] });
    const state = {
      sentKeys: raw?.sentKeys && typeof raw.sentKeys === 'object' ? { ...raw.sentKeys } : {},
      pending: Array.isArray(raw?.pending) ? [...raw.pending] : [],
    };
    if (state.sentKeys[dedupeKey] || state.pending.some((entry) => entry?.dedupeKey === dedupeKey)) return { queued: false, deduplicated: true, dedupeKey };
    const stageMessages = {
      confirmado: `Pedido ${orderId} confirmado! Já estamos separando seus itens.`,
      em_preparo: `Pedido ${orderId} está em preparação na loja.`,
      enviado: `Pedido ${orderId} saiu para entrega!`,
      entregue: `Pedido ${orderId} foi entregue. Obrigado pela preferência!`,
    };
    const message = stageMessages[String(newStage).toLowerCase()] || `Atualização do pedido ${orderId}: ${newStage}.`;
    const entry = {
      dedupeKey, orderId, newStage, customerJid: order.customer_jid || '',
      customerName: order.customer_name || 'Cliente', message,
      createdAt: new Date(nowMs).toISOString(), expiresAt: new Date(nowMs + sixHoursMs).toISOString(),
    };
    state.sentKeys[dedupeKey] = entry.createdAt;
    state.pending = [entry, ...state.pending].slice(0, 100);
    await atomicWriteJson(queuePath, state);
    return { queued: true, dedupeKey, entry };
  });
  pendingByDirectory.set(directory, next);
  try { return await next; }
  finally { if (pendingByDirectory.get(directory) === next) pendingByDirectory.delete(directory); }
}
