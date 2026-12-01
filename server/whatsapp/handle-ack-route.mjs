import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { mutateOrders } from '../stores/orders-store.mjs';
import { serializeForDir } from './serialize-dir.mjs';
import { emptyEventsState } from './empty-events.mjs';
import { normalizeEventsState } from './normalize-events.mjs';
import { computeD1FunnelMetrics } from './compute-d1-funnel.mjs';
import { sanitizePhoneDigits } from './sanitize-phone.mjs';

export async function handleAckRoute(req, res, ctx) {
  const pathname = (req.url || '').split('?')[0];
  const { directory, readJson, send, ApiError, readJsonFile, atomicWriteJson } = ctx;
  const eventsPath = path.join(directory, 'whatsapp_events.json');
  const ordersPath = path.join(directory, 'orders.json');
  const metricsPath = path.join(directory, 'store_metrics.json');

  // 5. POST /api/whatsapp/events/ack (and aliases)
  if (
    pathname === '/api/whatsapp/events/ack' ||
    pathname === '/api/whatsapp/notifications/ack' ||
    pathname === '/api/whatsapp/ai/notifications/action' ||
    pathname === '/api/whatsapp/handoff-ack' ||
    pathname === '/api/whatsapp/purchase-confirm'
  ) {
    if (req.method !== 'POST') throw new ApiError(405, 'Método indisponível.');
    const body = await readJson(req, 64 * 1024);

    const outcome = await serializeForDir(directory, async () => {
      const [eventsRaw, ordersRaw, storeMetrics] = await Promise.all([
        readJsonFile(eventsPath, emptyEventsState()),
        readJsonFile(ordersPath, []),
        readJsonFile(metricsPath, { visits_total: 0, visits_by_day: {} }),
      ]);

      const eventsState = normalizeEventsState(eventsRaw);
      const orders = Array.isArray(ordersRaw) ? [...ordersRaw] : [];
      const now = new Date().toISOString();

      let action = String(body?.action || 'ack').trim();
      if (pathname === '/api/whatsapp/purchase-confirm') action = 'confirm_d1';

      const eventId = String(body?.eventId || '').trim();
      const pausedChatKeyHint = eventId.startsWith('paused-') ? eventId.slice('paused-'.length).trim() : '';
      const queueItemId = String(body?.queueItemId || '').trim();
      const orderRefInput = String(body?.orderRef || '').trim();
      const phoneInput = sanitizePhoneDigits(body?.customerPhone || '');

      let matchedQueue = eventsState.queueItems.find(
        (q) =>
          (queueItemId && q.id === queueItemId) ||
          (eventId && q.eventId === eventId) ||
          (orderRefInput && q.orderRef === orderRefInput) ||
          (pausedChatKeyHint && (q.customerPhone === pausedChatKeyHint || q.customerJid === pausedChatKeyHint)),
      );
      let matchedNotification = eventsState.notifications.find(
        (n) =>
          (eventId && (n.eventId === eventId || n.id === eventId)) ||
          (matchedQueue?.eventId && n.eventId === matchedQueue.eventId) ||
          (orderRefInput && n.orderRef === orderRefInput) ||
          (pausedChatKeyHint && (n.customerPhone === pausedChatKeyHint || n.customerJid === pausedChatKeyHint)),
      );

      let pausedThreadMatched = null;
      if (pausedChatKeyHint && eventsState.pausedThreads) {
        if (eventsState.pausedThreads[pausedChatKeyHint]) {
          pausedThreadMatched = eventsState.pausedThreads[pausedChatKeyHint];
        } else {
          for (const [k, v] of Object.entries(eventsState.pausedThreads)) {
            if (k === pausedChatKeyHint || k.includes(pausedChatKeyHint) || v?.customerPhone === pausedChatKeyHint || v?.customerJid === pausedChatKeyHint) {
              pausedThreadMatched = v;
              break;
            }
          }
        }
      }

      const targetOrderRef = orderRefInput || matchedQueue?.orderRef || matchedNotification?.orderRef || '';
      const targetPhone =
        phoneInput ||
        matchedQueue?.customerPhone ||
        matchedNotification?.customerPhone ||
        pausedThreadMatched?.customerPhone ||
        sanitizePhoneDigits(pausedChatKeyHint);

      let orderUpdated = null;

      if (action === 'confirm_d1' && targetOrderRef) {
        const { orderUpdated: updatedFromStore } = await mutateOrders(
          directory,
          { readJsonFile, atomicWriteJson },
          (latestOrders) => {
            const idx = latestOrders.findIndex((o) => o?.order_ref === targetOrderRef || o?.id === targetOrderRef);
            if (idx < 0) return { orders: latestOrders, dirty: false, orderUpdated: null };
            const updatedRow = {
              ...latestOrders[idx],
              status: 'confirmado',
              whatsapp_purchase_confirmed: true,
              source_channel: latestOrders[idx].source_channel || 'whatsapp_purchase_message',
              updated_at: now,
            };
            latestOrders[idx] = updatedRow;
            return { orders: latestOrders, dirty: true, orderUpdated: updatedRow };
          },
        );
        orderUpdated = updatedFromStore;
      }

      if (matchedNotification) {
        matchedNotification.acknowledged = true;
        matchedNotification.acknowledgedAt = now;
        if (action !== 'assume_human' && matchedNotification.level !== 'HUMAN_ESCALATION') {
          matchedNotification.resolved = true;
        }
        if (action === 'resolve' || action === 'resume_ai') {
          matchedNotification.resolved = true;
        }
      }

      if (matchedQueue) {
        matchedQueue.updatedAt = now;
        if (action === 'confirm_d1') {
          matchedQueue.status = 'confirmed';
          matchedQueue.orderStatus = 'confirmado';
          matchedQueue.whatsappPurchaseConfirmed = true;
        } else if (action === 'assume_human') {
          matchedQueue.status = 'human_assumed';
          matchedQueue.pinnedHumanHandoff = true;
          matchedQueue.pausedForHuman = true;
        } else if (action === 'resolve' || action === 'resume_ai') {
          matchedQueue.status = 'resolved';
          matchedQueue.pausedForHuman = false;
        }
      }

      const customerJidInput = String(body?.customerJid || '').trim();
      const targetJid =
        customerJidInput ||
        matchedQueue?.customerJid ||
        matchedNotification?.customerJid ||
        pausedThreadMatched?.customerJid ||
        (pausedChatKeyHint.includes('@') || pausedChatKeyHint.startsWith('wv:') ? pausedChatKeyHint : '');

      if (action === 'human_takeover_pause' && (targetPhone || targetJid || body?.customerKey)) {
        const tKey = String(body?.customerKey || targetPhone || targetJid).trim();
        const sanitized = sanitizePhoneDigits(targetPhone || targetJid);
        eventsState.pausedThreads[tKey] = {
          customerName: String(body?.customerName || tKey || 'Cliente').trim(),
          customerPhone: sanitized || targetPhone || '',
          customerJid: targetJid || '',
          reason: 'Resposta manual detectada no WhatsApp (.message-out)',
          lastMessage: String(body?.snippet || '').slice(0, 220),
          pausedBy: 'manual_human_reply',
          pausedAt: now,
          updatedAt: now,
          assumedByHuman: true,
          assumedAt: now,
        };
        eventsState.notifications.unshift({
          id: `evt-${randomUUID()}`,
          eventId: `evt-${randomUUID()}`,
          level: 'HUMAN_ESCALATION',
          intent: 'HUMAN_ESCALATION',
          colorHex: '#FF2E54',
          title: 'HUMANO ASSUMIU CONVERSA',
          message: `Pausa automática em ${String(body?.customerName || tKey)} após resposta manual: "${String(body?.snippet || '').slice(0, 90)}"`,
          customerName: String(body?.customerName || tKey),
          customerPhone: sanitized || targetPhone || '',
          customerJid: targetJid || '',
          totalCents: 0,
          sourceComponent: 'WhatsApp Direto',
          acknowledged: true,
          resolved: false,
          createdAt: now,
          acknowledgedAt: now,
        });
        eventsState.notifications = eventsState.notifications.slice(0, 100);
      }

      if (action === 'assume_human' && (targetPhone || targetJid)) {
        const sanitized = sanitizePhoneDigits(targetPhone || targetJid);
        for (const k of Object.keys(eventsState.pausedThreads || {})) {
          const entry = eventsState.pausedThreads[k];
          const matchesKey =
            (targetPhone && (k === targetPhone || k.includes(targetPhone))) ||
            (sanitized && (k === sanitized || k.includes(sanitized))) ||
            (targetJid && (k === targetJid || entry?.customerJid === targetJid));
          if (matchesKey && entry && typeof entry === 'object') {
            eventsState.pausedThreads[k] = {
              ...entry,
              assumedByHuman: true,
              assumedAt: now,
              updatedAt: now,
            };
          }
        }
        for (const notif of eventsState.notifications || []) {
          const nDigits = sanitizePhoneDigits(notif.customerPhone || notif.customerJid || '');
          const matchByPhone = (sanitized && nDigits && nDigits === sanitized) || (targetPhone && notif.customerPhone === targetPhone);
          const matchByJid = targetJid && notif.customerJid === targetJid;
          if ((matchByPhone || matchByJid) && notif.level === 'HUMAN_ESCALATION') {
            notif.acknowledged = true;
            notif.acknowledgedAt = notif.acknowledgedAt || now;
          }
        }
      }

      if ((action === 'resolve' || action === 'resume_ai') && (targetPhone || targetJid || pausedChatKeyHint || eventId)) {
        const sanitized = sanitizePhoneDigits(targetPhone || targetJid || pausedChatKeyHint);
        if (pausedChatKeyHint) delete eventsState.pausedThreads[pausedChatKeyHint];
        if (targetPhone) delete eventsState.pausedThreads[targetPhone];
        if (targetJid) delete eventsState.pausedThreads[targetJid];
        if (sanitized) {
          delete eventsState.pausedThreads[sanitized];
          delete eventsState.pausedThreads[`${sanitized}@s.whatsapp.net`];
        }
        for (const k of Object.keys(eventsState.pausedThreads || {})) {
          const entry = eventsState.pausedThreads[k];
          if (
            (pausedChatKeyHint && (k === pausedChatKeyHint || k.includes(pausedChatKeyHint))) ||
            (targetPhone && k.includes(targetPhone)) ||
            (sanitized && k.includes(sanitized)) ||
            (targetJid && (k === targetJid || entry?.customerJid === targetJid))
          ) {
            delete eventsState.pausedThreads[k];
          }
        }
        for (const notif of eventsState.notifications || []) {
          const nDigits = sanitizePhoneDigits(notif.customerPhone || notif.customerJid || '');
          const matchById = eventId && (notif.eventId === eventId || notif.id === eventId);
          const matchByPhone = (sanitized && nDigits && nDigits === sanitized) || (targetPhone && notif.customerPhone === targetPhone);
          const matchByJid = targetJid && notif.customerJid === targetJid;
          if (matchById || matchByPhone || matchByJid || (action === 'resume_ai' && notif.level === 'HUMAN_ESCALATION' && pausedChatKeyHint && String(notif.customerName || '').toLowerCase().includes(pausedChatKeyHint.replace(/^wv:/, '').replace(/-/g, ' ')))) {
            notif.acknowledged = true;
            notif.acknowledgedAt = notif.acknowledgedAt || now;
            notif.resolved = true;
          }
        }
        for (const qItem of eventsState.queueItems || []) {
          const qDigits = sanitizePhoneDigits(qItem.customerPhone || qItem.customerJid || '');
          const matchById = (eventId && qItem.eventId === eventId) || (queueItemId && qItem.id === queueItemId);
          const matchByPhone = (sanitized && qDigits && qDigits === sanitized) || (targetPhone && qItem.customerPhone === targetPhone);
          const matchByJid = targetJid && qItem.customerJid === targetJid;
          if (matchById || matchByPhone || matchByJid) {
            qItem.status = 'resolved';
            qItem.pausedForHuman = false;
            qItem.updatedAt = now;
          }
        }
      }

      eventsState.updatedAt = now;
      await atomicWriteJson(eventsPath, eventsState);

      const d1Funnel = computeD1FunnelMetrics({ storeMetrics, eventsState, orders });

      return {
        ok: true,
        notification: matchedNotification || null,
        queueItem: matchedQueue || null,
        orderUpdated,
        d1Funnel,
      };
    });

    send(res, 200, outcome);
    return true;
  }
  return false;
}
