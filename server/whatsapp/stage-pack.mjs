import path from 'node:path';
import { createWhatsappPublication } from './create-publication.mjs';
import { profileWithStoreBriefCatalog } from './profile-with-brief.mjs';
import { convertWhatsappPackToCg1 } from './convert-pack.mjs';
import { isSupportedWhatsappFlow } from './is-supported-flow.mjs';
import { migrateCustomTemplates } from './migrate-templates.mjs';

export async function stageWhatsappPack({ storeId, profile, storeBrief = null, pack, directory, readJsonFile, atomicWriteJson }) {
  await migrateCustomTemplates({ directory, readJsonFile, atomicWriteJson });
  const publication = createWhatsappPublication({ storeId, profile: profileWithStoreBriefCatalog(profile, storeBrief) });
  const active = profile?.publishedStore?.published === true;
  const whatsappDoc = convertWhatsappPackToCg1({ publication, pack });
  const file = path.join(directory, 'whatsapp_flows.json');
  const current = await readJsonFile(file, { flows: [] });
  const existing = (Array.isArray(current) ? current : Array.isArray(current?.flows) ? current.flows : []).filter(isSupportedWhatsappFlow);
  const byId = new Map(existing.map((flow) => [String(flow?.id || ''), flow]));
  for (const msg of whatsappDoc.messages) {
    const previous = byId.get(msg.id);
    if (previous?.status === 'approved' && previous.publicationRevision === publication.publicationRevision) continue;
    const id = previous?.status === 'approved' && previous.publicationRevision !== publication.publicationRevision
      ? `${msg.id}__${publication.publicationRevision.slice(0, 12)}` : msg.id;
    if (byId.get(id)?.status === 'approved' && byId.get(id)?.publicationRevision === publication.publicationRevision) continue;
    byId.set(id, {
      id, templateId: msg.id, title: msg.titulo, category: msg.category,
      status: active ? 'approved' : 'draft', enabledInBot: active,
      triggers: msg.triggers, sampleCustomerTrigger: msg.sampleCustomerTrigger, skuRefs: msg.skus,
      steps: [{ role: 'customer', body: msg.sampleCustomerTrigger }, { role: 'assistant', body: msg.response }],
      publicationRevision: publication.publicationRevision,
    });
  }
  const flows = [...byId.values()];
  if (active) for (const flow of flows) {
    if (String(flow.id || '').startsWith('cg1_') && flow.publicationRevision !== publication.publicationRevision) flow.enabledInBot = false;
  }
  await atomicWriteJson(file, { ...(Array.isArray(current) ? {} : current), flows });
  await atomicWriteJson(path.join(directory, 'publication-cg1.json'), publication);
  await atomicWriteJson(path.join(directory, 'whatsapp-cg1.json'), whatsappDoc);
  return { ok: true, publication, whatsappDoc, flows, meta: { collisions: [] } };
}
