import { antiBanReplyHistory } from './anti-ban-reply-history.mjs';

export function recordAntiBanReply(directory, threadKey, nowMs = Date.now()) {
  const key = `${directory}::${threadKey}`;
  const prev = (antiBanReplyHistory.get(key) || []).filter((ts) => nowMs - ts < 60_000);
  prev.push(nowMs);
  antiBanReplyHistory.set(key, prev);
}
