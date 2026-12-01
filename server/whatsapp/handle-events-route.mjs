import path from 'node:path';
import { emptyEventsState } from './empty-events.mjs';
import { normalizeEventsState } from './normalize-events.mjs';
import { DEFAULT_SOFIA_BRAIN } from './brain-defaults.mjs';
import { normalizeBrainConfig } from './normalize-brain.mjs';
import { computeD1FunnelMetrics } from './compute-d1-funnel.mjs';

export async function handleEventsRoute(req, res, ctx) {
  const pathname = (req.url || '').split('?')[0];
  const { directory, readJsonFile, send, ApiError, sortNotifications, sortQueueItems } = ctx;
  const eventsPath = path.join(directory, 'whatsapp_events.json');
  const ordersPath = path.join(directory, 'orders.json');
  const metricsPath = path.join(directory, 'store_metrics.json');
  const configPath = path.join(directory, 'configuracoes.json');
  const brainPath = path.join(directory, 'sofia_brain.json');

  // 1. GET /api/whatsapp/events
  if (pathname === '/api/whatsapp/events') {
    if (req.method !== 'GET') throw new ApiError(405, 'Método indisponível.');
    const [current, eventsRaw, orders, storeMetrics, botConfig, brainRaw] = await Promise.all([
      readJsonFile(path.join(directory, 'profile.json'), { revision: 0, data: {} }),
      readJsonFile(eventsPath, emptyEventsState()),
      readJsonFile(ordersPath, []),
      readJsonFile(metricsPath, { visits_total: 0, visits_by_day: {} }),
      readJsonFile(configPath, {}),
      readJsonFile(brainPath, DEFAULT_SOFIA_BRAIN),
    ]);
    const eventsState = normalizeEventsState(eventsRaw);
    const brain = normalizeBrainConfig(brainRaw);
    const d1Funnel = computeD1FunnelMetrics({ storeMetrics, eventsState, orders });
    const botConnected = Boolean(botConfig?.conectado || current?.data?.whatsapp?.connected);
    const liveResponderActive = Boolean(
      botConnected &&
        botConfig?.botAtivo !== false &&
        botConfig?.botManualmentePausado !== true &&
        brain.enabled &&
        brain.autoReplyWhenConnected,
    );

    const pausedThreadItems = Object.entries(eventsState.pausedThreads || {})
      .filter(([, val]) => val && typeof val === 'object')
      .map(([key, val]) => ({
        chatKey: key,
        customerName: String(val.customerName || 'Cliente WhatsApp'),
        customerPhone: String(val.customerPhone || key),
        customerJid: String(val.customerJid || ''),
        reason: String(val.reason || 'Solicitação de atendimento humano'),
        lastMessage: String(val.lastMessage || ''),
        pausedAt: val.pausedAt || eventsState.updatedAt || new Date().toISOString(),
        assumedByHuman: Boolean(val.assumedByHuman),
        assumedAt: val.assumedAt || null,
      }))
      .sort((a, b) => new Date(b.pausedAt || 0).getTime() - new Date(a.pausedAt || 0).getTime());

    send(res, 200, {
      ok: true,
      notifications: sortNotifications(eventsState.notifications).slice(0, 50),
      queueItems: sortQueueItems(eventsState.queueItems).slice(0, 60),
      simulatorMessages: eventsState.simulatorMessages.slice(-80),
      mediaTraces: eventsState.mediaTraces.slice(0, 30),
      d1Funnel,
      liveResponderActive,
      botConnected,
      pausedThreads: Object.keys(eventsState.pausedThreads || {}),
      pausedThreadItems,
      runtimeVisualizer: eventsState.runtimeVisualizer,
      tokenTelemetry: eventsState.tokenTelemetry,
    });
    return true;
  }
  return false;
}
