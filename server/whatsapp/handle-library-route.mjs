import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { migrateCustomTemplates } from './migrate-templates.mjs';
import { isSupportedWhatsappFlow } from './is-supported-flow.mjs';
import { serializeForDir } from './serialize-dir.mjs';

export async function handleLibraryRoute(req, res, ctx) {
  const pathname = (req.url || '').split('?')[0];
  if (pathname !== '/api/whatsapp/ai/message-flows' && pathname !== '/api/whatsapp/ai/message-flows/action') return false;
  const { directory, readJson, send, ApiError, readJsonFile, atomicWriteJson } = ctx;
  const file = path.join(directory, 'whatsapp_flows.json');
  await migrateCustomTemplates({ directory, readJsonFile, atomicWriteJson });
  const load = async () => {
    const raw = await readJsonFile(file, { flows: [] });
    const flows = (Array.isArray(raw) ? raw : Array.isArray(raw?.flows) ? raw.flows : []).filter(isSupportedWhatsappFlow);
    return { raw, flows };
  };
  if (pathname.endsWith('/message-flows')) {
    if (req.method !== 'GET') throw new ApiError(405, 'Método indisponível.');
    send(res, 200, { ok: true, flows: (await load()).flows });
    return true;
  }
  if (req.method !== 'POST') throw new ApiError(405, 'Método indisponível.');
  const body = await readJson(req, 64 * 1024);
  const action = String(body?.action || '');
  if (!['create', 'approve', 'toggle', 'edit', 'delete'].includes(action)) throw new ApiError(400, 'Ação inválida.');
  const updated = await serializeForDir(directory, async () => {
    const { raw, flows } = await load();
    if (action === 'create') {
      const flow = body?.flow || {};
      const title = String(flow.title || '').trim().slice(0, 90);
      const trigger = String(flow.sampleCustomerTrigger || '').trim().slice(0, 180);
      const answer = String(flow.steps?.find((step) => step?.role === 'assistant')?.body || '').trim().slice(0, 1200);
      if (!title || !trigger || !answer) throw new ApiError(400, 'Informe nome, pergunta e resposta.');
      flows.unshift({
        id: `custom-flow-${randomUUID().slice(0, 8)}`, title, intentTag: 'custom_template',
        status: 'approved', enabledInBot: true, triggers: [trigger], sampleCustomerTrigger: trigger,
        mediaUrl: String(flow.mediaUrl || '').slice(0, 500), productId: String(flow.productId || '').slice(0, 80),
        steps: [{ role: 'customer', body: trigger }, { role: 'assistant', body: answer }],
      });
    } else {
      const id = String(body?.flowId || body?.flow?.id || '').trim();
      const index = flows.findIndex((flow) => flow?.id === id);
      if (index < 0) throw new ApiError(404, 'Mensagem não encontrada.');
      const current = { ...flows[index] };
      if (action === 'delete') flows.splice(index, 1);
      else {
        if (action === 'approve') { current.status = 'approved'; current.enabledInBot = true; }
        if (action === 'toggle') current.enabledInBot = body?.enabledInBot !== undefined ? Boolean(body.enabledInBot) : !current.enabledInBot;
        if (action === 'edit') {
          if (body?.title !== undefined) current.title = String(body.title).trim().slice(0, 90);
          if (body?.mediaUrl !== undefined) current.mediaUrl = String(body.mediaUrl).trim().slice(0, 500);
          if (body?.productId !== undefined) current.productId = String(body.productId).trim().slice(0, 80);
          if (Array.isArray(body?.steps)) current.steps = body.steps.slice(0, 5).map((step) => ({ role: step?.role === 'customer' ? 'customer' : 'assistant', body: String(step?.body || '').slice(0, 1200) }));
          current.status = 'approved';
        }
        flows[index] = current;
      }
    }
    await atomicWriteJson(file, Array.isArray(raw) ? flows : { ...raw, flows });
    return flows;
  });
  send(res, 200, { ok: true, flows: updated });
  return true;
}
