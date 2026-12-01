import { antiBanReplyHistory } from './anti-ban-reply-history.mjs';

export function checkAntiBanRateLimit(directory, threadKey, antiBanCfg = null, nowMs = Date.now()) {
  if (antiBanCfg && antiBanCfg.enabled === false) {
    return { allowed: true, cooldownSeconds: 0 };
  }
  const max15s = Math.max(1, Math.min(10, Number(antiBanCfg?.maxRepliesPer15s) || 3));
  const max60s = Math.max(max15s, Math.min(40, Number(antiBanCfg?.maxRepliesPerMinute) || 12));
  const key = `${directory}::${threadKey}`;
  const prev = (antiBanReplyHistory.get(key) || []).filter((ts) => nowMs - ts < 60_000);
  const recent15s = prev.filter((ts) => nowMs - ts < 15_000);
  if (recent15s.length >= max15s || prev.length >= max60s) {
    antiBanReplyHistory.set(key, prev);
    const oldest = recent15s[0] || prev[0] || nowMs;
    const cooldownSeconds = Math.max(5, Math.ceil((15_000 - (nowMs - oldest)) / 1000));
    return { allowed: false, cooldownSeconds };
  }
  return { allowed: true, cooldownSeconds: 0 };
}
