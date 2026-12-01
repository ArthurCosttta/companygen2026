import path from 'node:path';
import { emptyEventsState } from './empty-events.mjs';
import { normalizeEventsState } from './normalize-events.mjs';
import { messageJobKey, pruneMessageJobs, transitionMessageJob } from './message-job-state.mjs';
import { serializeForDir } from './serialize-dir.mjs';

export async function handleMessageJobRoute(req, res, { directory, readJson, readJsonFile, atomicWriteJson, send, ApiError }) {
  const pathname = (req.url || '').split('?')[0];
  if (pathname !== '/api/whatsapp/ai/message-job') return false;
  const eventsPath = path.join(directory, 'whatsapp_events.json');
  if (req.method === 'GET') {
    const state = normalizeEventsState(await readJsonFile(eventsPath, emptyEventsState()));
    const pending = Object.values(state.messageJobs).filter((job) =>
      (!job?.batchTailKey || job.msgKey === job.batchTailKey) &&
      (job?.state === 'resposta_pronta' || (job?.state === 'falha_recuperavel' && job?.reason !== 'delivery_unconfirmed') || job?.state === 'processando' || job?.state === 'recebida'));
    send(res, 200, { ok: true, jobs: pending.slice(-30) });
    return true;
  }
  if (req.method !== 'POST') throw new ApiError(405, 'Método indisponível.');
  const body = await readJson(req, 8 * 1024);
  const key = messageJobKey(body?.threadKey, body?.msgKey);
  if (!key) throw new ApiError(400, 'Identificador da mensagem ausente.');
  const requested = String(body?.state || '');
  if (!['recebida', 'processando', 'entregue', 'falha_recuperavel', 'encerrada_sem_resposta'].includes(requested)) {
    throw new ApiError(400, 'Estado inválido.');
  }
  const job = await serializeForDir(directory, async () => {
    const state = normalizeEventsState(await readJsonFile(eventsPath, emptyEventsState()));
    const current = state.messageJobs[key];
    if (requested === 'entregue' && !current) {
      throw new ApiError(409, 'Resposta ainda não preparada.');
    }
    const next = transitionMessageJob(state.messageJobs, key, requested, {
      threadKey: String(body.threadKey).slice(0, 100), msgKey: String(body.msgKey).slice(0, 180),
      traceId: current?.traceId || String(body.traceId || '').slice(0, 100),
      reason: String(body.reason || '').slice(0, 120),
      chatTitle: current?.chatTitle || String(body.chatTitle || '').slice(0, 100),
      customerPhone: current?.customerPhone || String(body.customerPhone || '').replace(/\D/g, '').slice(0, 18),
      isSelfChat: current?.isSelfChat || body.isSelfChat === true,
      kind: current?.kind || String(body.kind || 'text').slice(0, 20),
      batchTailKey: current?.batchTailKey || String(body.batchTailKey || body.msgKey || '').slice(0, 180),
      msgKeys: current?.msgKeys?.length ? current.msgKeys : (Array.isArray(body.msgKeys) ? body.msgKeys : [body.msgKey]).map((value) => String(value || '').slice(0, 180)).filter(Boolean),
    });
    pruneMessageJobs(state.messageJobs);
    state.updatedAt = new Date().toISOString();
    await atomicWriteJson(eventsPath, state);
    return next;
  });
  send(res, 200, { ok: true, state: job?.state });
  return true;
}
