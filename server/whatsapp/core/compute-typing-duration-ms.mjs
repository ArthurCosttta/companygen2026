

export function computeTypingDurationMs(text = '', minPerChar = 30, maxPerChar = 50) {
  const charCount = Math.max(1, String(text || '').length);
  const u1 = Math.max(1e-6, Math.random());
  const u2 = Math.random();
  const z0 = Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);
  const mean = (minPerChar + maxPerChar) / 2;
  const stdDev = (maxPerChar - minPerChar) / 6;
  const speed = Math.max(minPerChar, Math.min(maxPerChar, Math.round(mean + z0 * stdDev)));
  const jitter = 1 + (Math.random() * 0.4 - 0.2);
  const total = Math.round(charCount * speed * jitter);
  return Math.max(1200, Math.min(8000, total));
}
