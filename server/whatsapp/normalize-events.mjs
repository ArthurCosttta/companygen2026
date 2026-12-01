import { emptyEventsState } from './empty-events.mjs';
import { normalizeRuntimeVisualizer } from './normalize-runtime.mjs';

export function normalizeEventsState(raw) {
  const base = emptyEventsState();
  if (!raw || typeof raw !== 'object') return base;
  return {
    schemaVersion: 1,
    notifications: Array.isArray(raw.notifications) ? raw.notifications : [],
    queueItems: Array.isArray(raw.queueItems) ? raw.queueItems : [],
    simulatorMessages: Array.isArray(raw.simulatorMessages) ? raw.simulatorMessages : [],
    mediaTraces: Array.isArray(raw.mediaTraces) ? raw.mediaTraces.slice(0, 100) : [],
    messageJobs: raw.messageJobs && typeof raw.messageJobs === 'object' && !Array.isArray(raw.messageJobs) ? raw.messageJobs : {},
    pausedThreads:
      raw.pausedThreads && typeof raw.pausedThreads === 'object' && !Array.isArray(raw.pausedThreads)
        ? raw.pausedThreads
        : {},
    threadMemory:
      raw.threadMemory && typeof raw.threadMemory === 'object' && !Array.isArray(raw.threadMemory)
        ? raw.threadMemory
        : {},
    tokenTelemetry:
      raw.tokenTelemetry && typeof raw.tokenTelemetry === 'object'
        ? {
            calls: Math.max(0, Number(raw.tokenTelemetry.calls) || 0),
            zeroTokenReplies: Math.max(0, Number(raw.tokenTelemetry.zeroTokenReplies) || 0),
            promptTokens: Math.max(0, Number(raw.tokenTelemetry.promptTokens) || 0),
            cacheHitTokens: Math.max(0, Number(raw.tokenTelemetry.cacheHitTokens) || 0),
            cacheMissTokens: Math.max(0, Number(raw.tokenTelemetry.cacheMissTokens) || 0),
            completionTokens: Math.max(0, Number(raw.tokenTelemetry.completionTokens) || 0),
            totalTokens: Math.max(0, Number(raw.tokenTelemetry.totalTokens) || 0),
            totalCostUsd: Math.max(0, Number(raw.tokenTelemetry.totalCostUsd) || 0),
            lastUsage: raw.tokenTelemetry.lastUsage || null,
            recentCalls: Array.isArray(raw.tokenTelemetry.recentCalls)
              ? raw.tokenTelemetry.recentCalls.slice(0, 30)
              : [],
          }
        : base.tokenTelemetry,
    runtimeVisualizer: normalizeRuntimeVisualizer(raw.runtimeVisualizer),
    traffic: {
      productClicks: Math.max(0, Number(raw.traffic?.productClicks) || 0),
      whatsappPurchaseMessages: Math.max(0, Number(raw.traffic?.whatsappPurchaseMessages) || 0),
      visits: Math.max(0, Number(raw.traffic?.visits) || 0),
      lastClickAt: raw.traffic?.lastClickAt || null,
    },
    updatedAt: raw.updatedAt || null,
  };
}
