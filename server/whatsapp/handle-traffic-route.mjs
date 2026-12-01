import path from 'node:path';
import { serializeForDir } from './serialize-dir.mjs';
import { emptyEventsState } from './empty-events.mjs';
import { normalizeEventsState } from './normalize-events.mjs';
import { computeD1FunnelMetrics } from './compute-d1-funnel.mjs';

export async function handleTrafficRoute(req, res, ctx) {
  const pathname = (req.url || '').split('?')[0];
  const { directory, readJson, send, ApiError, readJsonFile, atomicWriteJson } = ctx;
  const eventsPath = path.join(directory, 'whatsapp_events.json');
  const ordersPath = path.join(directory, 'orders.json');
  const metricsPath = path.join(directory, 'store_metrics.json');

  // 2. POST /api/whatsapp/traffic/click (Strict D1 proof: increments clicks ONLY, never D1 orders)
  if (pathname === '/api/whatsapp/traffic/click') {
    if (req.method !== 'POST') throw new ApiError(405, 'Método indisponível.');
    const body = await readJson(req, 64 * 1024);
    await serializeForDir(directory, async () => {
      const eventsState = normalizeEventsState(await readJsonFile(eventsPath, emptyEventsState()));
      const orders = await readJsonFile(ordersPath, []);
      const storeMetrics = await readJsonFile(metricsPath, { visits_total: 0, visits_by_day: {} });

      eventsState.traffic.productClicks += 1;
      eventsState.traffic.lastClickAt = new Date().toISOString();
      if (body?.incrementVisit === true) {
        eventsState.traffic.visits += 1;
      }
      eventsState.updatedAt = new Date().toISOString();
      await atomicWriteJson(eventsPath, eventsState);

      const d1Funnel = computeD1FunnelMetrics({ storeMetrics, eventsState, orders });
      send(res, 200, { ok: true, d1Funnel });
    });
    return true;
  }
  return false;
}
