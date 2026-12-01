const ALLOWED = {
  recebida: new Set(['processando', 'entregue', 'falha_recuperavel', 'encerrada_sem_resposta']),
  processando: new Set(['resposta_pronta', 'entregue', 'falha_recuperavel', 'encerrada_sem_resposta']),
  resposta_pronta: new Set(['entregue', 'falha_recuperavel', 'encerrada_sem_resposta']),
  falha_recuperavel: new Set(['processando', 'resposta_pronta', 'entregue', 'encerrada_sem_resposta']),
  entregue: new Set(),
  encerrada_sem_resposta: new Set(),
};

export function messageJobKey(threadKey, msgKey) {
  const thread = String(threadKey || '').slice(0, 100);
  const message = String(msgKey || '').slice(0, 180);
  return thread && message ? `${thread}::${message}` : '';
}

export function transitionMessageJob(jobs, key, state, patch = {}) {
  if (!key || !ALLOWED[state]) return null;
  const previous = jobs[key];
  if (previous && (previous.state === 'entregue' || previous.state === 'encerrada_sem_resposta')) return previous;
  if (previous && previous.state !== state && !ALLOWED[previous.state]?.has(state)) return previous;
  const now = new Date().toISOString();
  const next = {
    ...(previous || { key, createdAt: now, attempts: 0 }),
    ...patch,
    key,
    state,
    updatedAt: now,
  };
  if (state === 'processando' && previous?.state !== state) next.attempts = Number(previous?.attempts || 0) + 1;
  jobs[key] = next;
  return next;
}

export function pruneMessageJobs(jobs, max = 500) {
  const keys = Object.keys(jobs);
  if (keys.length <= max) return jobs;
  keys.sort((a, b) => String(jobs[b]?.updatedAt || '').localeCompare(String(jobs[a]?.updatedAt || '')));
  for (const key of keys.slice(max)) delete jobs[key];
  return jobs;
}
