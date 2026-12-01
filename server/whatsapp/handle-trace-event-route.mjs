import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { emptyEventsState } from './empty-events.mjs';
import { normalizeEventsState } from './normalize-events.mjs';
import { sanitizeTraceSteps } from './media/sanitize-trace-steps.mjs';
import { serializeForDir } from './serialize-dir.mjs';

export async function handleTraceEventRoute(req, res, { directory, readJson, readJsonFile, atomicWriteJson, send, ApiError }) {
  if ((req.url || '').split('?')[0] !== '/api/whatsapp/ai/trace-event') return false;
  if (req.method !== 'POST') throw new ApiError(405, 'Método indisponível.');
  const body = await readJson(req, 16 * 1024);
  const step = sanitizeTraceSteps([body?.step])[0];
  if (!step?.stage) throw new ApiError(400, 'Etapa do log ausente.');
  const traceId = String(body?.traceId || '').slice(0, 100);
  await serializeForDir(directory, async () => {
    const eventsPath = path.join(directory, 'whatsapp_events.json');
    const state = normalizeEventsState(await readJsonFile(eventsPath, emptyEventsState()));
    const trace = state.mediaTraces.find((entry) => entry.id === traceId);
    if (trace) trace.steps.push(step);
    else state.mediaTraces.unshift({ id: traceId || randomUUID(), mode: 'live_whatsapp', createdAt: new Date().toISOString(), steps: [step] });
    state.mediaTraces = state.mediaTraces.slice(0, 100);
    state.updatedAt = new Date().toISOString();
    await atomicWriteJson(eventsPath, state);
  });
  send(res, 200, { ok: true });
  return true;
}
