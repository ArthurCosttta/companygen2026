import { emptyRuntimeVisualizer } from './empty-runtime.mjs';

export function normalizeRuntimeVisualizer(raw) {
  const base = emptyRuntimeVisualizer();
  if (!raw || typeof raw !== 'object') return base;
  return {
    phase: String(raw.phase || 'idle').slice(0, 32),
    active: Boolean(raw.active),
    trayBackground: Boolean(raw.trayBackground),
    chatTitle: String(raw.chatTitle || '').slice(0, 120),
    draftText: String(raw.draftText || '').slice(0, 500),
    typedChars: Math.max(0, Number(raw.typedChars) || 0),
    totalChars: Math.max(0, Number(raw.totalChars) || 0),
    etaSeconds: Math.max(0, Number(raw.etaSeconds) || 0),
    repliedCount: Math.max(0, Number(raw.repliedCount) || 0),
    lastReplyAt: raw.lastReplyAt || null,
    lastChatTitle: String(raw.lastChatTitle || '').slice(0, 120),
    lastError: String(raw.lastError || '').slice(0, 220),
    lastModelUsed: String(raw.lastModelUsed || '').slice(0, 80),
    lastMediaCount: Math.max(0, Number(raw.lastMediaCount) || 0),
    recentEvents: Array.isArray(raw.recentEvents) ? raw.recentEvents.slice(0, 20) : [],
    updatedAt: raw.updatedAt || null,
  };
}
