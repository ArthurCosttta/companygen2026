import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { isSupportedWhatsappFlow } from '../../server/whatsapp/is-supported-flow.mjs';
import { stageWhatsappPack } from '../../server/whatsapp/stage-pack.mjs';
import { loadCustomQuickReplies } from '../../server/whatsapp/core/index.mjs';

const readJsonFile = async (file, fallback) => {
  try { return JSON.parse(await readFile(file, 'utf8')); } catch { return fallback; }
};
const atomicWriteJson = (file, value) => writeFile(file, JSON.stringify(value));
const message = (i) => ({ id: `m${i}`, gatilho: `pergunta ${i}`, baloes: [`Resposta ${i} da loja.`] });
const pack = {
  padroes: Array.from({ length: 10 }, (_, i) => message(i)),
  especificasDaPagina: Array.from({ length: 10 }, (_, i) => message(i + 10)),
  objecoes: Array.from({ length: 10 }, (_, i) => message(i + 20)),
};
const profile = {
  business: { name: 'Atelier Flora', segment: 'Velas' },
  whatsapp: { phoneE164: '+5511977776666' },
  catalog: { products: [{ sku: 'V-1', name: 'Vela Lavanda', priceCents: 6490, active: true }] },
  publishedStore: { publicSlug: 'atelier-flora', published: false },
};

test('publicação ativa o pack real e remove fluxos genéricos sem apagar mensagens do lojista', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'cg-whatsapp-library-'));
  try {
    await atomicWriteJson(path.join(directory, 'whatsapp_flows.json'), { flows: [
      { id: 'flow_boas_vindas_triagem', status: 'approved', enabledInBot: true, steps: [{ role: 'assistant', body: 'Resposta genérica antiga' }] },
      { id: 'custom-flow-1', intentTag: 'custom_template', status: 'approved', enabledInBot: true, triggers: ['frete vip'], steps: [{ role: 'assistant', body: 'Frete VIP confirmado.' }] },
    ] });
    await stageWhatsappPack({ storeId: 'store-flora', profile, pack, directory, readJsonFile, atomicWriteJson });
    let flows = (await readJsonFile(path.join(directory, 'whatsapp_flows.json'))).flows;
    assert.equal(flows.length, 31);
    assert.equal(flows.filter((flow) => flow.id.startsWith('cg1_') && flow.enabledInBot).length, 0);
    assert.equal(flows.some((flow) => flow.id === 'flow_boas_vindas_triagem'), false);

    const publishedProfile = { ...profile, publishedStore: { ...profile.publishedStore, published: true } };
    await stageWhatsappPack({ storeId: 'store-flora', profile: publishedProfile, pack, directory, readJsonFile, atomicWriteJson });
    flows = (await readJsonFile(path.join(directory, 'whatsapp_flows.json'))).flows;
    assert.equal(flows.filter((flow) => flow.id.startsWith('cg1_') && flow.enabledInBot && flow.status === 'approved').length, 30);
    assert.equal(flows.find((flow) => flow.id === 'custom-flow-1')?.enabledInBot, true);
    assert.equal(flows.every(isSupportedWhatsappFlow), true);
    const active = await loadCustomQuickReplies(directory, readJsonFile);
    assert.equal(active.length, 31);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('mensagens antigas do lojista migram uma vez para a biblioteca publicada', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'cg-whatsapp-migration-'));
  try {
    await atomicWriteJson(path.join(directory, 'templates.json'), [{
      id: 'qr-123', titulo: 'Entrega local', gatilhos: ['entrega no centro'],
      resposta: 'Entregamos no centro após confirmação.', mediaUrl: '',
    }]);
    await stageWhatsappPack({ storeId: 'store-flora', profile, pack, directory, readJsonFile, atomicWriteJson });
    await stageWhatsappPack({ storeId: 'store-flora', profile, pack, directory, readJsonFile, atomicWriteJson });
    const flows = (await readJsonFile(path.join(directory, 'whatsapp_flows.json'))).flows;
    const migrated = flows.filter((flow) => flow.id === 'custom-flow-qr-123');
    assert.equal(migrated.length, 1);
    assert.equal(migrated[0].steps[1].body, 'Entregamos no centro após confirmação.');
    assert.equal((await readJsonFile(path.join(directory, 'whatsapp_templates_migrated.json'))).migrated, 1);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
