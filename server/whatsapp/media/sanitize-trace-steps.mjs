export function sanitizeTraceSteps(raw = []) {
  if (!Array.isArray(raw)) return [];
  const clean = (value, max = 800) => String(value ?? '')
    .replace(/data:[^;\s]+;base64,[a-z0-9+/=]+/gi, '[binary omitted]')
    .replace(/[\r\0]/g, '')
    .slice(0, max);
  return raw.slice(0, 40).filter((step) => step && typeof step === 'object').map((step) => ({
    stage: clean(step.stage, 48),
    kind: clean(step.kind, 24),
    messageKey: clean(step.messageKey, 160),
    input: clean(step.input),
    output: clean(step.output),
    status: step.status === 'ok' ? 'ok' : 'error',
    reason: clean(step.reason, 120),
    provider: clean(step.provider, 80),
    elapsedMs: Math.max(0, Math.min(120_000, Number(step.elapsedMs) || 0)),
    at: /^\d{4}-\d\d-\d\dT/.test(String(step.at || '')) ? String(step.at) : new Date().toISOString(),
  }));
}
