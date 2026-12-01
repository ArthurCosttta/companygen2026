import path from 'node:path';
import { unlink } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  autofillOnboardingStepWithGlm,
  buildCodexAuthoredPackage,
  buildCompletePackage,
  callGlmCompletion,
  extractCatalogWithGlm,
  generateOnboardingQuestionsWithGlm,
  generateEditorialExtraPages,
  understandBusinessWithGlm,
  generateWhatsappPackWithGlm,
  extractPageContext,
  recommendPagesAndContentWithGlm,
} from './store-pipeline.mjs';
import { convertWhatsappPackToCg1 } from '../whatsapp/convert-pack.mjs';
import { createWhatsappPublication } from '../whatsapp/create-publication.mjs';
import { profileWithStoreBriefCatalog } from '../whatsapp/profile-with-brief.mjs';
import { stageWhatsappPack } from '../whatsapp/stage-pack.mjs';
import {
  listPromptStudioData,
  resetPromptOverride,
  savePromptOverride,
  saveStageModelConfig,
} from './prompt-registry.mjs';
import { renderPromptStudioHtml } from './prompt-studio-ui.mjs';
import { renderAcompanhamentoHtml } from './acompanhamento-ui.mjs';
import { probeAiProvider } from './ai-provider-registry.mjs';
import { createPublishedStorefrontSnapshot, isPublishableEditorialState, validateStorefrontPublishProfile } from './storefront-publication.mjs';
import { publishStorefrontRevision } from './storefront-publication-events.mjs';
import { isCloudStorageEnabled, uploadStorefrontFileToStorage } from '../supabase-storage-sync.mjs';
import { generatePackageWithOneDeepSeekCall, packageInputHash } from './deepseek-single-package.mjs';
import { inspectCatalogBusinessMatch } from './catalog-business-match.mjs';
import { ensureSufficientCredits, debitCredits } from '../access-and-checkout.mjs';
import { summarizeLlmUsage } from './llm-usage.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ACOMPANHAMENTO_JSON = path.resolve(__dirname, '../data/acompanhamento-versoes.json');
const ACOMPANHAMENTO_SCRATCH_DIR = 'C:\\Users\\arthur\\.gemini\\antigravity\\brain\\526c5698-e57e-487e-b913-184e5e04d06e\\scratch';
const ACOMPANHAMENTO_PRINTS_DIR = 'C:\\Users\\arthur\\.gemini\\antigravity\\brain\\526c5698-e57e-487e-b913-184e5e04d06e\\prints';

function readAcompanhamentoVersions() {
  if (!existsSync(ACOMPANHAMENTO_JSON)) return [];
  try {
    const parsed = JSON.parse(readFileSync(ACOMPANHAMENTO_JSON, 'utf8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function handlePromptStudioRoutes(req, res, ctx) {
  const { readJson, send } = ctx;
  const pathname = ctx?.pathname || new URL(req.url || '/', 'http://127.0.0.1').pathname;

  if (pathname === '/acompanhamento' || pathname === '/acompanhamento/') {
    if (req.method !== 'GET') {
      send(res, 405, { ok: false, error: 'Use GET.' });
      return true;
    }
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
    });
    res.end(renderAcompanhamentoHtml());
    return true;
  }

  if (pathname === '/api/acompanhamento/list' && req.method === 'GET') {
    send(res, 200, { ok: true, versions: readAcompanhamentoVersions() });
    return true;
  }

  if (pathname === '/api/acompanhamento/decisao' && req.method === 'POST') {
    const body = await readJson(req, 64 * 1024);
    const id = String(body?.id || '').trim();
    const status = String(body?.status || '').trim();
    const nota = String(body?.nota || '').trim();
    if (!id || !['aprovado', 'negado', 'pendente'].includes(status)) {
      send(res, 400, { ok: false, error: 'Parâmetros inválidos.' });
      return true;
    }
    const versions = readAcompanhamentoVersions();
    const item = versions.find((v) => v.id === id);
    if (!item) {
      send(res, 404, { ok: false, error: 'Versão não encontrada.' });
      return true;
    }
    item.status = status;
    item.nota = nota;
    item.decisaoEm = new Date().toISOString();
    writeFileSync(ACOMPANHAMENTO_JSON, JSON.stringify(versions, null, 2), 'utf8');
    send(res, 200, { ok: true, versions });
    return true;
  }

  const htmlMatch = pathname.match(/^\/acompanhamento\/html\/([^/]+)$/);
  if (htmlMatch && req.method === 'GET') {
    const file = path.basename(decodeURIComponent(htmlMatch[1]));
    if (!/^[a-zA-Z0-9._-]+\.html$/.test(file)) {
      send(res, 400, { ok: false, error: 'Nome de arquivo inválido.' });
      return true;
    }
    const fullPath = path.join(ACOMPANHAMENTO_SCRATCH_DIR, file);
    if (!existsSync(fullPath)) {
      send(res, 404, { ok: false, error: 'HTML não encontrado.' });
      return true;
    }
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
    });
    res.end(readFileSync(fullPath, 'utf8'));
    return true;
  }

  const printMatch = pathname.match(/^\/acompanhamento\/print\/([^/]+)\/([^/]+)$/);
  if (printMatch && req.method === 'GET') {
    const dir = path.basename(decodeURIComponent(printMatch[1]));
    const file = path.basename(decodeURIComponent(printMatch[2]));
    if (!/^[a-zA-Z0-9._-]+$/.test(dir) || !/^[a-zA-Z0-9._-]+\.(png|jpe?g|webp)$/i.test(file)) {
      send(res, 400, { ok: false, error: 'Caminho de imagem inválido.' });
      return true;
    }
    const fullPath = path.join(ACOMPANHAMENTO_PRINTS_DIR, dir, file);
    if (!existsSync(fullPath)) {
      send(res, 404, { ok: false, error: 'Print não encontrado.' });
      return true;
    }
    const ext = path.extname(file).toLowerCase();
    const mime = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
    res.writeHead(200, {
      'Content-Type': mime,
      'Cache-Control': 'no-store',
    });
    res.end(readFileSync(fullPath));
    return true;
  }

  if (pathname === '/prompt-studio' || pathname === '/prompt-studio/') {
    if (req.method !== 'GET') {
      send(res, 405, { ok: false, error: 'Use GET.' });
      return true;
    }
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
    });
    res.end(renderPromptStudioHtml());
    return true;
  }

  if (pathname === '/api/pipeline/studio' && req.method === 'GET') {
    send(res, 200, { ok: true, ...listPromptStudioData() });
    return true;
  }

  const modelMatch = pathname.match(/^\/api\/pipeline\/models\/([^/]+)$/);
  if (modelMatch && req.method === 'PUT') {
    if (!ctx.isAdmin && !(await ctx.isAdminRequest?.())) { send(res, 403, { ok: false, error: 'Somente o administrador pode trocar modelos globais.' }); return true; }
    const body = await readJson(req, 4096);
    send(res, 200, { ok: true, ...saveStageModelConfig(decodeURIComponent(modelMatch[1]), body) });
    return true;
  }

  if (pathname === '/api/pipeline/providers' && req.method === 'POST') {
    send(res, 410, { ok: false, error: 'Cadastro de outros provedores removido. Somente DeepSeek é permitido.' });
    return true;
  }

  if (pathname === '/api/pipeline/providers/test' && req.method === 'POST') {
    if (!ctx.isAdmin && !(await ctx.isAdminRequest?.())) { send(res, 403, { ok: false, error: 'Somente o administrador pode testar IAs.' }); return true; }
    const body = await readJson(req, 4096);
    const result = await probeAiProvider({ providerId: body?.providerId, model: body?.model });
    send(res, 200, result);
    return true;
  }

  if (pathname === '/api/pipeline/test-glm' && req.method === 'POST') {
    const out = await callGlmCompletion({
      systemPrompt: 'Responda apenas: OK',
      userContent: 'ping',
      stage: 'onboarding',
      maxTokens: 16,
      temperature: 0,
      timeoutMs: 30_000,
    });
    send(res, 200, {
      ok: true,
      model: out.model,
      provider: out.provider,
      elapsedMs: out.elapsedMs,
      reply: out.content,
    });
    return true;
  }

  const resetMatch = pathname.match(/^\/api\/pipeline\/prompts\/([^/]+)\/reset$/);
  if (resetMatch && req.method === 'POST') {
    const id = decodeURIComponent(resetMatch[1]);
    const data = resetPromptOverride(id);
    send(res, 200, { ok: true, ...data });
    return true;
  }

  const putMatch = pathname.match(/^\/api\/pipeline\/prompts\/([^/]+)$/);
  if (putMatch && req.method === 'PUT') {
    const id = decodeURIComponent(putMatch[1]);
    const body = await readJson(req, 512 * 1024);
    const data = savePromptOverride(id, body?.prompt);
    send(res, 200, { ok: true, ...data });
    return true;
  }

  return false;
}

export async function handleStorePipelineRoutes(req, res, ctx) {
  const { readJson, send, directory, atomicWriteJson, readJsonFile, loadProfileState, saveProfileState, user } = ctx;
  const pathname = ctx?.pathname || new URL(req.url || '/', 'http://127.0.0.1').pathname;
  if (!pathname.startsWith('/api/pipeline/') && !pathname.startsWith('/api/workspace/cg1/') && !pathname.startsWith('/api/whatsapp/cg1/')) return false;
  if (await handlePromptStudioRoutes(req, res, { ...ctx, pathname })) return true;

  if (pathname === '/api/pipeline/build-status' && req.method === 'GET') {
    const requestedJobId = new URL(req.url || '/', 'http://127.0.0.1').searchParams.get('clientJobId');
    if (!/^job_[a-zA-Z0-9_-]{6,80}$/.test(String(requestedJobId || ''))) {
      send(res, 400, { ok: false, error: 'Identificador de geração inválido.' });
      return true;
    }
    const trace = directory && readJsonFile ? await readJsonFile(path.join(directory, 'pipeline-generation-jobs', `${requestedJobId}.json`), null) : null;
    send(res, 200, { ok: true, status: trace?.status || 'not_received',
      updatedAt: trace?.updatedAt || null, responseChars: trace?.responseChars || 0,
      providerStartedAt: trace?.providerStartedAt || null, lastChunkAt: trace?.lastChunkAt || null,
      elapsedMs: trace?.elapsedMs || 0, charsPerSecond: trace?.charsPerSecond || 0,
      code: trace?.code || null, message: trace?.message || null,
      usageSummary: trace?.usageSummary || trace?.details?.usageSummary ||
        (trace?.details?.usage ? summarizeLlmUsage(trace.details.usage, trace.details.provider) : null),
      finishReason: trace?.finishReason || trace?.details?.finishReason || null,
      completedArtifacts: Array.isArray(trace?.completedArtifacts) ? trace.completedArtifacts : [],
      latestArtifactLabel: trace?.latestArtifactLabel || null,
      publicationRevision: trace?.publicationRevision || null,
      creditsCharged: trace?.creditsCharged ?? null, balanceAfter: trace?.balanceAfter ?? null });
    return true;
  }

  if (pathname === '/api/whatsapp/cg1/state' && req.method === 'GET') {
    const [publication, whatsappDoc, rawFlows] = await Promise.all([
      readJsonFile(path.join(directory, 'publication-cg1.json'), null),
      readJsonFile(path.join(directory, 'whatsapp-cg1.json'), null),
      readJsonFile(path.join(directory, 'whatsapp_flows.json'), { flows: [] }),
    ]);
    send(res, 200, { ok: true, publication, whatsappDoc, flows: rawFlows?.flows || [], meta: { collisions: [] } });
    return true;
  }

  if (pathname === '/api/workspace/cg1/state' && req.method === 'GET') {
    const [cg1Doc, publishedSnapshot] = directory && readJsonFile
      ? await Promise.all([
          readJsonFile(path.join(directory, 'storefront-cg1.json'), null),
          readJsonFile(path.join(directory, 'storefront-cg1-published.json'), null),
        ])
      : [null, null];
    const editorialDoc = cg1Doc?.rendererMode === 'editorial_html_v18' && cg1Doc?.promptId === 'estacao2_editorial_html_v18' && cg1Doc?.promptHashes?.storefront
      ? { ...cg1Doc, publishedRevision: Number(publishedSnapshot?.publicationRevision) || 0 }
      : cg1Doc ? { ...cg1Doc, htmlPublic: '', htmlEditor: '', extraPages: {}, whatsappPack: null, legacyArchived: true } : null;
    send(res, 200, { ok: true, stateDoc: editorialDoc, storefront: editorialDoc, htmlPublic: editorialDoc?.htmlPublic || '' });
    return true;
  }

  if (req.method !== 'POST') {
    send(res, 405, { ok: false, error: 'Use POST.' });
    return true;
  }

  const body = await readJson(req, 6 * 1024 * 1024);

  if (pathname === '/api/workspace/cg1/publish-preflight') {
    const snap = await loadProfileState(user, directory);
    const problem = validateStorefrontPublishProfile(snap.current.data);
    if (problem) send(res, 422, { ok: false, error: problem });
    else send(res, 200, { ok: true, profileRevision: snap.current.revision });
    return true;
  }

  if (pathname === '/api/workspace/cg1/publish') {
    const alreadyPublished = await readJsonFile(path.join(directory, 'storefront-cg1-published.json'), null);
    if (body?.clientJobId && alreadyPublished?.buildJobId === body.clientJobId) {
      const currentSnap = await loadProfileState(user, directory);
      send(res, 200, { ok: true, publicationRevision: alreadyPublished.publicationRevision,
        publishedAt: alreadyPublished.publishedAt, profileRevision: currentSnap.current.revision,
        profile: currentSnap.current.data, creditsCharged: 0,
        balanceAfter: (await readJsonFile(path.join(directory, 'pipeline-generation-jobs', `${body.clientJobId}.json`), null))?.balanceAfter ?? null });
      return true;
    }
    const expectedRevision = Number(body?.expectedRevision);
    if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0) {
      send(res, 400, { ok: false, error: 'Revisão da ficha ausente.' });
      return true;
    }
    const snap = await loadProfileState(user, directory);
    if (snap.current.revision !== expectedRevision) {
      send(res, 409, { ok: false, error: 'A loja mudou durante a atualização. Recarregue e tente novamente.' });
      return true;
    }
    const state = await readJsonFile(path.join(directory, 'storefront-cg1.json'), null);
    if (!isPublishableEditorialState(state)) {
      send(res, 409, { ok: false, error: 'Atualize a vitrine e o Pack WhatsApp antes de publicar.' });
      return true;
    }
    if (state.baseRevision != null && Number(state.baseRevision) !== expectedRevision) {
      send(res, 409, { ok: false, error: 'O HTML foi criado para outra revisão do catálogo. Atualize a vitrine novamente.' });
      return true;
    }
    const buildCost = state.buildJobId ? Number(state.buildCost || 0) : 0;
    const previous = await readJsonFile(path.join(directory, 'storefront-cg1-published.json'), null);
    const previousWhatsappFiles = await Promise.all(['whatsapp_flows.json', 'publication-cg1.json', 'whatsapp-cg1.json']
      .map((filename) => readJsonFile(path.join(directory, filename), null)));
    const profile = snap.current.data;
    const publishProblem = validateStorefrontPublishProfile(profile);
    if (publishProblem) {
      send(res, 422, { ok: false, error: publishProblem });
      return true;
    }
    const publicSlug = String(profile.publishedStore?.publicSlug || profile.business?.name || 'loja')
      .toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 64);
    const nextProfile = {
      ...profile,
      publishedStore: {
        ...profile.publishedStore,
        published: true,
        publishedAt: new Date().toISOString(),
        publicSlug,
        sourceRevision: expectedRevision + 1,
        snapshotRequired: true,
      },
    };
    // Validate the whole WhatsApp artifact before changing the published revision.
    const storeId = user?.id || state.storeBrief.empresa.nome;
    const whatsappPublication = createWhatsappPublication({
      storeId,
      profile: profileWithStoreBriefCatalog(nextProfile, state.storeBrief),
    });
    convertWhatsappPackToCg1({ storeId, publication: whatsappPublication, pack: state.whatsappPack });
    const saved = await saveProfileState(user, directory, expectedRevision, nextProfile);
    await atomicWriteJson(path.join(directory, 'storefront-cg1.json'), { ...state, baseRevision: String(saved.revision) });
    const published = createPublishedStorefrontSnapshot({
      state,
      profile: saved.profile,
      profileRevision: saved.revision,
      previous,
    });
    await stageWhatsappPack({
      storeId,
      profile: saved.profile,
      storeBrief: state.storeBrief,
      pack: state.whatsappPack,
      directory, readJsonFile, atomicWriteJson,
    });
    // This file is the commit marker read by the public page and SSE route.
    const publishedPath = path.join(directory, 'storefront-cg1-published.json');
    await atomicWriteJson(publishedPath, published);
    if (isCloudStorageEnabled()) {
      const synced = await uploadStorefrontFileToStorage({
        userId: user.id,
        relativePath: 'storefront-cg1-published.json',
        bytes: Buffer.from(JSON.stringify(published)),
        contentType: 'application/json',
      });
      if (!synced) {
        if (previous) await atomicWriteJson(publishedPath, previous);
        else await unlink(publishedPath).catch(() => null);
        for (const [index, filename] of ['whatsapp_flows.json', 'publication-cg1.json', 'whatsapp-cg1.json'].entries()) {
          const target = path.join(directory, filename);
          if (previousWhatsappFiles[index] == null) await unlink(target).catch(() => null);
          else await atomicWriteJson(target, previousWhatsappFiles[index]);
        }
        const reverted = await saveProfileState(user, directory, saved.revision, profile).catch(() => null);
        if (reverted?.revision != null) await atomicWriteJson(path.join(directory, 'storefront-cg1.json'), {
          ...state, baseRevision: String(reverted.revision),
        });
        send(res, 503, { ok: false, error: 'A vitrine não foi sincronizada para o link público. Tente publicar novamente.' });
        return true;
      }
    }
    let charged = null;
    if (buildCost > 0) {
      charged = await debitCredits({
        user, bearer: ctx.bearer, directory, action: 'generate_full_storefront', amount: buildCost,
        metadata: { referenceId: `pipeline-build:${user?.id || 'local'}:${state.buildJobId}`, publicationRevision: published.publicationRevision },
        readJsonFile, atomicWriteJson,
      });
      if (!charged.ok) {
        if (previous) await atomicWriteJson(publishedPath, previous);
        else await unlink(publishedPath).catch(() => null);
        for (const [index, filename] of ['whatsapp_flows.json', 'publication-cg1.json', 'whatsapp-cg1.json'].entries()) {
          const target = path.join(directory, filename);
          if (previousWhatsappFiles[index] == null) await unlink(target).catch(() => null);
          else await atomicWriteJson(target, previousWhatsappFiles[index]);
        }
        if (isCloudStorageEnabled()) await uploadStorefrontFileToStorage({
          userId: user.id, relativePath: 'storefront-cg1-published.json',
          bytes: Buffer.from(JSON.stringify(previous || {})), contentType: 'application/json',
        }).catch(() => null);
        const reverted = await saveProfileState(user, directory, saved.revision, profile).catch(() => null);
        if (reverted?.revision != null) await atomicWriteJson(path.join(directory, 'storefront-cg1.json'), {
          ...state, baseRevision: String(reverted.revision),
        });
        send(res, charged.status || 503, { ok: false, error: charged.message || 'A cobrança falhou; a nova revisão não foi publicada. Tente novamente.' });
        return true;
      }
    }
    publishStorefrontRevision(user.id, published.publicationRevision);
    if (state.buildJobId) {
      const publishedTrace = { status: 'published', updatedAt: new Date().toISOString(), clientJobId: state.buildJobId,
        inputHash: state.buildInputHash, publicationRevision: published.publicationRevision,
        storeContextRevision: state.storeContextRevision || null, provider: state.source?.split('_')[0] || null,
        usageSummary: state.usageSummary || null,
        creditsCharged: charged?.debited || 0, balanceAfter: charged?.balanceAfter };
      await atomicWriteJson(path.join(directory, 'pipeline-generation-trace.json'), publishedTrace);
      await atomicWriteJson(path.join(directory, 'pipeline-generation-jobs', `${state.buildJobId}.json`), publishedTrace);
    }
    send(res, 200, {
      ok: true,
      publicationRevision: published.publicationRevision,
      publishedAt: published.publishedAt,
      profileRevision: saved.revision,
      profile: saved.profile,
      creditsCharged: charged?.debited || 0,
      balanceAfter: charged?.balanceAfter,
      publicSlug,
    });
    return true;
  }

  if (pathname === '/api/workspace/cg1/compile') {
    const snap = loadProfileState ? await loadProfileState(user, directory).catch(() => null) : null;
    const prof = body?.profile || snap?.current?.data || {};
    const rawProducts = Array.isArray(prof?.catalog?.products)
      ? prof.catalog.products.filter((p) => p && p.active !== false)
      : [];
    const safeCatalog = rawProducts.map((p, idx) => ({
          sku: String(p.sku || p.id || `SKU-${idx + 1}`),
          nome: String(p.name || 'Item'),
          categoria: String(p.category || 'Geral'),
          descricao: String(p.description || ''),
          especificacoes: [],
          precoCentavos: typeof p.priceCents === 'number' && p.priceCents >= 0 ? p.priceCents : null,
          fotoRealUrl: p.imageUrl ? String(p.imageUrl) : null,
          variacoes: p.variation ? [String(p.variation)] : ['Padrão'],
        }));
    const skipGlm = body?.skipGlm === true;
    const existingCg1 = directory && readJsonFile
      ? await readJsonFile(path.join(directory, 'storefront-cg1.json'), null)
      : null;
    if (!existingCg1?.htmlPublic && !body?.storeBrief) {
      send(res, 409, { ok: false, error: 'Conclua as cinco perguntas do onboarding antes de gerar a vitrine editorial.' });
      return true;
    }
    if (skipGlm && !existingCg1?.htmlPublic) {
      send(res, 409, { ok: false, error: 'A vitrine editorial ainda não foi gerada. Conclua o onboarding para usar o prompt da Seção 2.' });
      return true;
    }
    if (skipGlm && (existingCg1?.rendererMode !== 'editorial_html_v18' || existingCg1?.promptId !== 'estacao2_editorial_html_v18' || !existingCg1?.promptHashes?.storefront)) {
      send(res, 409, { ok: false, error: 'Esta vitrine usa o compilador antigo. Gere a página editorial com o prompt da Seção 2 antes de continuar.' });
      return true;
    }
    if (skipGlm && existingCg1?.rendererMode === 'editorial_html_v18' && existingCg1?.promptId === 'estacao2_editorial_html_v18' && existingCg1?.promptHashes?.storefront && existingCg1?.htmlPublic) {
      send(res, 200, { ok: true, stateDoc: existingCg1, htmlPublic: existingCg1.htmlPublic, htmlEditor: existingCg1.htmlEditor, htmlLength: existingCg1.htmlPublic.length });
      return true;
    }
    if (!skipGlm) {
      const oldBrief = body?.storeBrief || existingCg1?.storeBrief;
      if (!oldBrief) {
        send(res, 409, { ok: false, error: 'O StoreBrief confirmado não está disponível. Conclua o onboarding antes de gerar a página editorial.' });
        return true;
      }
      const oldBySku = new Map((oldBrief.catalogo || []).map((item) => [item.sku, item]));
      const refreshedBrief = body?.storeBrief || {
        ...oldBrief,
        empresa: {
          ...oldBrief.empresa,
          nome: String(prof?.business?.name || oldBrief.empresa.nome),
          segmento: String(prof?.business?.segment || oldBrief.empresa.segmento),
          cidade: String(prof?.business?.city || oldBrief.empresa.cidade || ''),
          endereco: String(prof?.business?.address || oldBrief.empresa.endereco || ''),
          whatsapp: String(prof?.whatsapp?.phoneE164 || oldBrief.empresa.whatsapp).replace(/\D/g, ''),
          heroPhotoUrl: String(prof?.brand?.storefrontPhotoUrl || oldBrief.empresa.heroPhotoUrl || '') || null,
        },
        catalogo: safeCatalog.length > 0 ? safeCatalog.map((item) => ({ ...(oldBySku.get(item.sku) || {}), ...item })) : oldBrief.catalogo,
      };
      const extraIds = (oldBrief.paginasSolicitadas || []).map((pg) => pg.id).filter((id) => id !== 'vitrine');
      const pkg = await buildCompletePackage({ storeBrief: refreshedBrief, extraIds, rendererMode: 'editorial_html_v18', userId: user?.id });
      const stateDoc = {
        ...existingCg1, schemaVersion: 'cg/1.0', storeId: String(user?.id || pkg.storeBrief.empresa.nome),
        baseRevision: String(snap?.current?.revision ?? 0), architectUsed: `${pkg.model}-pipeline`,
        htmlPublic: pkg.vitrineHtml, htmlEditor: pkg.vitrineHtml,
        rendererMode: pkg.rendererMode, promptId: pkg.promptId, promptHashes: pkg.promptHashes, qualityRepairs: pkg.qualityRepairs,
        blueprint: null, storeBrief: pkg.storeBrief,
        extraPages: pkg.extraPages, whatsappPack: pkg.whatsappPack,
        usage: pkg.usage, elapsedMs: pkg.elapsedMs, staleCatalog: false, staleWhatsapp: false,
        updatedAt: new Date().toISOString(),
      };
      if (directory && atomicWriteJson) {
        await atomicWriteJson(path.join(directory, 'storefront-cg1.json'), stateDoc);
        await atomicWriteJson(path.join(directory, 'whatsapp-pack-30.json'), pkg.whatsappPack);
        if (body?.stageWhatsapp !== false) {
          await stageWhatsappPack({ storeId: user?.id || pkg.storeBrief.empresa.nome, profile: prof, storeBrief: pkg.storeBrief, pack: pkg.whatsappPack, directory, readJsonFile, atomicWriteJson });
        }
      }
      send(res, 200, { ok: true, stateDoc, htmlPublic: pkg.vitrineHtml, htmlEditor: pkg.vitrineHtml, htmlLength: pkg.vitrineHtml.length });
      return true;
    }
  }

  if (pathname === '/api/pipeline/extract-catalog') {
    const out = await extractCatalogWithGlm({
      rawText: String(body?.rawText || ''),
      storeName: String(body?.storeName || ''),
    });
    if (directory && atomicWriteJson) {
      await atomicWriteJson(path.join(directory, 'pipeline-catalog.json'), out).catch(() => null);
    }
    send(res, 200, { ok: true, ...out });
    return true;
  }

  if (pathname === '/api/pipeline/onboarding-questions') {
    const out = await generateOnboardingQuestionsWithGlm({
      parte1: body?.parte1 || body || {},
    });
    send(res, 200, { ok: true, ...out });
    return true;
  }

  if (pathname === '/api/pipeline/understand-business') {
    const input = body?.input || body;
    const answers = Array.isArray(input?.perguntasERespostas) ? input.perguntasERespostas : [];
    const answered = (value) => Array.isArray(value) ? value.length > 0 : typeof value === 'string' ? value.trim().length > 0 : value != null && Object.keys(value).length > 0;
    if (answers.length !== 5 || new Set(answers.map((question) => question?.id)).size !== 5 || answers.some((question) => !question?.id || !answered(question?.answer)) || !Array.isArray(input?.catalogoConfirmado) || input.catalogoConfirmado.length === 0) {
      send(res, 409, { ok: false, error: 'Confirme o catálogo real e responda às cinco perguntas antes do entendimento do negócio.' });
      return true;
    }
    let out;
    try {
      out = await understandBusinessWithGlm({ input, userId: user?.id });
    } catch (error) {
      if (error?.cause?.code === 'ECONNREFUSED' || error?.message === 'fetch failed') {
        send(res, 503, { ok: false, code: 'UNDERSTANDING_PROVIDER_UNAVAILABLE', error: 'O provedor de IA do entendimento do negócio está inacessível. Confira o modelo configurado para essa etapa.' });
        return true;
      }
      throw error;
    }
    if (out.status === 'ready' && directory && atomicWriteJson) {
      await atomicWriteJson(path.join(directory, 'pipeline-understanding.json'), { storeBrief: out.storeBrief, promptId: out.promptId, promptHash: out.promptHash, updatedAt: new Date().toISOString() });
    }
    send(res, 200, { ok: true, ...out });
    return true;
  }

  if (pathname === '/api/pipeline/generate-storefront') {
    send(res, 409, { ok: false, error: 'A página só é publicada pelo build-package, depois das cinco respostas e do entendimento do negócio.' });
    return true;
  }

  if (pathname === '/api/pipeline/whatsapp-pack') {
    const statePath = directory ? path.join(directory, 'storefront-cg1.json') : null;
    const stateDoc = statePath && readJsonFile ? await readJsonFile(statePath, null) : null;
    if (stateDoc?.rendererMode !== 'editorial_html_v18' || !stateDoc?.htmlPublic || !stateDoc?.storeBrief) {
      send(res, 409, { ok: false, error: 'Gere primeiro a vitrine editorial com o prompt da Seção 2.' });
      return true;
    }
    if (stateDoc?.staleCatalog) {
      send(res, 409, { ok: false, error: 'Atualize a vitrine antes de gerar o Pack WhatsApp.' });
      return true;
    }
    const sourceBrief = stateDoc.storeBrief;
    const paginaGerada = extractPageContext({ html: stateDoc.htmlPublic, extraPages: stateDoc.extraPages || {}, storeBrief: sourceBrief });
    const out = await generateWhatsappPackWithGlm({
      storeBrief: sourceBrief,
      paginaGerada,
      userId: user?.id,
    });
    if (directory && atomicWriteJson) {
      await atomicWriteJson(path.join(directory, 'whatsapp-pack-30.json'), out).catch(() => null);
      if (stateDoc) await atomicWriteJson(statePath, {
        ...stateDoc,
        whatsappPack: out,
        staleWhatsapp: false,
        promptHashes: { ...stateDoc.promptHashes, whatsapp: out.promptHash },
        updatedAt: new Date().toISOString(),
      });
      const snap = loadProfileState ? await loadProfileState(user, directory).catch(() => null) : null;
      if (snap?.current?.data) {
        if (body?.stageWhatsapp !== false) {
          await stageWhatsappPack({ storeId: user?.id || out.empresa, profile: snap.current.data, storeBrief: sourceBrief, pack: out, directory, readJsonFile, atomicWriteJson });
        }
      }
    }
    send(res, 200, { ok: true, ...out });
    return true;
  }

  if (pathname === '/api/pipeline/recommend-pages') {
    const out = await recommendPagesAndContentWithGlm({
      storeBrief: body?.storeBrief || body,
    });
    send(res, 200, { ok: true, ...out });
    return true;
  }

  if (pathname === '/api/pipeline/onboarding-autofill') {
    const out = await autofillOnboardingStepWithGlm({
      rawText: String(body?.rawText || ''),
      attachmentName: String(body?.attachmentName || ''),
      questionTitle: String(body?.questionTitle || ''),
      questionType: String(body?.questionType || ''),
      options: Array.isArray(body?.options) ? body.options : [],
      skipGlm: Boolean(body?.skipGlm),
    });
    send(res, 200, { ok: true, ...out });
    return true;
  }

  if (pathname === '/api/pipeline/add-page') {
    const statePath = directory ? path.join(directory, 'storefront-cg1.json') : null;
    const stateDoc = statePath && readJsonFile ? await readJsonFile(statePath, null) : null;
    if (stateDoc?.rendererMode !== 'editorial_html_v18' || stateDoc?.promptId !== 'estacao2_editorial_html_v18' || !stateDoc?.promptHashes?.storefront || !stateDoc?.storeBrief || !stateDoc?.htmlPublic || stateDoc?.staleCatalog) {
      send(res, 409, { ok: false, error: 'Gere primeiro a vitrine editorial atualizada antes de adicionar uma página.' });
      return true;
    }
    const rawSlug = String(body?.slug || body?.title || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
    const slug = rawSlug.length >= 2 ? rawSlug : `pagina-${Date.now()}`;
    const title = String(body?.title || 'Nova página').trim().slice(0, 100);
    const objective = String(body?.prompt || body?.objective || title).trim().slice(0, 700);
    const result = await generateEditorialExtraPages({
      storeBrief: stateDoc.storeBrief,
      extraIds: [slug],
      pageRequests: { [slug]: { title, objective, answers: body?.briefAnswers || {} } },
      vitrineHtml: stateDoc.htmlPublic,
      userId: user?.id,
    });
    const extraPages = { ...stateDoc.extraPages, ...result.pages };
    const paginaGerada = extractPageContext({ html: stateDoc.htmlPublic, extraPages, storeBrief: stateDoc.storeBrief });
    const whatsappPack = await generateWhatsappPackWithGlm({ storeBrief: stateDoc.storeBrief, paginaGerada, userId: user?.id });
    const nextState = {
      ...stateDoc, extraPages, extraPageTraces: { ...stateDoc.extraPageTraces, ...result.traces }, whatsappPack,
      promptHashes: { ...stateDoc.promptHashes, whatsapp: whatsappPack.promptHash }, staleWhatsapp: false,
      updatedAt: new Date().toISOString(),
    };
    if (statePath && atomicWriteJson) {
      await atomicWriteJson(statePath, nextState);
      await atomicWriteJson(path.join(directory, 'whatsapp-pack-30.json'), whatsappPack);
      const snap = loadProfileState ? await loadProfileState(user, directory).catch(() => null) : null;
      if (snap?.current?.data) await stageWhatsappPack({ storeId: user?.id || stateDoc.storeBrief.empresa.nome, profile: snap.current.data, storeBrief: stateDoc.storeBrief, pack: whatsappPack, directory, readJsonFile, atomicWriteJson });
    }
    send(res, 200, { ok: true, page: { slug, filename: `${slug}.html`, title }, extraPages, extraPageTraces: result.traces, whatsappPromptHash: whatsappPack.promptHash });
    return true;
  }

  if (pathname === '/api/pipeline/build-package' || pathname === '/api/pipeline/import-authored-package') {
    const authoredImport = pathname === '/api/pipeline/import-authored-package';
    if (authoredImport && (process.env.CG_PERSISTENCE !== 'local' || process.env.CG_ENABLE_AUTHOR_IMPORT !== '1')) {
      send(res, 403, { ok: false, error: 'Importação autoral disponível apenas no laboratório local habilitado.' });
      return true;
    }
    if (body?.rendererMode && body.rendererMode !== 'editorial_html_v18') {
      send(res, 409, { ok: false, error: 'O pacote publicável exige o prompt editorial da Seção 2.' });
      return true;
    }
    if (body?.skipGlm === true) {
      send(res, 403, { ok: false, error: 'O pacote publicável exige os prompts de entendimento, página editorial e WhatsApp.' });
      return true;
    }
    const extraIds = Array.isArray(body?.extraIds) ? body.extraIds : [];
    const inputSummary = { requestedExtraIds: extraIds,
      confirmedCatalogCount: Array.isArray(body?.input?.catalogoConfirmado) ? body.input.catalogoConfirmado.length : 0,
      answeredQuestionsCount: Array.isArray(body?.input?.perguntasERespostas) ? body.input.perguntasERespostas.length : 0 };
    const buildCost = 10 + extraIds.length * 3;
    const clientJobId = String(body?.clientJobId || '').trim();
    if (!authoredImport && !/^job_[a-zA-Z0-9_-]{6,80}$/.test(clientJobId)) {
      send(res, 400, { ok: false, error: 'Identificador da geração ausente ou inválido.' });
      return true;
    }
    const priorJob = !authoredImport && directory ? await readJsonFile(path.join(directory, 'pipeline-generation-jobs', `${clientJobId}.json`), null) : null;
    const tracePath = directory ? path.join(directory, 'pipeline-generation-trace.json') : null;
    let providerStartedAt = 0;
    let packageProvider = '';
    let providerStats = { responseChars: 0, lastChunkAt: null, elapsedMs: 0 };
    const traceStep = async (status, extra = {}) => {
      if (tracePath && atomicWriteJson) {
        const entry = { status, clientJobId, updatedAt: new Date().toISOString(), inputSummary, ...extra };
        await atomicWriteJson(tracePath, entry);
        if (clientJobId) await atomicWriteJson(path.join(directory, 'pipeline-generation-jobs', `${clientJobId}.json`), entry);
      }
    };
    if (!authoredImport) await traceStep('received', { extraIds });
    const catalogMatch = authoredImport ? { ok: true } : inspectCatalogBusinessMatch(body?.input);
    if (!catalogMatch.ok) {
      await traceStep('blocked_catalog_mismatch', catalogMatch);
      send(res, 409, { ok: false, code: 'CATALOG_BUSINESS_MISMATCH',
        error: 'O catálogo parece pertencer a outro tipo de negócio. Volte, remova os itens antigos e confirme os produtos desta loja.' });
      return true;
    }
    const inputHash = createHash('sha256').update(JSON.stringify({ input: body?.input, questionsJson: body?.questionsJson, extraIds })).digest('hex');
    const existing = !authoredImport && directory ? await readJsonFile(path.join(directory, 'storefront-cg1.json'), null) : null;
    if (existing?.buildJobId === clientJobId) {
      if (existing.buildInputHash !== inputHash) {
        send(res, 409, { ok: false, error: 'Esta geração já recebeu dados diferentes. Inicie uma nova tentativa.' });
        return true;
      }
      send(res, 200, { ok: true, vitrineHtml: existing.htmlPublic, extraPages: existing.extraPages, whatsappPack: existing.whatsappPack,
        rendererMode: existing.rendererMode, promptId: existing.promptId, promptHashes: existing.promptHashes, creditsCharged: 0 });
      return true;
    }
    if (body?.replayOnly === true && (priorJob?.status !== 'failed' || priorJob?.details?.phase !== 'validation')) {
      send(res, 409, { ok: false, code: 'SAVED_RESPONSE_UNAVAILABLE',
        error: 'A resposta completa deste job não está disponível para reprodução. Nenhuma nova chamada à IA foi iniciada.' });
      return true;
    }
    if (!authoredImport) {
      await traceStep('checking_credits', { amount: buildCost });
      let creditCheck;
      let creditTimer;
      try {
        creditCheck = await Promise.race([
          ensureSufficientCredits({ user, bearer: ctx.bearer, directory, action: 'generate_full_storefront', amount: buildCost, readJsonFile }),
          new Promise((_, reject) => { creditTimer = setTimeout(() => reject(new Error('A verificação de créditos excedeu 12 segundos.')), 12_000); }),
        ]);
      } catch (error) {
        const message = String(error?.message || error);
        const code = message.includes('excedeu 12 segundos') ? 'CREDIT_CHECK_TIMEOUT' : 'CREDIT_CHECK_FAILED';
        await traceStep('credit_check_failed', { code, error: message.slice(0, 300) });
        send(res, 503, { ok: false, code, error: message.slice(0, 300) });
        return true;
      } finally {
        clearTimeout(creditTimer);
      }
      if (!creditCheck.ok) {
        await traceStep('credit_check_rejected', { code: creditCheck.error, required: buildCost });
        send(res, creditCheck.status || 402, { ok: false, code: creditCheck.error, error: creditCheck.status === 402 ? `Saldo insuficiente: esta criação custa ${buildCost} créditos.` : creditCheck.message || 'Não foi possível verificar os créditos.' });
        return true;
      }
      await traceStep('validating_input');
    }
    let out;
    try {
      let savedResponse = null;
      if (priorJob?.status === 'failed' && priorJob?.details?.phase === 'validation') {
        const expectedHash = packageInputHash({ input: body.input, questionsJson: body.questionsJson, extraIds, userId: user?.id });
        if (priorJob.details.inputHash !== expectedHash) throw Object.assign(new Error('O job salvo pertence a outro input; não é seguro reutilizar a resposta.'), { code: 'PACKAGE_INPUT_INVALID' });
        const partial = await readJsonFile(path.join(directory, 'pipeline-generation-jobs', `${clientJobId}.partial.json`), null);
        if (!partial?.content) throw Object.assign(new Error('A resposta anterior não foi preservada por completo; nenhuma nova chamada foi iniciada.'), { code: 'PACKAGE_INCOMPLETE' });
        savedResponse = { content: partial.content, finishReason: priorJob.details.finishReason, usage: priorJob.details.usage,
          model: priorJob.details.model, provider: priorJob.details.provider, elapsedMs: 0 };
        await traceStep('replaying_saved_response', { sourceJobId: clientJobId, inputHash: expectedHash });
      }
      out = authoredImport
        ? await buildCodexAuthoredPackage({
            input: body?.input, questionsJson: body?.questionsJson,
            storeBrief: body?.storeBrief, vitrineHtml: body?.vitrineHtml,
            extraPages: body?.extraPages, whatsappPack: body?.whatsappPack,
            extraIds: Array.isArray(body?.extraIds) ? body.extraIds : [], userId: user?.id,
          })
        : await generatePackageWithOneDeepSeekCall({ input: body?.input, questionsJson: body?.questionsJson, extraIds, userId: user?.id, savedResponse,
            onRequestStart: async ({ provider, model }) => {
              packageProvider = provider;
              providerStartedAt = Date.now();
              await traceStep('provider_request_started', { provider, model, providerStartedAt: new Date(providerStartedAt).toISOString() });
            },
            onProgress: async (content, meta) => {
              const elapsedMs = Date.now() - providerStartedAt;
              const safeContent = typeof content === 'string' ? content : '';
              const prevChars = Number(providerStats.responseChars || 0);
              const nextChars = Math.max(prevChars, safeContent.length);
              providerStats = {
                responseChars: nextChars,
                lastChunkAt: new Date().toISOString(),
                elapsedMs,
                ...(Array.isArray(meta?.completedArtifacts) ? { completedArtifacts: meta.completedArtifacts } : {}),
                ...(meta?.latestArtifactLabel ? { latestArtifactLabel: meta.latestArtifactLabel } : {}),
              };
              if (safeContent && directory && atomicWriteJson) await atomicWriteJson(path.join(directory, 'pipeline-generation-jobs', `${clientJobId}.partial.json`), {
                clientJobId, updatedAt: providerStats.lastChunkAt, content: safeContent,
              });
              await traceStep('provider_streaming', { provider: packageProvider, providerStartedAt: new Date(providerStartedAt).toISOString(),
                ...providerStats, charsPerSecond: Math.round(nextChars * 1000 / Math.max(1, elapsedMs)) });
            } });
    } catch (error) {
      await traceStep('failed', { code: error?.code || 'GENERATION_ERROR',
        message: String(error?.message || error), details: error?.generationTrace || null, ...providerStats });
      if (authoredImport || ['PACKAGE_INPUT_INVALID', 'PACKAGE_TRUNCATED', 'PACKAGE_INCOMPLETE', 'PACKAGE_VALIDATION_FAILED', 'GENERATION_NOT_READY', 'NICHE_VISUAL_QUALITY_FAILED'].includes(error?.code)) {
        send(res, 422, { ok: false, code: error.code, error: error.message, trace: error.generationTrace || null });
        return true;
      }
      send(res, 502, { ok: false, code: error?.code || 'PACKAGE_GENERATION_FAILED',
        error: `Falha na geração ou validação do pacote: ${String(error?.message || error).slice(0, 400)}` });
      return true;
    }
    if (out.rendererMode !== 'editorial_html_v18' || out.promptId !== 'estacao2_editorial_html_v18' || !out.promptHashes?.storefront || !out.promptHashes?.whatsapp) {
      send(res, 422, { ok: false, error: 'Pacote sem prova dos prompts editoriais e WhatsApp. Nada foi publicado.' });
      return true;
    }
    if (directory && atomicWriteJson) {
      const generationProfileRevision = Number((await loadProfileState(user, directory).catch(() => null))?.current?.revision) || 0;
      await atomicWriteJson(path.join(directory, 'pipeline-understanding.json'), { ...out.understanding, source: out.source, updatedAt: new Date().toISOString() });
      await traceStep(authoredImport ? 'codex_authored_visual_review_required' : 'validated_draft', out.generationTrace);
      await atomicWriteJson(path.join(directory, 'storefront-cg1.json'), {
        schemaVersion: 'cg/1.0',
        baseRevision: String(generationProfileRevision),
        storeId: out.storeBrief?.empresa?.nome || 'store',
        buildJobId: authoredImport ? null : clientJobId,
        buildInputHash: authoredImport ? null : inputHash,
        buildCost: authoredImport ? 0 : buildCost,
        architectUsed: authoredImport ? 'codex-author-pipeline' : `${out.providers?.storefront || packageProvider}-single-call-pipeline`,
        source: out.source,
        htmlPublic: out.vitrineHtml,
        htmlEditor: out.vitrineHtml,
        rendererMode: out.rendererMode,
        promptId: out.promptId,
        promptHashes: out.promptHashes,
        qualityRepairs: out.qualityRepairs,
        blueprint: out.blueprint,
        storeBrief: out.storeBrief,
        usage: out.usage,
        usageSummary: out.generationTrace?.usageSummary || null,
        storeContextRevision: out.generationTrace?.storeContextRevision || null,
        elapsedMs: out.elapsedMs,
        extraPages: out.extraPages,
        extraPageTraces: out.extraPageTraces,
        whatsappPack: out.whatsappPack,
        staleCatalog: false,
        staleWhatsapp: false,
        updatedAt: new Date().toISOString(),
      });
      if (out.whatsappPack) {
        await atomicWriteJson(path.join(directory, 'whatsapp-pack-30.json'), out.whatsappPack);
      }
    }
    send(res, 200, {
      ok: true,
      creditsCharged: 0,
      vitrineLength: out.vitrineHtml.length,
      extraCount: Object.keys(out.extraPages || {}).length,
      ...out,
    });
    return true;
  }

  send(res, 404, { ok: false, error: 'Rota pipeline não encontrada.' });
  return true;
}
