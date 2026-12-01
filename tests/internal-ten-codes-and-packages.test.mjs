import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { handleAdminRoutes } from '../server/admin-console.mjs';
import { buildCompletePackage } from '../server/lib/store-pipeline.mjs';

test('10 códigos locais distintos e 10 pacotes internos renderizáveis, sem modelo externo', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'cg-internal-ten-'));
  const previousPersistence = process.env.CG_PERSISTENCE;
  process.env.CG_PERSISTENCE = 'local';
  try {
    const user = { id: '77777777-7777-4777-8777-777777777770', email: 'arthurpolarbuy@gmail.com' };
    const directory = path.join(root, user.id);
    await mkdir(directory, { recursive: true });
    const readJsonFile = async (file, fallback) => {
      try { return JSON.parse(await readFile(file, 'utf8')); } catch { return fallback; }
    };
    const atomicWriteJson = async (file, data) => {
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, JSON.stringify(data, null, 2), 'utf8');
    };
    const codes = [];
    const packages = [];
    for (let i = 1; i <= 10; i += 1) {
      let response;
      const ctx = {
        user, directory, readJsonFile, atomicWriteJson,
        readJson: async () => ({ credits: 20, maxRedemptions: 1, codeType: 'invite_only', note: `Teste interno ${i}` }),
        send: (_res, status, body) => { response = { status, body }; },
        ApiError: class ApiError extends Error {},
      };
      await handleAdminRoutes({ method: 'POST', url: '/api/admin/invites', headers: { host: '127.0.0.1:5174' } }, {}, ctx);
      assert.equal(response.status, 200);
      const code = response.body.invite.code;
      assert.match(code, /^AI10-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
      codes.push(code);
      const businessName = `Atelier Teste ${String(i).padStart(2, '0')}`;
      const productName = `Vestido Linho ${String(i).padStart(2, '0')}`;
      const pack = await buildCompletePackage({
        skipGlm: true,
        extraIds: ['campanha_natal_presente', 'combo_vip_upsell', 'oferta_entrada_downsell'],
        storeBrief: {
          empresa: { nome: businessName, segmento: 'Moda', whatsapp: '5511999998888' },
          catalogo: [{ sku: `SKU-${i}`, nome: productName, precoCentavos: 20000 + i * 100 }],
        },
      });
      assert.match(pack.vitrineHtml, /<!doctype html>/i);
      assert.ok(pack.vitrineHtml.includes(businessName));
      assert.ok(pack.vitrineHtml.includes(productName));
      assert.equal(Object.keys(pack.extraPages).length, 3);
      assert.equal(pack.whatsappPack.padroes.length + pack.whatsappPack.especificasDaPagina.length + pack.whatsappPack.objecoes.length, 30);
      packages.push({ index: i, code, businessName, productName, htmlLength: pack.vitrineHtml.length, extraCount: 3, messageCount: 30 });
      if (i === 1 && process.env.CG_INTERNAL_OUTPUT_DIR) {
        await mkdir(process.env.CG_INTERNAL_OUTPUT_DIR, { recursive: true });
        await writeFile(path.join(process.env.CG_INTERNAL_OUTPUT_DIR, 'vitrine-interna.html'), pack.vitrineHtml, 'utf8');
        for (const [filename, html] of Object.entries(pack.extraPages)) {
          await writeFile(path.join(process.env.CG_INTERNAL_OUTPUT_DIR, filename), html, 'utf8');
        }
        await writeFile(path.join(process.env.CG_INTERNAL_OUTPUT_DIR, 'whatsapp-pack.json'), JSON.stringify(pack.whatsappPack, null, 2), 'utf8');
      }
    }
    assert.equal(new Set(codes).size, 10);
    const saved = await readJsonFile(path.join(root, '_shared_access_codes.json'), []);
    assert.equal(codes.filter((code) => saved.some((row) => row.code === code)).length, 10);
    if (process.env.CG_INTERNAL_OUTPUT_DIR) {
      await writeFile(path.join(process.env.CG_INTERNAL_OUTPUT_DIR, 'dez-codigos-teste-local.json'), JSON.stringify({ note: 'Códigos de ambiente isolado; não valem na conta real.', packages }, null, 2), 'utf8');
    }
  } finally {
    if (previousPersistence === undefined) delete process.env.CG_PERSISTENCE;
    else process.env.CG_PERSISTENCE = previousPersistence;
    await rm(root, { recursive: true, force: true });
  }
});
