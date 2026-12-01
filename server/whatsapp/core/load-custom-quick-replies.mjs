import { mkdir, readdir, readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { isSupportedWhatsappFlow } from '../../whatsapp/is-supported-flow.mjs';
import { migrateCustomTemplates } from '../../whatsapp/migrate-templates.mjs';

export async function loadCustomQuickReplies(directory, readJsonFile, atomicWriteJson) {
  const flowsPath = path.join(directory, 'whatsapp_flows.json');
  const merged = [];
  await migrateCustomTemplates({ directory, readJsonFile, atomicWriteJson });

  try {
    const rawFlows = readJsonFile
      ? await readJsonFile(flowsPath, [])
      : JSON.parse(await readFile(flowsPath, 'utf8'));
    const flowList = Array.isArray(rawFlows)
      ? rawFlows
      : Array.isArray(rawFlows?.flows)
        ? rawFlows.flows
        : [];
    for (const flow of flowList) {
      if (!flow || typeof flow !== 'object') continue;
      if (!isSupportedWhatsappFlow(flow)) continue;
      if (flow.enabledInBot === false) continue;
      if (flow.status && flow.status !== 'approved' && flow.status !== 'active') continue;
      const steps = Array.isArray(flow.steps) ? flow.steps : [];
      const assistantBodies = steps
        .filter((s) => s && s.role === 'assistant' && String(s.body || '').trim())
        .map((s) => String(s.body).trim());
      const replyBody = assistantBodies.join('\n\n').trim();
      if (!replyBody) continue;

      const customerTriggers = steps
        .filter((s) => s && s.role === 'customer' && String(s.body || '').trim())
        .map((s) => String(s.body).trim());
      const explicitTriggers = Array.isArray(flow.triggers) ? flow.triggers : Array.isArray(flow.gatilhos) ? flow.gatilhos : [];
      const gatilhos = Array.from(
        new Set(
          [
            flow.sampleCustomerTrigger,
            flow.title,
            ...explicitTriggers,
            ...customerTriggers,
          ]
            .map((t) => String(t || '').trim())
            .filter((t) => t.length >= 2),
        ),
      );
      if (gatilhos.length > 0) {
        merged.push({
          id: String(flow.id || `flow_${merged.length + 1}`),
          titulo: String(flow.title || 'Fluxo WhatsApp'),
          gatilhos,
          resposta: replyBody,
          mediaUrl: String(flow.mediaUrl || '').trim(),
          productId: String(flow.productId || '').trim(),
          skuRefs: Array.isArray(flow.skuRefs) ? flow.skuRefs : [],
          publicationRevision: String(flow.publicationRevision || ''),
          enabledInBot: flow.enabledInBot !== false,
          status: flow.status || 'approved',
          source: 'whatsapp_flow',
        });
      }
    }
  } catch {
    // Ignore missing/invalid whatsapp_flows.json
  }

  return merged;
}
