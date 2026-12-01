import * as React from 'react';
import { authenticatedFetch } from '@/services/supabase-client';

type Flow = {
  id: string;
  title?: string;
  status?: string;
  enabledInBot?: boolean;
  sampleCustomerTrigger?: string;
  steps?: Array<{ role: string; body: string }>;
};

export function LibraryPanel({ owner }: { owner: string }) {
  const [flows, setFlows] = React.useState<Flow[]>([]);
  const [title, setTitle] = React.useState('');
  const [trigger, setTrigger] = React.useState('');
  const [reply, setReply] = React.useState('');
  const [error, setError] = React.useState('');
  const [busy, setBusy] = React.useState(false);

  const load = React.useCallback(async () => {
    const response = await authenticatedFetch('/api/whatsapp/ai/message-flows', { method: 'GET' }, owner);
    const data = await response.json();
    if (!response.ok || !data?.ok) throw new Error(data?.error || 'Não foi possível carregar as mensagens.');
    setFlows(Array.isArray(data.flows) ? data.flows : []);
  }, [owner]);

  React.useEffect(() => { void load().catch((cause) => setError(String(cause?.message || cause))); }, [load]);

  const act = async (action: 'create' | 'toggle', flow?: Flow) => {
    setBusy(true);
    setError('');
    try {
      const payload = action === 'create'
        ? { action, flow: { title: title.trim(), sampleCustomerTrigger: trigger.trim(), steps: [{ role: 'assistant', body: reply.trim() }] } }
        : { action, flowId: flow?.id, enabledInBot: !flow?.enabledInBot };
      const response = await authenticatedFetch('/api/whatsapp/ai/message-flows/action', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
      }, owner);
      const data = await response.json();
      if (!response.ok || !data?.ok) throw new Error(data?.error || 'Não foi possível salvar a mensagem.');
      if (action === 'create') { setTitle(''); setTrigger(''); setReply(''); }
      setFlows(Array.isArray(data.flows) ? data.flows : []);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Não foi possível salvar a mensagem.');
    } finally { setBusy(false); }
  };

  const active = flows.filter((flow) => flow.enabledInBot && flow.status === 'approved');
  return (
    <section aria-label="Mensagens da Sofia" className="space-y-3 border-t border-slate-200 pt-3 dark:border-white/15">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-bold">Mensagens da Sofia</h3>
        <span className="text-xs text-slate-500">{active.length} ativas</span>
      </div>
      <p className="text-xs text-slate-500">As mensagens da vitrine publicada entram aqui automaticamente. Você pode acrescentar ou pausar uma resposta.</p>
      <div className="max-h-48 space-y-2 overflow-y-auto">
        {flows.length === 0 && <p className="text-xs text-slate-500">Publique a vitrine para carregar o pack personalizado.</p>}
        {flows.map((flow) => (
          <div key={flow.id} className="rounded-lg border border-slate-200 p-2 text-xs dark:border-white/15">
            <div className="flex items-center justify-between gap-2">
              <strong className="truncate">{flow.title || flow.id}</strong>
              <button type="button" disabled={busy} onClick={() => void act('toggle', flow)} className="shrink-0 font-semibold text-blue-600">
                {flow.enabledInBot ? 'Pausar' : 'Ativar'}
              </button>
            </div>
            <p className="mt-1 line-clamp-2 text-slate-500">{flow.steps?.find((step) => step.role === 'assistant')?.body || 'Sem resposta configurada.'}</p>
          </div>
        ))}
      </div>
      <div className="space-y-2 rounded-lg bg-slate-50 p-2 dark:bg-white/5">
        <strong className="text-xs">Nova mensagem</strong>
        <input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Nome da mensagem" className="w-full rounded-md border px-2 py-1.5 text-xs dark:bg-zinc-900" />
        <input value={trigger} onChange={(event) => setTrigger(event.target.value)} placeholder="Quando o cliente perguntar..." className="w-full rounded-md border px-2 py-1.5 text-xs dark:bg-zinc-900" />
        <textarea value={reply} onChange={(event) => setReply(event.target.value)} placeholder="Resposta da Sofia" rows={3} className="w-full rounded-md border px-2 py-1.5 text-xs dark:bg-zinc-900" />
        <button type="button" disabled={busy || !title.trim() || !trigger.trim() || !reply.trim()} onClick={() => void act('create')} className="rounded-md bg-black px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40">Adicionar mensagem</button>
      </div>
      {error && <p role="alert" className="text-xs text-red-600">{error}</p>}
    </section>
  );
}
