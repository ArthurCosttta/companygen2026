import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { readFile, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { createWorkspaceApi } from '../server/workspace.mjs';

process.env.CG_PERSISTENCE = 'local';
process.env.CG_ENABLE_AUTHOR_IMPORT = '1';
process.env.CG_LLM_PROVIDER = 'ollama';
const root = path.resolve('scratch/thirteen-new-profiles/ponte-e-prado');
const readJson = async (name) => JSON.parse(await readFile(path.join(root, name), 'utf8'));
async function logoPngDataUrl(svgDataUrl) {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    const dataUrl = await page.evaluate(async (source) => {
      const image = new Image();
      image.src = source;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = 640;
      canvas.height = 640;
      canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL('image/png');
    }, svgDataUrl);
    await writeFile(path.join(root, 'logo-app.png'), Buffer.from(dataUrl.split(',')[1], 'base64'));
    return dataUrl;
  } finally {
    await browser.close();
  }
}
const api = createWorkspaceApi({ root: path.join(os.homedir(), '.companygen', 'workspaces'), fetch: globalThis.fetch });
const server = http.createServer((req, res) => { void api.handler(req, res, () => res.writeHead(404).end()); });
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}`;
const code = 'AI10-V943-QHLV';

try {
  const loginResponse = await fetch(`${base}/api/access/guest-start`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code }) });
  const login = await loginResponse.json();
  if (!loginResponse.ok || !login.token) throw new Error(`Código de teste indisponível: ${loginResponse.status}`);
  const headers = { Authorization: `Bearer ${login.token}`, 'Content-Type': 'application/json' };
  const profileResponse = await fetch(`${base}/api/profile`, { headers });
  const profileDoc = await profileResponse.json();
  if (!profileResponse.ok) throw new Error(`Perfil indisponível: ${profileResponse.status}`);
  if (process.argv.includes('--inspect')) {
    console.log(JSON.stringify({ code, balance: login.balance, revision: profileDoc.revision, currentName: profileDoc.profile.business?.name, firstProduct: profileDoc.profile.catalog?.products?.[0], keys: Object.keys(profileDoc.profile), business: profileDoc.profile.business, brandKeys: Object.keys(profileDoc.profile.brand || {}), catalogKeys: Object.keys(profileDoc.profile.catalog || {}), whatsappKeys: Object.keys(profileDoc.profile.whatsapp || {}), onboardingKeys: Object.keys(profileDoc.profile.onboarding || {}) }));
    process.exitCode = 0;
  } else {
    const input = await readJson('input-enviado-entendimento.txt');
    const questionsJson = (await readJson('perguntas-internas.json')).quality.questionsJson;
    const storeBrief = await readJson('store-brief-interno.json');
    const vitrineHtml = await readFile(path.join(root, 'vitrine-preview-autoral.html'), 'utf8');
    const extraPages = { 'oferta-entrada-downsell.html': await readFile(path.join(root, 'oferta-entrada-downsell.html'), 'utf8') };
    const whatsappPack = await readJson('whatsapp-pack-interno.json');
    const nextProfile = structuredClone(profileDoc.profile);
    nextProfile.business = { ...nextProfile.business, name: storeBrief.empresa.nome, segment: storeBrief.empresa.segmento, businessModel: 'servicos', description: storeBrief.empresa.sobreALoja, hours: '', deliveryModes: [] };
    const appLogoSvg = await readFile(path.join(root, 'logo-app.svg'), 'utf8');
    nextProfile.brand = { ...nextProfile.brand, logoUrl: await logoPngDataUrl(`data:image/svg+xml;base64,${Buffer.from(appLogoSvg).toString('base64')}`) };
    nextProfile.catalog = { ...nextProfile.catalog, products: storeBrief.catalogo.map((item) => ({ id: item.sku, sku: item.sku, name: item.nome, description: item.descricao, category: item.categoria, priceCents: item.precoCentavos ?? 0, priceConfirmed: item.precoCentavos !== null, imageUrl: item.fotoRealUrl || '', active: true, itemType: 'servico_agendado', trackStock: Number.isInteger(item.estoque), stock: item.estoque || 0, variation: (item.variacoes || []).join(', ') })) };
    nextProfile.whatsapp = { ...nextProfile.whatsapp, phoneE164: storeBrief.empresa.whatsapp, profileName: storeBrief.empresa.nome };
    nextProfile.payment = { ...nextProfile.payment, acceptedMethods: [] };
    nextProfile.delivery = { ...nextProfile.delivery, pickupEnabled: false, deliveryEnabled: false };
    nextProfile.shipping = { ...nextProfile.shipping, pickupAvailable: false };
    nextProfile.onboarding = { ...nextProfile.onboarding, fichaCompleted: true, storeGenerated: true };
    nextProfile.publishedStore = { ...nextProfile.publishedStore, published: false, publicSlug: 'ponte-e-prado' };
    const saveResponse = await fetch(`${base}/api/profile`, { method: 'PUT', headers, body: JSON.stringify({ revision: profileDoc.revision, profile: nextProfile }) });
    const save = await saveResponse.json();
    if (!saveResponse.ok) throw new Error(`Perfil não atualizado: ${saveResponse.status} ${save.error || ''}`);
    const importResponse = await fetch(`${base}/api/pipeline/import-authored-package`, { method: 'POST', headers, body: JSON.stringify({ input, questionsJson, storeBrief, vitrineHtml, extraPages, whatsappPack, extraIds: ['oferta_entrada_downsell'] }) });
    const imported = await importResponse.json();
    if (!importResponse.ok) throw new Error(`Pacote não importado: ${importResponse.status} ${imported.error || ''}`);
    const [stateResponse, finalProfileResponse, loginAgainResponse] = await Promise.all([
      fetch(`${base}/api/workspace/cg1/state`, { headers }), fetch(`${base}/api/profile`, { headers }),
      fetch(`${base}/api/access/guest-start`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code }) }),
    ]);
    const [state, finalProfile, loginAgain] = await Promise.all([stateResponse.json(), finalProfileResponse.json(), loginAgainResponse.json()]);
    const result = { code, balanceBefore: login.balance, balanceAfter: loginAgain.balance, profileName: finalProfile.profile?.business?.name, catalogItems: finalProfile.profile?.catalog?.products?.length, source: state.stateDoc?.source, rendererMode: state.stateDoc?.rendererMode, htmlLength: state.htmlPublic?.length, packMessages: (state.stateDoc?.whatsappPack?.padroes?.length || 0) + (state.stateDoc?.whatsappPack?.especificasDaPagina?.length || 0) + (state.stateDoc?.whatsappPack?.objecoes?.length || 0), extraCount: Object.keys(state.stateDoc?.extraPages || {}).length, visualReviewRequired: true };
    await writeFile(path.join(root, 'app-import-result.json'), JSON.stringify(result, null, 2));
    console.log(JSON.stringify(result));
    if (result.balanceAfter !== result.balanceBefore || result.source !== 'codex_author_internal' || result.profileName !== storeBrief.empresa.nome || result.htmlLength !== imported.vitrineHtml.length || result.packMessages !== 30 || result.extraCount !== 1) process.exitCode = 1;
  }
} catch (error) {
  console.error(JSON.stringify({ ok: false, message: error.message }));
  process.exitCode = 1;
} finally {
  server.closeAllConnections?.();
  await new Promise((resolve) => server.close(resolve));
}
