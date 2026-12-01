import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { serializeForDir } from './serialize-dir.mjs';
import { emptyEventsState } from './empty-events.mjs';
import { normalizeEventsState } from './normalize-events.mjs';
import { sanitizePhoneDigits } from './sanitize-phone.mjs';

export async function pushStoreNotificationEvent({
  directory,
  readJsonFile,
  atomicWriteJson,
  level = 'PURCHASE_MESSAGE_ARRIVED',
  intent = 'PURCHASE_ORDER',
  title = 'NOVO PEDIDO RECEBIDO — ALERTA',
  message = '',
  customerName = 'Cliente',
  customerPhone = '',
  customerJid = '',
  orderRef = '',
  totalCents = 0,
  sourceComponent = 'Vitrine Online',
}) {
  if (!directory || !readJsonFile || !atomicWriteJson) return null;
  const eventsPath = path.join(directory, 'whatsapp_events.json');
  const now = new Date().toISOString();
  const eventId = `evt-${randomUUID()}`;
  const isUrgent = level === 'HUMAN_ESCALATION';

  return serializeForDir(directory, async () => {
    const eventsState = normalizeEventsState(await readJsonFile(eventsPath, emptyEventsState()));
    const notification = {
      id: eventId,
      eventId,
      level,
      intent,
      colorHex: isUrgent ? '#FF2E54' : level === 'PURCHASE_MESSAGE_ARRIVED' ? '#10B981' : '#F59E0B',
      title: String(title || 'NOVO ALERTA').slice(0, 90),
      message: String(message || 'Ação pendente na loja.').slice(0, 220),
      customerName: String(customerName || 'Cliente').slice(0, 80),
      customerPhone: sanitizePhoneDigits(customerPhone || ''),
      customerJid: String(customerJid || '').slice(0, 80),
      orderRef: String(orderRef || '').slice(0, 48),
      totalCents: Math.max(0, Math.round(Number(totalCents) || 0)),
      sourceComponent: String(sourceComponent || 'Vitrine Online').slice(0, 64),
      mode: 'live_storefront',
      acknowledged: false,
      resolved: false,
      createdAt: now,
      acknowledgedAt: null,
    };
    eventsState.notifications = [notification, ...(eventsState.notifications || [])].slice(0, 100);
    eventsState.updatedAt = now;
    await atomicWriteJson(eventsPath, eventsState);
    return notification;
  });
}
