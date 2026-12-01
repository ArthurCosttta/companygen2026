import { emptyRuntimeVisualizer } from './empty-runtime.mjs';

export function emptyEventsState() {
  return {
    schemaVersion: 1,
    notifications: [],
    queueItems: [],
    simulatorMessages: [],
    mediaTraces: [],
    messageJobs: {},
    pausedThreads: {},
    threadMemory: {},
    tokenTelemetry: {
      calls: 0,
      zeroTokenReplies: 0,
      promptTokens: 0,
      cacheHitTokens: 0,
      cacheMissTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
      totalCostUsd: 0,
      lastUsage: null,
      recentCalls: [],
    },
    runtimeVisualizer: emptyRuntimeVisualizer(),
    traffic: {
      productClicks: 0,
      whatsappPurchaseMessages: 0,
      visits: 0,
      lastClickAt: null,
    },
    updatedAt: null,
  };
}
