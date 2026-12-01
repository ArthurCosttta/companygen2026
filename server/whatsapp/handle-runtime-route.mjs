import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { emptyEventsState } from './empty-events.mjs';
import { normalizeEventsState } from './normalize-events.mjs';
import { emptyRuntimeVisualizer } from './empty-runtime.mjs';
import { normalizeRuntimeVisualizer } from './normalize-runtime.mjs';
import { serializeForDir } from './serialize-dir.mjs';

export async function handleRuntimeRoute(req, res, ctx) {
  const pathname = (req.url || '').split('?')[0];
  const { directory, readJson, send, ApiError, readJsonFile, atomicWriteJson } = ctx;
  const eventsPath = path.join(directory, 'whatsapp_events.json');

  // 1b. GET / POST / PUT /api/whatsapp/ai/runtime (estado persistente do visualizador)
  if (pathname === '/api/whatsapp/ai/runtime') {
    if (req.method === 'GET') {
      const eventsState = normalizeEventsState(await readJsonFile(eventsPath, emptyEventsState()));
      send(res, 200, {
        ok: true,
        runtime: eventsState.runtimeVisualizer,
        pausedThreadsCount: Object.keys(eventsState.pausedThreads || {}).length,
      });
      return true;
    }

    if (req.method === 'POST' || req.method === 'PUT') {
      const body = await readJson(req, 64 * 1024);
      const saved = await serializeForDir(directory, async () => {
        const eventsState = normalizeEventsState(await readJsonFile(eventsPath, emptyEventsState()));
        const prev = eventsState.runtimeVisualizer || emptyRuntimeVisualizer();
        const now = new Date().toISOString();
        const nextRecent = Array.isArray(prev.recentEvents) ? [...prev.recentEvents] : [];
        if (body?.appendEvent && typeof body.appendEvent === 'object') {
          nextRecent.unshift({
            id: String(body.appendEvent.id || randomUUID()),
            chatTitle: String(body.appendEvent.chatTitle || prev.chatTitle || 'Cliente').slice(0, 80),
            phase: String(body.appendEvent.phase || body.phase || 'sent').slice(0, 32),
            summary: String(body.appendEvent.summary || '').slice(0, 160),
            mediaCount: Math.max(0, Number(body.appendEvent.mediaCount) || 0),
            createdAt: now,
          });
        }
        const nextRepliedCount =
          typeof body?.repliedCount === 'number' && Number.isFinite(body.repliedCount)
            ? Math.max(prev.repliedCount || 0, Math.round(body.repliedCount))
            : body?.incrementRepliedCount === true
              ? (prev.repliedCount || 0) + 1
              : prev.repliedCount || 0;

        eventsState.runtimeVisualizer = normalizeRuntimeVisualizer({
          ...prev,
          phase: body?.phase ?? prev.phase,
          active: typeof body?.active === 'boolean' ? body.active : prev.active,
          trayBackground:
            typeof body?.trayBackground === 'boolean' ? body.trayBackground : prev.trayBackground,
          chatTitle: body?.chatTitle ?? prev.chatTitle,
          draftText: body?.draftText ?? prev.draftText,
          typedChars: body?.typedChars ?? prev.typedChars,
          totalChars: body?.totalChars ?? prev.totalChars,
          etaSeconds: body?.etaSeconds ?? prev.etaSeconds,
          repliedCount: nextRepliedCount,
          lastReplyAt: body?.lastReplyAt ?? prev.lastReplyAt,
          lastChatTitle: body?.lastChatTitle ?? prev.lastChatTitle,
          lastError: body?.lastError ?? prev.lastError,
          lastModelUsed: body?.lastModelUsed ?? prev.lastModelUsed,
          lastMediaCount: body?.lastMediaCount ?? prev.lastMediaCount,
          recentEvents: nextRecent.slice(0, 20),
          updatedAt: now,
        });
        eventsState.updatedAt = now;
        await atomicWriteJson(eventsPath, eventsState);
        return eventsState.runtimeVisualizer;
      });
      send(res, 200, { ok: true, runtime: saved });
      return true;
    }

    throw new ApiError(405, 'Método indisponível.');
  }
  return false;
}
