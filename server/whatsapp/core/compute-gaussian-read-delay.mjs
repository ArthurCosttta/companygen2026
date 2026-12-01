

export function computeGaussianReadDelay(minMs = 1500, maxMs = 4000) {
  const u1 = Math.max(1e-6, Math.random());
  const u2 = Math.random();
  const z0 = Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);
  const mean = (minMs + maxMs) / 2;
  const stdDev = (maxMs - minMs) / 6;
  const val = Math.round(mean + z0 * stdDev);
  return Math.max(minMs, Math.min(maxMs, val));
}
