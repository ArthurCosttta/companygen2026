import path from 'node:path';
import { readFile, writeFile } from 'node:fs/promises';

export async function migrateCustomTemplates({ directory, readJsonFile, atomicWriteJson }) {
  const read = readJsonFile || (async (file, fallback) => JSON.parse(await readFile(file, 'utf8').catch(() => JSON.stringify(fallback))));
  const write = atomicWriteJson || (async (file, value) => writeFile(file, JSON.stringify(value), 'utf8'));
  const markerPath = path.join(directory, 'whatsapp_templates_migrated.json');
  if ((await read(markerPath, null))?.version === 1) return { migrated: 0 };
  const raw = await read(path.join(directory, 'templates.json'), []);
  const templates = Array.isArray(raw) ? raw : Array.isArray(raw?.items) ? raw.items : [];
  const flowsPath = path.join(directory, 'whatsapp_flows.json');
  const current = await read(flowsPath, { flows: [] });
  const flows = Array.isArray(current) ? [...current] : Array.isArray(current?.flows) ? [...current.flows] : [];
  const ids = new Set(flows.map((flow) => String(flow?.id || '')));
  let migrated = 0;
  for (const item of templates) {
    if (!item || /^WA-\d+$/i.test(String(item.id || ''))) continue;
    const body = String(item.resposta || item.body || '').trim();
    const triggers = Array.isArray(item.gatilhos) ? item.gatilhos : Array.isArray(item.triggers) ? item.triggers : [];
    if (!body || !triggers.length) continue;
    const id = `custom-flow-${String(item.id || migrated + 1).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 60)}`;
    if (ids.has(id)) continue;
    flows.push({
      id, title: String(item.titulo || item.title || 'Mensagem da loja').slice(0, 90),
      intentTag: 'custom_template', status: 'approved', enabledInBot: item.ativo !== false && item.enabled !== false,
      triggers: triggers.map((value) => String(value).trim()).filter(Boolean).slice(0, 12),
      sampleCustomerTrigger: String(triggers[0] || '').slice(0, 180),
      mediaUrl: String(item.mediaUrl || '').slice(0, 500), productId: String(item.productId || '').slice(0, 80),
      steps: [{ role: 'customer', body: String(triggers[0] || '') }, { role: 'assistant', body }],
      migratedFrom: 'templates.json',
    });
    ids.add(id); migrated += 1;
  }
  if (migrated) await write(flowsPath, Array.isArray(current) ? flows : { ...current, flows });
  await write(markerPath, { version: 1, migrated, completedAt: new Date().toISOString() });
  return { migrated };
}
