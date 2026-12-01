export type MediaTraceStep = {
  stage: string;
  kind: 'text' | 'audio' | 'image' | 'document' | 'video' | 'sticker';
  messageKey: string;
  input: string;
  output: string;
  status: 'ok' | 'error';
  reason: string;
  provider: string;
  elapsedMs: number;
  at: string;
};

export function makeTraceStep(step: Omit<MediaTraceStep, 'at' | 'elapsedMs'> & { startedAt?: number }): MediaTraceStep {
  const { startedAt, ...fields } = step;
  return {
    ...fields,
    input: String(fields.input || '').slice(0, 800),
    output: String(fields.output || '').slice(0, 800),
    elapsedMs: startedAt === undefined ? 0 : Math.max(0, Math.round(performance.now() - startedAt)),
    at: new Date().toISOString(),
  };
}
