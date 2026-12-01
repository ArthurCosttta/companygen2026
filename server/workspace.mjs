import { mkdir, readdir, readFile, realpath, writeFile, rename, rm, stat } from 'node:fs/promises';
import { execFile, fork } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { pipeline } from 'node:stream/promises';
import JSZip from 'jszip';
import { stripSecretKeys } from './pii-scrubber.mjs';
import {
  normalizeProfile,
  diffProfile,
  buildBotProjections,
  buildPublicStoreProjection,
  buildDashboardProjection,
  recalculateOrderTotals,
  isValidProductionPhone,
  computeDigest,
} from './sync-engine.mjs';
import { handleSpreadsheetRoutes } from './ai-spreadsheet-engine.mjs';
import {
  handleWhatsappAiRoutes,
} from './whatsapp/core/index.mjs';
import { computeD1FunnelMetrics } from './whatsapp/compute-d1-funnel.mjs';
import { notifyOrderStageToWhatsapp } from './whatsapp/notify-order-stage.mjs';
import { pushStoreNotificationEvent } from './whatsapp/push-notification.mjs';
import { handleGlobalAiRoutes } from './ai-global-agent.mjs';
import { mutateOrders, readOrders } from './stores/orders-store.mjs';
import { handleAccessAndCheckoutRoutes, resolveSupabaseAdminConfig, verifyLocalShowcaseToken } from './access-and-checkout.mjs';
import {
  handleAdminRoutes,
  handlePublicOrUserFleetRoutes,
  isAdminRequest,
  recordUserTouchAndCheckBan,
} from './admin-console.mjs';
import { checkUserAiTierLimit } from './middleware/ai-budget.mjs';
import { BoundedTtlMap } from './middleware/bounded-map.mjs';
import { resolveClientIp } from './middleware/client-ip.mjs';
import {
  appendSessionTimelineEvent,
  recordCrashTelemetry,
} from './crash-telemetry.mjs';
import { handleCatalogWorkspaceRoutes } from './catalog-batch-enricher.mjs';
import { handlePromptStudioRoutes, handleStorePipelineRoutes } from './lib/store-pipeline-routes.mjs';
import { handleCg1IntentRoutes } from './cg1-intent-pipeline.mjs';
import { patchEditorialCatalogData } from './lib/editorial-catalog-data.mjs';
import { createPublishedStorefrontSnapshot, isPublishableEditorialState } from './lib/storefront-publication.mjs';
import {
  downloadStorefrontFileFromStorage,
  fetchCloudPublishedFlag,
  isCloudStorageEnabled,
} from './supabase-storage-sync.mjs';
import { loadStorefrontSnapshot, resolveStoreOwnerId } from './public-storefront-loader.mjs';
import { subscribePublishedStorefront } from './lib/storefront-publication-events.mjs';
import { sanitizePublicStorefrontHtml } from '../shared/storefront-public-export.mjs';
import { getWebviewScriptsBundle } from '../shared/whatsapp-webview/index.mjs';
import { signWebviewScriptsPayload } from '../shared/webview-scripts-signer.mjs';
import {
  handlePublicQrRedirect,
  handleSupportAndQrClientRoutes,
} from './support-and-qr.mjs';
import {
  handleStorefrontMoldeRoutes,
  getStorefrontMoldeDir,
  readStorefrontMoldeState,
  syncStorefrontMoldeFromProfile,
  writeStorefrontMoldeToDisk,
} from './storefront-molde-fs.mjs';
import { sanitizeImageUrl } from './media-sanitize.mjs';
import { uploadStorefrontFileToStorage } from './supabase-storage-sync.mjs';

const execFileAsync = promisify(execFile);
const app = fileURLToPath(new URL('../', import.meta.url));
const cloud = JSON.parse((await readFile(path.join(app, 'src/config/supabase-public.json'), 'utf8')).replace(/^\uFEFF/, ''));
const routes = new Map([
  ['/api/dados', 'GET'],
  ['/api/whatsapp/perfil', 'GET'],
  ['/api/conversas/pagina', 'POST'],
  ['/api/sessao/connect', 'POST'],
  ['/api/sessao/pausar', 'POST'],
  ['/api/sessao/reset', 'POST'],
  ['/api/onboarding/salvar', 'POST'],
  ['/api/onboarding/reset', 'POST'],
  ['/api/config/save', 'POST'],
  ['/api/config_loja', 'POST'],
  ['/api/chat/new', 'POST'],
  ['/api/chat/send', 'POST'],
  ['/api/chat/modo-atendimento', 'POST'],
  ['/api/fluxo/simular', 'POST'],
  ['/api/skus/adicionar', 'POST'],
  ['/api/skus/sync', 'POST'],
  ['/api/skus/remover', 'POST'],
  ['/api/catalogo/foto', 'POST'],
  ['/api/templates/save', 'POST'],
  ['/api/documentos/save', 'POST'],
  ['/api/documentos/delete', 'POST'],
  ['/api/upload-imagem', 'POST'],
  ['/api/importar-imagem', 'POST'],
]);

export async function pruneStaleLocalWorkspaces(
  root,
  {
    keepUserId = '',
    maxCachedStores = Number(process.env.CG_LOCAL_CACHE_MAX_STORES || 15),
    activeWorkerUserIds = new Set(),
  } = {},
) {
  const limit = Math.max(1, Number.isFinite(maxCachedStores) ? maxCachedStores : 15);
  let entries;
  try {
    entries = await readdir(root, { withFileTypes: true });
  } catch {
    return { scanned: 0, pruned: [] };
  }

  const cachedDirs = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const uid = entry.name;
    if (!uid || uid === 'public-visitor') continue;
    const moldeDir = getStorefrontMoldeDir(path.join(root, uid));
    try {
      const st = await stat(moldeDir);
      cachedDirs.push({ uid, moldeDir, mtimeMs: st.mtimeMs });
    } catch {
      // No local storefront-molde cache in this folder
    }
  }

  if (cachedDirs.length <= limit) {
    return { scanned: cachedDirs.length, pruned: [] };
  }

  cachedDirs.sort((a, b) => b.mtimeMs - a.mtimeMs);
  const pruned = [];
  let kept = 0;

  for (const item of cachedDirs) {
    const pinned = item.uid === keepUserId || activeWorkerUserIds.has(item.uid);
    if (pinned || kept < limit) {
      kept += 1;
      continue;
    }
    try {
      await rm(item.moldeDir, { recursive: true, force: true });
      pruned.push(item.uid);
    } catch {
      // Ignore concurrent cleanup failure
    }
  }

  return { scanned: cachedDirs.length, pruned };
}

export async function ensureMoldeFromProfile(directory, profile) {
  const ir = profile?.storeLayout?.formulasIr;
  if (!ir) return false;
  const current = await readStorefrontMoldeState(directory);
  if (current?.formulasIr) {
    const diskUpdatedAt = String(current.formulasIr.updatedAt || '');
    const profUpdatedAt = String(ir.updatedAt || profile?.storeLayout?.updatedAt || '');
    const diskMs = diskUpdatedAt ? Date.parse(diskUpdatedAt) : 0;
    const profMs = profUpdatedAt ? Date.parse(profUpdatedAt) : 0;
    if (!Number.isFinite(profMs) || profMs <= 0 || (Number.isFinite(diskMs) && diskMs > 0 && profMs <= diskMs)) {
      return false;
    }
  }
  await writeStorefrontMoldeToDisk({
    directory,
    formulasIr: ir,
    imageJobs: Array.isArray(ir.imagePlan) ? ir.imagePlan : [],
  });
  return true;
}

class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function send(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'private, no-store' });
  res.end(JSON.stringify(data));
  return true;
}

async function readJson(req, max = 24 * 1024 * 1024) {
  if (req.method === 'POST' || req.method === 'PUT') {
    const contentType = String(req.headers?.['content-type'] || '').toLowerCase();
    if (!contentType.includes('application/json')) {
      throw new ApiError(415, 'Content-Type deve ser application/json.');
    }
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > max) {
      req.resume();
      throw new ApiError(413, 'Arquivo ou solicitação grande demais.');
    }
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
  } catch {
    throw new ApiError(400, 'Dados inválidos.');
  }
}

function privateFile(name) {
  return /^[\w-]+\.(png|jpe?g|webp|gif|ogg|opus|mp3|wav)$/i.test(name);
}

export function createWorkspaceApi(options = {}) {
  const url = (process.env.CG_SUPABASE_URL || process.env.VITE_SUPABASE_URL || cloud.url).replace(/\/$/, '');
  const key = process.env.CG_SUPABASE_PUBLISHABLE_KEY || process.env.VITE_SUPABASE_PUBLISHABLE_KEY || cloud.publishableKey;
  const root = path.resolve(options.root || process.env.CG_DATA_DIR || path.join(os.homedir(), '.companygen', 'workspaces'));
  const bot = path.resolve(options.bot || process.env.CG_WHATSAPP_BOT || path.join(
    os.homedir(), 'Documents', 'Codex', '2026-11-07', 'teste-whatsapp-ia', 'bot.js'
  ));
  const request = options.fetch || fetch;
  const workers = new Map();
  const writes = new Map();
  const sessions = new Map();
  const whatsappCloud = new Map();
  const MAX_WHATSAPP_CLOUD_CACHE = 100;
  function setWhatsappCloudState(uid, value) {
    if (whatsappCloud.has(uid)) whatsappCloud.delete(uid);
    whatsappCloud.set(uid, value);
    if (whatsappCloud.size > MAX_WHATSAPP_CLOUD_CACHE) {
      for (const [k, v] of whatsappCloud.entries()) {
        if (whatsappCloud.size <= MAX_WHATSAPP_CLOUD_CACHE) break;
        if (k !== uid && !workers.has(k) && !v?.syncing) {
          whatsappCloud.delete(k);
        }
      }
    }
  }
  const recentOrderDedupe = new Map();
  const inflightIdentify = new Map();
  const telemetryRateByIp = new BoundedTtlMap({ maxEntries: 600, defaultTtlMs: 60_000 });
  let activeSearches = 0;

  async function cloudFetch(route, token, init) {
    const method = (init?.method || 'GET').toUpperCase();
    const maxAttempts = 3;
    const timeoutMs = method === 'GET' ? 3500 : 8000;
    let lastError;
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      try {
        const response = await request(url + route, {
          ...init, signal: AbortSignal.timeout(timeoutMs), redirect: 'error',
          headers: { apikey: key, Authorization: 'Bearer ' + token, ...init?.headers },
        });
        if (attempt === maxAttempts - 1 || response.ok) return response;
        const payload = await response.clone().json().catch(() => null);
        const connectionBusy = payload?.code === 'PGRST003';
        const safeReadRetry = method === 'GET' && [429, 500, 502, 503, 504].includes(response.status);
        if (!connectionBusy && !safeReadRetry) return response;
      } catch (error) {
        lastError = error;
        if (method !== 'GET' || attempt === maxAttempts - 1) throw error;
      }
      await new Promise(resolve => setTimeout(resolve, 150 * (2 ** attempt)));
    }
    throw lastError || new Error('Supabase indisponível.');
  }

  function stateDigest(data) {
    return createHash('sha256').update(JSON.stringify(data || {})).digest('hex');
  }

  async function identify(req) {
    const bearer = /^Bearer ([\w.-]{20,8192})$/i.exec(req.headers.authorization || '')?.[1];
    if (!bearer) throw new ApiError(401, 'Entre na sua conta.');
    const localShowcase = verifyLocalShowcaseToken(bearer);
    if (localShowcase) {
      return { id: localShowcase.id, email: localShowcase.email, bearer, isLocalShowcase: true };
    }
    const digest = createHash('sha256').update(bearer).digest('hex');
    const now = Date.now();
    for (const [id, session] of sessions) if (session.until <= now) sessions.delete(id);
    const cached = sessions.get(digest);
    if (cached) return { id: cached.id, email: cached.email || '', bearer };
    if (inflightIdentify.has(digest)) return inflightIdentify.get(digest);
    const job = (async () => {
      const res = await cloudFetch('/auth/v1/user', bearer).catch(() => null);
      if (!res || res.status >= 500 || res.status === 429) throw new ApiError(503, 'Validação da conta indisponível.');
      if (!res.ok) throw new ApiError(401, 'Sessão expirada. Entre de novo.');
      const authPayload = await res.json();
      const id = authPayload?.id;
      const verifiedEmail = String(authPayload?.email || '').trim().toLowerCase();
      if (typeof id !== 'string' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) {
        throw new ApiError(401, 'Conta inválida.');
      }
      const exp = JSON.parse(Buffer.from(bearer.split('.')[1] || '', 'base64url').toString('utf8')).exp;
      if (typeof exp !== 'number' || exp * 1000 <= now) throw new ApiError(401, 'Sessão expirada.');
      if (sessions.size < 500) {
        sessions.set(digest, { id, email: verifiedEmail, until: Math.min(exp * 1000, now + 15000) });
      }
      return { id, email: verifiedEmail, bearer };
    })().finally(() => {
      if (inflightIdentify.get(digest) === job) inflightIdentify.delete(digest);
    });
    inflightIdentify.set(digest, job);
    return job;
  }

  function queue(id, job) {
    const promise = (writes.get(id) || Promise.resolve()).catch(() => {}).then(job);
    writes.set(id, promise);
    return promise.finally(() => {
      if (writes.get(id) === promise) writes.delete(id);
    });
  }

  async function localState(directory) {
    try {
      return JSON.parse(await readFile(path.join(directory, 'studio.json'), 'utf8'));
    } catch (error) {
      if (error.code === 'ENOENT') return { revision: 0, data: {} };
      throw error;
    }
  }

  async function safeRename(fromPath, toPath) {
    for (let attempt = 0; attempt < 8; attempt += 1) {
      try {
        await rename(fromPath, toPath);
        return;
      } catch (error) {
        if ((error.code === 'EPERM' || error.code === 'EBUSY' || error.code === 'EACCES') && attempt < 7) {
          await new Promise((r) => setTimeout(r, 20 * (attempt + 1)));
          continue;
        }
        throw error;
      }
    }
  }

  async function writeJsonAtomically(filePath, serialized) {
    await mkdir(path.dirname(filePath), { recursive: true, mode: 0o700 });
    const temp = filePath + '.' + randomUUID() + '.tmp';
    try {
      await writeFile(temp, serialized, { mode: 0o600 });
      await safeRename(temp, filePath);
    } finally {
      await rm(temp, { force: true }).catch(() => {});
    }
  }

  async function atomicWriteJson(filePath, value) {
    const serialized = JSON.stringify(value, null, 2);
    await writeJsonAtomically(filePath, serialized);
    const showcaseId = 'bbbbbbbb-2222-4222-8222-222222222222';
    const norm = path.resolve(filePath);
    const marker = path.sep + showcaseId + path.sep;
    const idx = norm.indexOf(marker);
    if (idx >= 0) {
      const rel = norm.slice(idx + marker.length);
      const repoShowcaseDir = path.resolve(app, 'workspaces', showcaseId);
      const mirrorTarget = path.join(repoShowcaseDir, rel);
      if (mirrorTarget !== norm) {
        try {
          await writeJsonAtomically(mirrorTarget, serialized);
          if (rel === 'profile.json') {
            await writeJsonAtomically(path.join(repoShowcaseDir, 'studio.json'), serialized);
            await writeJsonAtomically(path.join(path.dirname(norm), 'studio.json'), serialized);
          }
        } catch {}
      }
    }
  }

  async function readJsonFile(filePath, fallback) {
    try {
      const raw = (await readFile(filePath, 'utf8')).replace(/^\uFEFF/, '');
      return JSON.parse(raw);
    } catch (error) {
      if (error.code === 'ENOENT') return fallback;
      throw error;
    }
  }

  function isLocalOrShowcaseBearer(bearer) {
    return (
      process.env.CG_PERSISTENCE === 'local' ||
      !bearer ||
      String(bearer).startsWith('cg-local-showcase.')
    );
  }

  async function cloudProfile(id, bearer) {
    if (isLocalOrShowcaseBearer(bearer)) return null;
    const res = await cloudFetch('/rest/v1/cg_business_profile?select=revision,data,updated_at&user_id=eq.' + id, bearer);
    const payload = await res.json();
    if (res.status === 404 && ['PGRST205', '42P01'].includes(payload?.code)) return null;
    if (!res.ok) throw new ApiError(503, 'Não foi possível carregar a ficha no Supabase.');
    return payload[0] || { revision: 0, data: {}, updated_at: null };
  }

  async function cloudSaveProfile(bearer, revision, data) {
    if (isLocalOrShowcaseBearer(bearer)) return revision + 1;
    const result = await cloudFetch('/rest/v1/rpc/cg_put_business_profile', bearer, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_revision: revision, p_data: data }),
    });
    const value = await result.json();
    if (value?.code === '40001') throw new ApiError(409, 'A ficha foi atualizada em outra aba.');
    if (!result.ok || !Number.isSafeInteger(value)) throw new ApiError(503, 'Não foi possível salvar a ficha no Supabase.');
    return value;
  }

  async function cloudOrders(id, bearer) {
    if (isLocalOrShowcaseBearer(bearer)) return null;
    const res = await cloudFetch('/rest/v1/cg_orders?select=*&user_id=eq.' + id + '&order=created_at.desc&limit=100', bearer);
    const payload = await res.json();
    if (res.status === 404 && ['PGRST205', '42P01'].includes(payload?.code)) return null;
    if (!res.ok) return null;
    return Array.isArray(payload) ? payload : [];
  }

  async function cloudUpsertOrder(bearer, order) {
    if (isLocalOrShowcaseBearer(bearer)) return null;
    const res = await cloudFetch('/rest/v1/cg_orders?on_conflict=user_id,order_ref', bearer, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=representation' },
      body: JSON.stringify({
        order_ref: order.order_ref,
        customer_jid: order.customer_jid || '',
        customer_name: order.customer_name || '',
        items: order.items || [],
        subtotal_cents: order.subtotal_cents || 0,
        shipping_cents: order.shipping_cents || 0,
        total_cents: order.total_cents || 0,
        payment_method: order.payment_method || 'pendente',
        delivery_address: order.delivery_address || {},
        status: order.status || 'aguardando_dados',
        source_revision: order.source_revision || 0,
      }),
    });
    if (!res.ok) return null;
    const payload = await res.json().catch(() => null);
    return Array.isArray(payload) ? payload[0] : payload;
  }

  async function cloudMetrics(id, bearer) {
    if (isLocalOrShowcaseBearer(bearer)) return null;
    const res = await cloudFetch('/rest/v1/cg_store_metrics?select=visits_total,visits_by_day&user_id=eq.' + id, bearer);
    const payload = await res.json();
    if (res.status === 404 && ['PGRST205', '42P01'].includes(payload?.code)) return null;
    if (!res.ok) return null;
    return payload[0] || { visits_total: 0, visits_by_day: {} };
  }

  async function writeBotProjectionFiles(directory, projections) {
    await mkdir(directory, { recursive: true, mode: 0o700 });
    await atomicWriteJson(path.join(directory, 'config_loja.json'), projections.configLoja);
    await atomicWriteJson(path.join(directory, 'skus.json'), projections.skus);
    const currentConfig = await readJsonFile(path.join(directory, 'configuracoes.json'), {});
    const mergedConfig = {
      ...currentConfig,
      ...projections.configuracoesPatch,
    };
    await atomicWriteJson(path.join(directory, 'configuracoes.json'), mergedConfig);
  }

  async function notifyWorkerProfile(userId, projections) {
    const workerPromise = workers.get(userId);
    if (!workerPromise) return false;
    try {
      const worker = await workerPromise;
      if (worker?.child && !worker.child.killed && worker.child.connected) {
        worker.child.send({ type: 'profile:updated', projections });
        return true;
      }
    } catch {}
    return false;
  }

  async function cloudState(id, bearer) {
    if (isLocalOrShowcaseBearer(bearer)) return null;
    const res = await cloudFetch('/rest/v1/cg_workspace_state?select=revision,data&user_id=eq.' + id, bearer);
    const payload = await res.json();
    if (res.status === 404 && ['PGRST205', '42P01'].includes(payload.code)) return null;
    if (!res.ok) throw new ApiError(503, 'Não foi possível carregar o workspace no Supabase.');
    return payload[0] || { revision: 0, data: {} };
  }

  async function cloudSave(bearer, revision, data) {
    if (isLocalOrShowcaseBearer(bearer)) return revision + 1;
    const result = await cloudFetch('/rest/v1/rpc/cg_put_workspace', bearer, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_revision: revision, p_data: data }),
    });
    const value = await result.json();
    if (value?.code === '40001') throw new ApiError(409, 'O workspace foi atualizado em outra aba.');
    if (!result.ok || !Number.isSafeInteger(value)) throw new ApiError(503, 'Não foi possível salvar no Supabase.');
    return value;
  }

  function catalogOnlyWhatsappState(data) {
    const source = data && typeof data === 'object' ? data : {};
    return {
      schemaVersion: 1,
      config: source.config && typeof source.config === 'object' ? source.config : {},
      configLoja: source.configLoja && typeof source.configLoja === 'object' ? source.configLoja : {},
      skus: Array.isArray(source.skus) ? source.skus : [],
      templates: Array.isArray(source.templates) || Array.isArray(source.templates?.items) ? source.templates : [],
      documentos: Array.isArray(source.documentos) ? source.documentos : [],
    };
  }

  async function cloudWhatsappState(id, bearer) {
    if (isLocalOrShowcaseBearer(bearer)) return null;
    const res = await cloudFetch('/rest/v1/cg_whatsapp_state?select=revision,data,updated_at&user_id=eq.' + id, bearer);
    const payload = await res.json();
    if (res.status === 404 && ['PGRST205', '42P01'].includes(payload.code)) return null;
    if (!res.ok) throw new ApiError(503, 'Não foi possível carregar o WhatsApp no Supabase.');
    const row = payload[0];
    return row ? { ...row, data: catalogOnlyWhatsappState(row.data) } : { revision: 0, data: catalogOnlyWhatsappState({}), updated_at: null };
  }

  async function cloudSaveWhatsapp(bearer, revision, data) {
    const result = await cloudFetch('/rest/v1/rpc/cg_put_whatsapp_state', bearer, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_revision: revision, p_data: data }),
    });
    const value = await result.json();
    if (value?.code === '40001') throw new ApiError(409, 'O WhatsApp foi atualizado em outro servidor.');
    if (!result.ok || !Number.isSafeInteger(value)) throw new ApiError(503, 'Não foi possível salvar o WhatsApp no Supabase.');
    return value;
  }

  function mediaNames(data) {
    const found = new Set();
    const text = JSON.stringify(data || {});
    for (const match of text.matchAll(/\/media\/([\w-]+\.(?:png|jpe?g|webp|gif|ogg|opus|mp3|wav))/gi)) found.add(match[1]);
    return [...found];
  }

  function mediaType(name) {
    const ext = path.extname(name).toLowerCase();
    if (ext === '.png') return 'image/png';
    if (ext === '.webp') return 'image/webp';
    if (ext === '.gif') return 'image/gif';
    if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
    if (ext === '.mp3') return 'audio/mpeg';
    if (ext === '.wav') return 'audio/wav';
    return 'audio/ogg';
  }

  async function uploadWhatsappMedia(id, bearer, directory, data, uploaded) {
    const mediaDir = path.join(directory, 'media');
    for (const name of mediaNames(data)) {
      if (uploaded.has(name)) continue;
      let content;
      try { content = await readFile(path.join(mediaDir, name)); } catch (error) {
        if (error.code === 'ENOENT') continue;
        throw error;
      }
      const response = await cloudFetch('/storage/v1/object/cg-whatsapp-media/' + id + '/' + encodeURIComponent(name), bearer, {
        method: 'POST',
        headers: { 'Content-Type': mediaType(name), 'x-upsert': 'true' },
        body: content,
      });
      if (!response.ok) throw new ApiError(503, 'Não foi possível salvar uma mídia do WhatsApp no Supabase.');
      uploaded.add(name);
    }
  }

  async function downloadWhatsappMedia(id, bearer, directory, data) {
    const mediaDir = path.join(directory, 'media');
    await mkdir(mediaDir, { recursive: true, mode: 0o700 });
    for (const name of mediaNames(data)) {
      const destination = path.join(mediaDir, name);
      try { await stat(destination); continue; } catch (error) { if (error.code !== 'ENOENT') throw error; }
      const response = await cloudFetch('/storage/v1/object/authenticated/cg-whatsapp-media/' + id + '/' + encodeURIComponent(name), bearer);
      if (!response.ok) continue;
      const content = Buffer.from(await response.arrayBuffer());
      if (content.length <= 15 * 1024 * 1024) await writeFile(destination, content, { mode: 0o600 });
    }
  }

  async function writeWhatsappSnapshot(directory, snapshot) {
    if (!snapshot || typeof snapshot !== 'object' || snapshot.schemaVersion !== 1) return;
    await mkdir(directory, { recursive: true, mode: 0o700 });
    const entries = [
      ['configuracoes.json', snapshot.config],
      ['config_loja.json', snapshot.configLoja],
      ['skus.json', snapshot.skus],
      ['templates.json', snapshot.templates],
    ];
    for (const [name, value] of entries) {
      if (value === undefined) continue;
      const temp = path.join(directory, randomUUID() + '.tmp');
      await writeFile(temp, JSON.stringify(value), { mode: 0o600 });
      await rename(temp, path.join(directory, name));
    }
    const docs = path.join(directory, 'contexto', 'documentos');
    await mkdir(docs, { recursive: true, mode: 0o700 });
    for (const document of Array.isArray(snapshot.documentos) ? snapshot.documentos : []) {
      if (/^[\w-]{1,100}\.(txt|md)$/.test(document?.id || '') && typeof document.conteudo === 'string') {
        await writeFile(path.join(docs, document.id), document.conteudo, { mode: 0o600 });
      }
    }
  }

  async function hydrateWhatsapp(user, directory) {
    const remote = await cloudWhatsappState(user.id, user.bearer);
    if (!remote) {
      setWhatsappCloudState(user.id, { available: false, revision: 0, uploaded: new Set(), lastSync: 0, error: 'Migração pendente.' });
      return;
    }
    // @cg:reads disk:supabase-whatsapp.json
    const markerFile = path.join(directory, 'supabase-whatsapp.json');
    let marker = { revision: 0 };
    try { marker = JSON.parse(await readFile(markerFile, 'utf8')); } catch {}
    let localExists = true;
    try { await stat(path.join(directory, 'configuracoes.json')); } catch { localExists = false; }
    if (remote.revision > 0 && (!localExists || remote.revision > (marker.revision || 0))) {
      await writeWhatsappSnapshot(directory, remote.data);
      await downloadWhatsappMedia(user.id, user.bearer, directory, remote.data);
      await atomicWriteJson(markerFile, { revision: remote.revision, syncedAt: remote.updated_at });
    }
    setWhatsappCloudState(user.id, {
      available: true, revision: remote.revision, uploaded: new Set(mediaNames(remote.data)),
      lastSync: 0, syncedAt: remote.updated_at, error: '',
      lastDigest: remote.revision > 0 ? stateDigest(remote.data) : '',
    });
  }

  async function storage(req, res, user, directory) {
    if (!['GET', 'PUT'].includes(req.method)) throw new ApiError(405, 'Método indisponível.');
    const body = req.method === 'PUT' ? await readJson(req) : null;
    await queue(user.id, async () => {
      const remote = await cloudState(user.id, user.bearer);
      const provider = remote ? 'supabase' : 'servidor';
      let current = remote || await localState(directory);

      if (req.method === 'GET') {
        if (remote?.revision === 0) {
          const local = await localState(directory);
          if (local.revision > 0) {
            try {
              current = { data: local.data, revision: await cloudSave(user.bearer, 0, local.data) };
            } catch (error) {
              if (error.status !== 409) throw error;
              current = await cloudState(user.id, user.bearer);
            }
          }
        }
        send(res, 200, { ...current, provider });
        return;
      }

      if (!body || !Number.isSafeInteger(body.revision) || body.revision < 0 ||
          !body.data || typeof body.data !== 'object' || Array.isArray(body.data)) {
        throw new ApiError(400, 'Dados de workspace inválidos.');
      }
      if (body.revision !== current.revision) throw new ApiError(409, 'O workspace foi atualizado em outra aba.');
      const next = { revision: current.revision + 1, data: body.data };
      if (remote) {
        next.revision = await cloudSave(user.bearer, current.revision, body.data);
      } else {
        await mkdir(directory, { recursive: true, mode: 0o700 });
        const temp = path.join(directory, randomUUID() + '.tmp');
        try {
          await writeFile(temp, JSON.stringify(next), { mode: 0o600 });
          await rename(temp, path.join(directory, 'studio.json'));
        } finally {
          await rm(temp, { force: true });
        }
      }
      send(res, 200, { revision: next.revision, provider });
    });
  }

  async function acquireWorkerLock(file, lease) {
    try {
      await writeFile(file, JSON.stringify({ pid: process.pid, lease }), { flag: 'wx', mode: 0o600 });
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      let old;
      try { old = JSON.parse(await readFile(file, 'utf8')); } catch {
        throw new ApiError(409, 'A conexão está sendo iniciada por outra instância.');
      }
      if (!Number.isInteger(old.pid)) throw new ApiError(409, 'Confira a conexão em uso no servidor.');
      try {
        process.kill(old.pid, 0);
        throw new ApiError(409, 'Esta conta já está aberta em outra instância do serviço.');
      } catch (probe) {
        if (probe.code !== 'ESRCH') throw probe;
      }
      await rm(file);
      await writeFile(file, JSON.stringify({ pid: process.pid, lease }), { flag: 'wx', mode: 0o600 });
    }
  }

  async function releaseWorkerLock(file, lease) {
    try {
      const current = JSON.parse(await readFile(file, 'utf8'));
      if (current.lease === lease) await rm(file);
    } catch {}
  }

  async function startWorker(user, directory) {
    const id = user.id;
    if (workers.has(id)) return workers.get(id);
    if (workers.size >= 16) throw new ApiError(503, 'Limite de conexões simultâneas do servidor.');
    const worker = (async () => {
      await stat(bot).catch(() => { throw new ApiError(503, 'O serviço WhatsApp precisa ser configurado neste servidor.'); });
      await mkdir(directory, { recursive: true, mode: 0o700 });
      await hydrateWhatsapp(user, directory);
      const lock = path.join(directory, 'worker.lock');
      const lease = randomUUID();
      await acquireWorkerLock(lock, lease);
      const secret = randomUUID() + randomUUID();
      const child = fork(bot, [], {
        cwd: directory, execArgv: [], stdio: ['ignore', 'ignore', 'ignore', 'ipc'], windowsHide: true,
        env: {
          ...Object.fromEntries(Object.entries(process.env).filter(([name]) =>
            /^(PATH|SYSTEMROOT|WINDIR|TEMP|TMP|USERPROFILE|HOME|LOCALAPPDATA|APPDATA|WHATSAPP_HUNT_PYTHON)$/i.test(name))),
          COMPANYGEN_WORKER_TOKEN: secret,
        },
      });
      const closed = new Promise(resolve => {
        const finish = () => {
          workers.delete(id);
          void releaseWorkerLock(lock, lease).finally(resolve);
        };
        child.once('exit', finish);
        child.once('error', finish);
      });
      const port = await new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          child.kill();
          reject(new ApiError(503, 'WhatsApp demorou para iniciar.'));
        }, 15000);
        const fail = () => {
          clearTimeout(timer);
          reject(new ApiError(503, 'WhatsApp indisponível.'));
        };
        child.once('error', fail);
        child.once('exit', fail);
        child.on('message', msg => {
          if (!Number.isInteger(msg?.port) || msg.port < 1 || msg.port > 65535) return;
          clearTimeout(timer);
          child.off('exit', fail);
          resolve(msg.port);
        });
      });
      return { child, port, secret, closed };
    })();
    workers.set(id, worker);
    worker.catch(() => { if (workers.get(id) === worker) workers.delete(id); });
    return worker;
  }

  async function exportWhatsapp(worker) {
    const response = await request('http://127.0.0.1:' + worker.port + '/api/estado/exportar', {
      method: 'GET', redirect: 'error', signal: AbortSignal.timeout(15000),
      headers: { 'X-CompanyGen-Worker': worker.secret },
    });
    if (!response.ok) throw new ApiError(503, 'Não foi possível preparar a sincronização do WhatsApp.');
    return response.json();
  }

  async function syncWhatsapp(user, directory, worker, force = false) {
    const state = whatsappCloud.get(user.id);
    if (!state?.available) return state;
    if (!force && Date.now() - state.lastSync < 15000) return state;
    if (state.syncing) {
      if (force) state.dirty = true;
      return state.syncing;
    }
    state.syncing = (async () => {
      try {
        const snapshot = catalogOnlyWhatsappState(await exportWhatsapp(worker));
        const digest = stateDigest(snapshot);
        if (digest === state.lastDigest) {
          state.lastSync = Date.now();
          state.error = '';
          return state;
        }
        await uploadWhatsappMedia(user.id, user.bearer, directory, snapshot, state.uploaded);
        state.revision = await cloudSaveWhatsapp(user.bearer, state.revision, snapshot);
        state.lastDigest = digest;
        state.lastSync = Date.now();
        state.syncedAt = new Date().toISOString();
        state.error = '';
        await atomicWriteJson(path.join(directory, 'supabase-whatsapp.json'), {
          revision: state.revision,
          syncedAt: state.syncedAt,
        });
      } catch (error) {
        state.error = error instanceof Error ? error.message : 'Falha na sincronização.';
        if (error.status === 409) {
          const remote = await cloudWhatsappState(user.id, user.bearer).catch(() => null);
          if (remote) state.revision = remote.revision;
        }
      } finally {
        state.syncing = null;
        if (state.dirty) {
          state.dirty = false;
          queueMicrotask(() => { void syncWhatsapp(user, directory, worker, true); });
        }
      }
      return state;
    })();
    return state.syncing;
  }

  async function loadProfileState(user, directory) {
    const remote = user?.isLocalShowcase ? null : await cloudProfile(user.id, user.bearer);
    const local = await readJsonFile(path.join(directory, 'profile.json'), { revision: 0, data: {} });
    const remoteRev = Number(remote?.revision || 0);
    const localRev = Number(local?.revision || 0);
    const remoteReady = Boolean(remote?.data?.onboarding?.storeGenerated || remote?.data?.publishedStore?.published);
    const localReady = Boolean(local?.data?.onboarding?.storeGenerated || local?.data?.publishedStore?.published);
    const preferLocal =
      !remote ||
      localRev > remoteRev ||
      (!remoteReady && localReady);

    const provider = preferLocal && !remote ? 'servidor' : remote ? 'supabase' : 'servidor';
    let current = preferLocal ? local : remote;

    if (remote && preferLocal && localRev > 0) {
      try {
        const rev = await cloudSaveProfile(user.bearer, remoteRev, local.data);
        current = { revision: rev, data: local.data };
      } catch (error) {
        if (error?.status === 409) {
          current = await cloudProfile(user.id, user.bearer);
        }
      }
    }
    return { current: current || { revision: 0, data: {} }, remote, provider };
  }

  async function extractInlineMediaAssets(userId, directory, profileObj) {
    if (!profileObj || typeof profileObj !== 'object') return profileObj;
    const cloned = structuredClone(profileObj);
    const moldeDir = getStorefrontMoldeDir(directory);
    const genDir = path.join(moldeDir, 'assets', 'generated');
    let dirEnsured = false;

    const persistDataUrl = async (rawValue, slotHint) => {
      const safe = sanitizeImageUrl(rawValue, { allowDataUrl: true });
      if (!safe) return '';
      const m = /^data:image\/(png|jpe?g|webp|gif);base64,([A-Za-z0-9+/=\s]+)$/i.exec(safe);
      if (!m || safe.length < 4096) return safe;
      const ext = m[1].toLowerCase().replace('jpeg', 'jpg');
      const buf = Buffer.from(m[2].replace(/\s+/g, ''), 'base64');
      if (buf.length === 0 || buf.length > 10 * 1024 * 1024) return '';
      if (!dirEnsured) {
        await mkdir(genDir, { recursive: true });
        dirEnsured = true;
      }
      const hash = createHash('sha1').update(buf).digest('hex').slice(0, 10);
      const safeSlot = String(slotHint || 'media').replace(/[^a-z0-9_-]+/gi, '_').slice(0, 32);
      const relPath = `assets/generated/${safeSlot}_${hash}.${ext}`;
      await writeFile(path.join(moldeDir, relPath), buf);
      if (isCloudStorageEnabled()) {
        await uploadStorefrontFileToStorage({ userId, relativePath: relPath, bytes: buf }).catch(() => false);
      }
      return `/api/store-molde/${encodeURIComponent(userId)}/${relPath}`;
    };

    if (cloned.brand && typeof cloned.brand === 'object') {
      for (const field of ['logoUrl', 'storefrontPhotoUrl', 'heroImageUrl', 'heroBackgroundUrl', 'pageBackgroundUrl']) {
        if (typeof cloned.brand[field] === 'string' && cloned.brand[field]) {
          cloned.brand[field] = await persistDataUrl(cloned.brand[field], `brand_${field}`);
        }
      }
    }
    if (cloned.catalog && Array.isArray(cloned.catalog.products)) {
      for (let i = 0; i < cloned.catalog.products.length; i += 1) {
        const p = cloned.catalog.products[i];
        if (p && typeof p.imageUrl === 'string' && p.imageUrl) {
          p.imageUrl = await persistDataUrl(p.imageUrl, `prod_${p.id || i}`);
        }
      }
    }
    return cloned;
  }

  async function saveProfileState(user, directory, expectedRevision, rawProfile, { preserveRevision = false } = {}) {
    return queue(user.id + ':profile', async () => {
      const { current, remote } = await loadProfileState(user, directory);
      const cleanedMedia = await extractInlineMediaAssets(user.id, directory, rawProfile);
      const nextProfile = normalizeProfile(cleanedMedia);
      if (!nextProfile.publishedStore?.publicSlug && nextProfile.business?.name) {
        const autoSlug = String(nextProfile.business.name)
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '')
          .slice(0, 64);
        if (autoSlug) {
          nextProfile.publishedStore = {
            ...(nextProfile.publishedStore || {}),
            publicSlug: autoSlug,
          };
        }
      }
      const baseRevision = Number.isSafeInteger(expectedRevision) ? expectedRevision : Number(current?.revision || 0);
      if (!preserveRevision && baseRevision !== current.revision) {
        throw new ApiError(409, 'A ficha foi atualizada em outra aba.');
      }
      let nextRevision = current.revision;
      if (remote && !user?.isLocalShowcase) {
        nextRevision = await cloudSaveProfile(user.bearer, baseRevision, nextProfile);
        if (preserveRevision) nextRevision = current.revision;
      } else {
        nextRevision = preserveRevision ? Number(current?.revision || 0) : Number(current?.revision || 0) + 1;
      }
      await atomicWriteJson(path.join(directory, 'profile.json'), { revision: nextRevision, data: nextProfile });
      const bot = buildBotProjections(nextProfile, nextRevision);
      await writeBotProjectionFiles(directory, bot);
      await notifyWorkerProfile(user.id, bot);
      return { revision: nextRevision, profile: nextProfile };
    });
  }

  async function syncLocalOrders(user, directory) {
    const localOrders = await readOrders(directory, readJsonFile);
    const remoteOrders = user?.isLocalShowcase ? null : await cloudOrders(user.id, user.bearer);
    const byRef = new Map();
    if (Array.isArray(remoteOrders)) {
      for (const ord of remoteOrders) {
        if (ord?.order_ref) byRef.set(ord.order_ref, ord);
      }
    }
    if (Array.isArray(localOrders)) {
      for (const ord of localOrders) {
        if (!ord?.order_ref) continue;
        const existing = byRef.get(ord.order_ref);
        if (!existing || new Date(ord.updated_at || 0).getTime() > new Date(existing.updated_at || 0).getTime()) {
          byRef.set(ord.order_ref, ord);
          if (remoteOrders !== null) await cloudUpsertOrder(user.bearer, ord).catch(() => null);
        }
      }
    }
    return [...byRef.values()].sort((a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime());
  }

  async function profileHandler(req, res, user, directory) {
    if (!['GET', 'PUT'].includes(req.method)) throw new ApiError(405, 'Método indisponível.');
    const body = req.method === 'PUT' ? await readJson(req) : null;
    await queue(user.id + ':profile', async () => {
      const { current, remote, provider } = await loadProfileState(user, directory);
      const currentProfile = normalizeProfile(current.data);
      if (req.method === 'GET') {
        const bot = buildBotProjections(currentProfile, current.revision);
        const storePublic = buildPublicStoreProjection(currentProfile, current.revision);
        return send(res, 200, {
          revision: current.revision,
          provider,
          profile: currentProfile,
          projections: { bot, storePublic },
        });
      }

      if (!body || !Number.isSafeInteger(body.revision) || body.revision < 0 ||
          !body.profile || typeof body.profile !== 'object' || Array.isArray(body.profile)) {
        throw new ApiError(400, 'Dados da ficha inválidos.');
      }
      if (body.revision !== current.revision) throw new ApiError(409, 'A ficha foi atualizada em outra aba.');

      const cleanedProfilePayload = await extractInlineMediaAssets(user.id, directory, body.profile);
      const nextProfile = normalizeProfile(cleanedProfilePayload);
      const wantsPublish = Boolean(body.publish) || (!currentProfile.publishedStore.published && nextProfile.publishedStore.published);
      if (wantsPublish) {
        if (!isValidProductionPhone(nextProfile.whatsapp.phoneE164)) {
          throw new ApiError(422, 'Conecte um número de WhatsApp real e confirmado (não placeholder) antes de publicar a loja.');
        }
        const activeProducts = nextProfile.catalog.products.filter(p => p.active);
        if (activeProducts.length === 0) {
          throw new ApiError(422, 'Cadastre pelo menos 1 produto ativo antes de publicar a loja.');
        }
        const missingAsset = activeProducts.find(p => !p.approvedAsset);
        if (missingAsset) {
          throw new ApiError(422, `Confirme ou revise o item "${missingAsset.name}" antes de publicar a loja.`);
        }
        nextProfile.publishedStore = {
          ...nextProfile.publishedStore,
          published: true,
          publishedAt: new Date().toISOString(),
          publicSlug: nextProfile.publishedStore.publicSlug ||
            (nextProfile.business.name || 'loja').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') ||
            'minha-loja',
          sourceRevision: current.revision + 1,
        };
      }

      const prevDigest = computeDigest(currentProfile);
      const nextDigest = computeDigest(nextProfile);
      const diff = diffProfile(currentProfile, nextProfile);

      if (diff.targets.includes('store')) {
        const syncedIr = await syncStorefrontMoldeFromProfile({
          user,
          directory,
          prevProfile: currentProfile,
          nextProfile,
        });
        if (syncedIr) {
          nextProfile.storeLayout = {
            ...(nextProfile.storeLayout || {}),
            formulasIr: syncedIr,
            updatedAt: syncedIr.updatedAt || new Date().toISOString(),
          };
        }
      }

      if (nextProfile.publishedStore?.published === true && (prevDigest !== nextDigest || current.revision === 0)) {
        nextProfile.publishedStore = {
          ...nextProfile.publishedStore,
          sourceRevision: current.revision + 1,
        };
      }

      let nextRevision = current.revision;
      if (prevDigest !== nextDigest || current.revision === 0) {
        if (remote) {
          nextRevision = await cloudSaveProfile(user.bearer, current.revision, nextProfile);
        } else {
          nextRevision = current.revision + 1;
        }
        await atomicWriteJson(path.join(directory, 'profile.json'), { revision: nextRevision, data: nextProfile });
      }

      const cg1Path = path.join(directory, 'storefront-cg1.json');
      const prevCg1 = await readJsonFile(cg1Path, null);
      const shouldRefreshCg1 =
        (Boolean(nextProfile.onboarding?.storeGenerated || nextProfile.publishedStore?.published || prevCg1?.htmlPublic) &&
          (diff.targets.includes('store') ||
            diff.targets.includes('brand') ||
            diff.targets.includes('catalog') ||
            !prevCg1?.htmlPublic));
      if (shouldRefreshCg1 && prevCg1?.rendererMode === 'editorial_html_v18' && prevCg1?.promptId === 'estacao2_editorial_html_v18' && prevCg1?.promptHashes?.storefront && ['catalog', 'brand', 'store'].some((target) => diff.targets.includes(target))) {
        const publishedPath = path.join(directory, 'storefront-cg1-published.json');
        if (currentProfile.publishedStore?.published && isPublishableEditorialState(prevCg1) && !(await readJsonFile(publishedPath, null))) {
          await atomicWriteJson(publishedPath, createPublishedStorefrontSnapshot({
            state: prevCg1,
            profile: currentProfile,
            profileRevision: current.revision,
          }));
        }
        const catalogOnly = diff.changedPaths.length > 0 && diff.changedPaths.every((changed) => changed.startsWith('catalog.'));
        const oldBySku = new Map((prevCg1.storeBrief?.catalogo || []).map((item) => [item.sku, item]));
        const catalogo = nextProfile.catalog.products.filter((item) => item.active !== false).map((item) => ({
          ...(oldBySku.get(item.sku) || {}),
          sku: String(item.sku || item.id),
          nome: String(item.name || ''),
          categoria: String(item.category || 'Geral'),
          descricao: String(item.description || ''),
          precoCentavos: Number.isSafeInteger(item.priceCents) && item.priceCents > 0 ? item.priceCents : null,
          fotoRealUrl: item.imageUrl ? String(item.imageUrl) : null,
          variacoes: item.variation ? [String(item.variation)] : ['Padrão'],
          estoque: item.trackStock ? Math.max(0, Number(item.stock) || 0) : null,
        }));
        let patched = null;
        if (catalogOnly) {
          try {
            patched = patchEditorialCatalogData({ html: prevCg1.htmlPublic, storeBrief: prevCg1.storeBrief, catalogo });
          } catch {
            patched = null;
          }
        }
        const extraPages = prevCg1.extraPages || {};
        const allExtraPagesUpdated = Object.keys(extraPages).length === 0;
        await atomicWriteJson(cg1Path, {
          ...prevCg1,
          ...(patched?.patched ? { htmlPublic: patched.html, htmlEditor: patched.html, storeBrief: patched.storeBrief, extraPages } : {}),
          baseRevision: String(nextRevision),
          staleCatalog: !patched?.patched || !allExtraPagesUpdated,
          staleWhatsapp: true,
          updatedAt: new Date().toISOString(),
        });
        if (!(await readJsonFile(publishedPath, null))) {
          const flowsPath = path.join(directory, 'whatsapp_flows.json');
          const flowDoc = await readJsonFile(flowsPath, { flows: [] });
          if (Array.isArray(flowDoc?.flows)) {
            const flows = flowDoc.flows.map((flow) => String(flow?.id || '').startsWith('cg1_')
              ? { ...flow, status: 'draft', enabledInBot: false }
              : flow);
            await atomicWriteJson(flowsPath, { ...flowDoc, flows });
          }
        }
      }

      const bot = buildBotProjections(nextProfile, nextRevision);
      const storePublic = buildPublicStoreProjection(nextProfile, nextRevision);
      await writeBotProjectionFiles(directory, bot);
      await notifyWorkerProfile(user.id, bot);

      send(res, 200, {
        revision: nextRevision,
        provider,
        profile: nextProfile,
        diff,
        projections: { bot, storePublic },
      });
    });
  }

  async function storePublicHandler(req, res, user, directory) {
    if (req.method !== 'GET') throw new ApiError(405, 'Método indisponível.');
    const { current } = await loadProfileState(user, directory);
    const ir = buildPublicStoreProjection(current.data, current.revision);
    send(res, 200, { revision: current.revision, ir });
  }

  async function storeVisitHandler(req, res, user, directory) {
    if (req.method !== 'POST') throw new ApiError(405, 'Método indisponível.');
    await queue(user.id + ':metrics', async () => {
      const day = new Date().toISOString().slice(0, 10);
      const metricsFile = path.join(directory, 'store_metrics.json');
      const local = await readJsonFile(metricsFile, { visits_total: 0, visits_by_day: {} });
      const nextLocal = {
        visits_total: (Number(local.visits_total) || 0) + 1,
        visits_by_day: {
          ...(local.visits_by_day || {}),
          [day]: (Number(local.visits_by_day?.[day]) || 0) + 1,
        },
      };
      await atomicWriteJson(metricsFile, nextLocal);
      if (!isLocalOrShowcaseBearer(user.bearer)) {
        const remoteRes = await cloudFetch('/rest/v1/rpc/cg_increment_store_visit', user.bearer, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ p_day: day }),
        }).catch(() => null);
        if (remoteRes?.ok) {
          const remoteMetrics = await remoteRes.json().catch(() => null);
          if (remoteMetrics) {
            await atomicWriteJson(metricsFile, remoteMetrics);
            return send(res, 200, { metrics: remoteMetrics });
          }
        }
      }
      send(res, 200, { metrics: nextLocal });
    });
  }

  function buildManualOrderComputation(body, catalogProducts) {
    const products = Array.isArray(catalogProducts) ? catalogProducts : [];
    const byId = new Map();
    const bySku = new Map();
    const byName = new Map();
    for (const prod of products) {
      if (prod?.id) byId.set(String(prod.id).trim(), prod);
      if (prod?.sku) bySku.set(String(prod.sku).trim().toUpperCase(), prod);
      if (prod?.name) byName.set(String(prod.name).trim().toLowerCase(), prod);
    }

    const resolveProduct = (candidate) => {
      const idKey = String(candidate?.productId || '').trim();
      const skuKey = String(candidate?.sku || '').trim().toUpperCase();
      const nameKey = String(candidate?.name || candidate?.customItemName || '').trim().toLowerCase();
      return (idKey && byId.get(idKey)) || (skuKey && bySku.get(skuKey)) || (nameKey && byName.get(nameKey)) || null;
    };

    const items = [];
    const rawItems = Array.isArray(body.items) ? body.items : [];
    if (rawItems.length > 0) {
      for (const raw of rawItems) {
        const matched = resolveProduct(raw);
        const quantity = Math.max(1, Math.min(999, Math.round(Number(raw?.quantity || raw?.qty || 1))));
        let unitPriceCents = 0;
        let lineTotalCents = 0;
        if (raw?.overrideTotalCents !== undefined && raw?.overrideTotalCents !== null && Number.isFinite(Number(raw.overrideTotalCents))) {
          lineTotalCents = Math.max(0, Math.round(Number(raw.overrideTotalCents)));
          unitPriceCents = Math.round(lineTotalCents / quantity);
        } else if (raw?.unitPriceCents !== undefined && raw?.unitPriceCents !== null && Number.isFinite(Number(raw.unitPriceCents))) {
          unitPriceCents = Math.max(0, Math.round(Number(raw.unitPriceCents)));
          lineTotalCents = unitPriceCents * quantity;
        } else if (matched) {
          unitPriceCents = Math.max(0, Math.round(Number(matched.priceCents) || 0));
          lineTotalCents = unitPriceCents * quantity;
        }
        items.push({
          sku: matched?.sku || String(raw?.sku || 'AVULSO').trim().toUpperCase() || 'AVULSO',
          name: matched?.name || String(raw?.customItemName || raw?.name || 'Venda avulsa').trim() || 'Venda avulsa',
          variation: matched?.variation || String(raw?.variation || 'Balcão').trim() || 'Balcão',
          quantity,
          unitPriceCents,
          lineTotalCents,
        });
      }
    } else {
      const matched = resolveProduct(body);
      const explicitTotal = Number(body.overrideTotalCents ?? body.totalCents);
      const lineTotalCents = Number.isFinite(explicitTotal)
        ? Math.max(0, Math.round(explicitTotal))
        : Math.max(0, Math.round(Number(matched?.priceCents) || 0));
      items.push({
        sku: matched?.sku || String(body.sku || 'AVULSO').trim().toUpperCase() || 'AVULSO',
        name: matched?.name || String(body.customItemName || 'Venda manual').trim() || 'Venda manual',
        variation: matched?.variation || 'Balcão',
        quantity: 1,
        unitPriceCents: lineTotalCents,
        lineTotalCents,
      });
    }

    const rawSubtotal = items.reduce((sum, item) => sum + item.lineTotalCents, 0);
    const discountCents = Math.max(0, Math.round(Number(body.discountCents) || 0));
    const deliveryCents = Math.max(0, Math.round(Number(body.deliveryCents ?? body.shippingCents) || 0));
    const subtotalCents = Math.max(0, rawSubtotal - discountCents);
    const totalCents = subtotalCents + deliveryCents;
    return { items, subtotalCents, shippingCents: deliveryCents, totalCents };
  }

  async function ordersHandler(req, res, user, directory) {
    const allowedStatuses = new Set(['aguardando_dados', 'aguardando_pagamento', 'confirmado', 'em_preparo', 'enviado', 'entregue', 'cancelado', 'concluido']);
    if (req.method === 'GET') {
      const orders = await syncLocalOrders(user, directory);
      return send(res, 200, { orders });
    }
    if (req.method === 'POST') {
      const body = await readJson(req);
      return await queue(user.id + ':orders', async () => {
        const isManual = body?.manual === true;
        const nowMs = Date.now();
        for (const [k, entry] of recentOrderDedupe.entries()) {
          if (entry.expiresAt <= nowMs) recentOrderDedupe.delete(k);
        }

        const dedupePhone = String(body.customerPhone || body.customerJid || body.customerName || '').trim().toLowerCase();
        const dedupeSignature = createHash('sha256')
          .update(JSON.stringify({
            userId: user.id,
            manual: isManual,
            orderRef: body.orderRef || '',
            customer: dedupePhone,
            couponCode: String(body.couponCode || '').trim().toUpperCase(),
            deliveryType: String(body.deliveryAddress?.mode || body.deliveryType || ''),
            items: body.items || [],
            productId: body.productId || '',
            customItemName: body.customItemName || '',
            totalCents: body.totalCents ?? null,
          }))
          .digest('hex');
        const cachedDup = recentOrderDedupe.get(dedupeSignature);
        if (cachedDup && cachedDup.expiresAt > nowMs) {
          return send(res, 200, { order: cachedDup.order, deduplicated: true, unmatchedItems: [] });
        }

        const { current } = await loadProfileState(user, directory);
        const profile = normalizeProfile(current.data);
        const isSimulationOrder = Boolean(body?.isSimulation);
        let profileMutated = false;

        let verifiedItems = [];
        let unmatchedItems = [];
        let subtotalCents = 0;
        let shippingCents = 0;
        let discountCents = 0;
        let appliedCouponCode = '';
        let totalCents = 0;
        let initialStatus = 'aguardando_dados';

        if (isManual) {
          const customerName = String(body.customerName || '').trim();
          if (!customerName) {
            throw new ApiError(400, 'Informe o nome do cliente para registrar a venda.');
          }
          const manualCalc = buildManualOrderComputation(body, profile.catalog.products);
          if (manualCalc.totalCents <= 0) {
            throw new ApiError(400, 'O valor da venda precisa ser maior que zero.');
          }
          verifiedItems = manualCalc.items;
          subtotalCents = manualCalc.subtotalCents;
          shippingCents = manualCalc.shippingCents;
          totalCents = manualCalc.totalCents;
          if (body.status && allowedStatuses.has(body.status)) {
            initialStatus = body.status;
          } else {
            initialStatus = body.markAsPaid === false ? 'aguardando_pagamento' : 'confirmado';
          }
        } else {
          const calc = recalculateOrderTotals(body.items || [], profile.catalog.products, Number(body.shippingCents) || 0);
          if (calc.verifiedItems.length === 0) {
            const rawReqItems = Array.isArray(body.items) ? body.items : [];
            for (const rawItem of rawReqItems) {
              const reqSku = String(rawItem?.sku || '').trim().toUpperCase();
              const reqName = String(rawItem?.name || '').trim().toLowerCase();
              const catalogHit = profile.catalog.products.find(
                (p) =>
                  (reqSku && p.sku.toUpperCase() === reqSku) ||
                  (reqName && p.name.toLowerCase() === reqName),
              );
              if (catalogHit && (catalogHit.active === false || Number(catalogHit.stock || 0) <= 0)) {
                throw new ApiError(
                  422,
                  `Estoque insuficiente para ${catalogHit.name} (disponível: ${Math.max(0, Number(catalogHit.stock || 0))}).`,
                );
              }
            }
            throw new ApiError(400, 'Nenhum produto válido do catálogo encontrado no pedido.');
          }
          verifiedItems = calc.verifiedItems;
          unmatchedItems = calc.unmatchedItems;
          subtotalCents = calc.subtotalCents;

          // Atomic stock check & decrement inside serialized per-user order queue (skip simulations)
          if (!isSimulationOrder) {
            for (const item of verifiedItems) {
              const prod = profile.catalog.products.find(
                (p) =>
                  (p.sku && p.sku.toUpperCase() === String(item.sku || '').toUpperCase()) ||
                  p.name.toLowerCase() === String(item.name || '').toLowerCase(),
              );
              if (prod) {
                const available = Math.max(0, Number(prod.stock || 0));
                if (available < item.quantity) {
                  throw new ApiError(
                    422,
                    `Estoque insuficiente para ${prod.name} (disponível: ${available}).`,
                  );
                }
              }
            }
            const tsNow = new Date().toISOString();
            for (const item of verifiedItems) {
              const prod = profile.catalog.products.find(
                (p) =>
                  (p.sku && p.sku.toUpperCase() === String(item.sku || '').toUpperCase()) ||
                  p.name.toLowerCase() === String(item.name || '').toLowerCase(),
              );
              if (prod) {
                const nextStock = Math.max(0, Number(prod.stock || 0) - item.quantity);
                prod.stock = nextStock;
                if (nextStock === 0) {
                  prod.active = false;
                  prod.autoPausedOutOfStock = true;
                }
                prod.updatedAt = tsNow;
                profileMutated = true;
              }
            }
          }

          // Server-side coupon validation (never trust client discountPercent or couponDiscountCents)
          const rawCouponCode = String(body.couponCode || '').trim().toUpperCase();
          let couponDiscountCents = 0;
          if (rawCouponCode) {
            const matchedCoupon = (Array.isArray(profile.coupons) ? profile.coupons : []).find(
              (c) => c && c.code === rawCouponCode,
            );
            const isExpired =
              matchedCoupon?.expiresAt &&
              Number.isFinite(Date.parse(matchedCoupon.expiresAt)) &&
              Date.parse(matchedCoupon.expiresAt) < Date.now();
            if (!matchedCoupon || matchedCoupon.active === false || isExpired) {
              throw new ApiError(422, 'Cupom inválido, pausado ou expirado.');
            }
            const couponPct = Math.min(90, Math.max(1, Number(matchedCoupon.discountPercent) || 0));
            couponDiscountCents = Math.round((calc.subtotalCents * couponPct) / 100);
            appliedCouponCode = matchedCoupon.code;
            if (!isSimulationOrder) {
              matchedCoupon.usageCount = Math.max(0, Number(matchedCoupon.usageCount || 0)) + 1;
              profileMutated = true;
            }
          }

          const afterCouponCents = Math.max(0, calc.subtotalCents - couponDiscountCents);
          const pixDiscPct =
            String(body.paymentMethod || '').toLowerCase() === 'pix'
              ? Math.max(0, Math.min(90, Number(profile.payment?.pixDiscountPercent || 0)))
              : 0;
          const pixDiscountCents = pixDiscPct > 0 ? Math.round((afterCouponCents * pixDiscPct) / 100) : 0;
          discountCents = couponDiscountCents + pixDiscountCents;

          // Server-side shipping enforcement
          const deliveryMode = String(body.deliveryAddress?.mode || body.deliveryType || '').trim().toLowerCase();
          const configuredFee = Math.max(0, Number(profile.shipping?.fixedFeeCents ?? profile.delivery?.defaultFeeCents ?? 0));
          const freeThreshold = Math.max(0, Number(profile.shipping?.freeShippingThresholdCents || 0));
          if (deliveryMode === 'retirada') {
            shippingCents = 0;
          } else if (freeThreshold > 0 && afterCouponCents >= freeThreshold) {
            shippingCents = 0;
          } else if (configuredFee > 0) {
            shippingCents = configuredFee;
          } else {
            shippingCents = calc.shippingCents;
          }

          totalCents = Math.max(0, afterCouponCents - pixDiscountCents) + shippingCents;
        }

        const orderRevision = current.revision;
        if (profileMutated && !isSimulationOrder) {
          await saveProfileState(user, directory, current.revision, profile, {
            preserveRevision: true,
          });
        }

        const now = new Date().toISOString();
        const order = {
          id: randomUUID(),
          order_ref: String(body.orderRef || ((isManual ? 'PED-' : 'CG-') + randomUUID().slice(0, 4).toUpperCase())),
          customer_jid: String(body.customerJid || body.customerPhone || ''),
          customer_name: String(body.customerName || 'Cliente').trim() || 'Cliente',
          items: verifiedItems,
          subtotal_cents: subtotalCents,
          shipping_cents: shippingCents,
          discount_cents: discountCents,
          ...(appliedCouponCode ? { coupon_code: appliedCouponCode } : {}),
          total_cents: totalCents,
          payment_method: String(body.paymentMethod || 'pendente'),
          delivery_address: body.deliveryAddress && typeof body.deliveryAddress === 'object' ? body.deliveryAddress : {},
          status: initialStatus,
          isSimulation: isSimulationOrder,
          is_simulation: isSimulationOrder,
          source_revision: orderRevision,
          created_at: now,
          updated_at: now,
        };
        await mutateOrders(directory, { readJsonFile, atomicWriteJson }, (localOrders) => {
          const filtered = localOrders.filter((o) => o?.order_ref !== order.order_ref);
          return { orders: [order, ...filtered] };
        });
        await cloudUpsertOrder(user.bearer, order);
        if (!isManual && !isSimulationOrder) {
          const itemsLabel = (Array.isArray(verifiedItems) ? verifiedItems : [])
            .slice(0, 3)
            .map((it) => `${it.quantity || 1}x ${it.name}`)
            .join(', ');
          const brlTotal = `R$ ${(Number(totalCents || 0) / 100).toFixed(2).replace('.', ',')}`;
          try {
            await pushStoreNotificationEvent({
              directory,
              readJsonFile,
              atomicWriteJson,
              level: 'PURCHASE_MESSAGE_ARRIVED',
              intent: 'PURCHASE_ORDER',
              title: 'NOVO PEDIDO NA VITRINE!',
              message: `${order.customer_name} enviou pedido #${order.order_ref} (${itemsLabel || 'itens'}) — ${brlTotal}`,
              customerName: order.customer_name,
              customerPhone: order.customer_jid || '',
              customerJid: order.customer_jid || '',
              orderRef: order.order_ref,
              totalCents,
              sourceComponent: 'Vitrine Online (Sem depender do WPP)',
            });
          } catch {}
        }
        recentOrderDedupe.set(dedupeSignature, { expiresAt: nowMs + 10000, order });
        return send(res, 201, { order, unmatchedItems });
      });
    }
    if (req.method === 'PATCH') {
      const body = await readJson(req);
      const orderRef = String(body.orderRef || '').trim();
      if (!orderRef) throw new ApiError(400, 'orderRef obrigatório.');
      if (body.status !== undefined && !allowedStatuses.has(body.status)) {
        throw new ApiError(400, 'Status de pedido inválido.');
      }
      return await queue(user.id + ':orders', async () => {
        let target = null;
        let prevStatus = null;
        await mutateOrders(directory, { readJsonFile, atomicWriteJson }, (localOrders) => {
          target = localOrders.find((o) => o?.order_ref === orderRef || o?.id === orderRef) || null;
          if (!target) return { orders: localOrders, dirty: false };
          prevStatus = target.status;
          if (body.status && allowedStatuses.has(body.status)) target.status = body.status;
          if (typeof body.paymentMethod === 'string' && body.paymentMethod.trim()) target.payment_method = body.paymentMethod.trim();
          if (body.deliveryAddress && typeof body.deliveryAddress === 'object') target.delivery_address = body.deliveryAddress;
          target.updated_at = new Date().toISOString();
          return { orders: localOrders, dirty: true };
        });
        if (!target) throw new ApiError(404, 'Pedido não encontrado.');
        await cloudUpsertOrder(user.bearer, target);
        if (body.status && body.status !== prevStatus && target.customer_jid) {
          await notifyOrderStageToWhatsapp(
            { ...target, stageChangedAt: target.updated_at },
            body.status,
            { directory, readJsonFile, atomicWriteJson },
          ).catch(() => {});
        }
        return send(res, 200, { order: target });
      });
    }
    if (req.method === 'DELETE') {
      const body = await readJson(req);
      const rawRefs = Array.isArray(body?.orderRefs) ? body.orderRefs : [body?.orderRef];
      const refsToRemove = new Set(
        rawRefs.map(r => String(r || '').trim()).filter(Boolean),
      );
      if (refsToRemove.size === 0) throw new ApiError(400, 'orderRefs obrigatório.');
      return await queue(user.id + ':orders', async () => {
        const result = await mutateOrders(directory, { readJsonFile, atomicWriteJson }, (localOrders) => {
          const remaining = localOrders.filter(
            (o) => !refsToRemove.has(String(o?.order_ref || '')) && !refsToRemove.has(String(o?.id || '')),
          );
          return {
            orders: remaining,
            removedCount: Math.max(0, localOrders.length - remaining.length),
          };
        });
        return send(res, 200, {
          ok: true,
          removedCount: result.removedCount,
          orders: result.orders,
        });
      });
    }
    throw new ApiError(405, 'Método indisponível.');
  }

  async function ordersBatchImportHandler(req, res, user, directory) {
    if (req.method !== 'POST') throw new ApiError(405, 'Método indisponível.');
    const body = await readJson(req, 5 * 1024 * 1024);
    const rows = Array.isArray(body?.rows) ? body.rows.slice(0, 1000) : [];
    if (rows.length === 0) {
      throw new ApiError(400, 'Envie ao menos 1 pedido válido no lote.');
    }
    const allowedStatuses = new Set(['aguardando_dados', 'aguardando_pagamento', 'confirmado', 'em_preparo', 'enviado', 'entregue', 'cancelado', 'concluido']);
    return await queue(user.id + ':orders', async () => {
      const { current } = await loadProfileState(user, directory);
      const profile = normalizeProfile(current?.data || {});
      const nowIso = new Date().toISOString();
      const createdOrders = [];

      for (let i = 0; i < rows.length; i += 1) {
        const r = rows[i] || {};
        const customerName = String(r.customerName || r.customer_name || 'Cliente Planilha').trim().slice(0, 90);
        const rawTotal = Math.max(0, Math.round(Number(r.totalCents ?? r.total_cents ?? 0)));
        if (!customerName || rawTotal <= 0) continue;
        const rawStatus = String(r.status || 'confirmado').trim();
        const status = allowedStatuses.has(rawStatus) ? rawStatus : 'confirmado';
        const phone = String(r.customerPhone || r.customer_phone || '').replace(/\D+/g, '').slice(0, 16);
        const itemSummary = String(r.customItemName || r.itemsSummary || 'Pedido Planilha').trim().slice(0, 140);
        const orderRef = String(r.orderRef || `IMP-${Date.now().toString(36).toUpperCase().slice(-4)}-${String(i + 1).padStart(3, '0')}`).slice(0, 32);
        const ord = {
          id: randomUUID(),
          order_ref: orderRef,
          customer_name: customerName,
          customer_phone: phone,
          customer_jid: phone ? `${phone}@s.whatsapp.net` : undefined,
          items: [{ sku: `PLAN-${i + 1}`, name: itemSummary, quantity: 1, unitPriceCents: rawTotal, lineTotalCents: rawTotal }],
          items_summary: itemSummary,
          subtotal_cents: rawTotal,
          shipping_cents: 0,
          total_cents: rawTotal,
          payment_method: String(r.paymentMethod || (status === 'confirmado' || status === 'concluido' ? 'Pix' : 'A combinar')),
          status,
          source_channel: 'spreadsheet_batch_import',
          created_at: nowIso,
          updated_at: nowIso,
        };
        createdOrders.push(ord);
      }

      if (createdOrders.length === 0) {
        throw new ApiError(400, 'Nenhum pedido com cliente e valor maior que zero foi encontrado.');
      }

      await mutateOrders(directory, { readJsonFile, atomicWriteJson }, (existing) => ({
        orders: [...createdOrders, ...existing],
      }));
      if (!user?.isLocalShowcase && profile) {
        // Sync asynchronously in background without blocking batch response (>300 orders < 500ms)
        void Promise.allSettled(createdOrders.slice(0, 50).map((ord) => cloudUpsertOrder(user.bearer, ord)));
      }
      return send(res, 200, {
        ok: true,
        importedCount: createdOrders.length,
        orders: createdOrders,
      });
    });
  }

  async function ordersAiModifyHandler(req, res, user, directory) {
    if (req.method !== 'POST') throw new ApiError(405, 'Método indisponível.');
    const body = await readJson(req, 512 * 1024);
    const instruction = String(body?.instruction || '').trim().slice(0, 500);
    if (!instruction) throw new ApiError(400, 'Descreva a alteração desejada nos pedidos.');

    return await queue(user.id + ':orders', async () => {
      const lower = instruction.toLowerCase();

      if (/(excluir|apagar|remover|limpar).*(todos|tudo|geral)/.test(lower)) {
        const resMut = await mutateOrders(directory, { readJsonFile, atomicWriteJson }, (list) => ({
          orders: [],
          affectedCount: list.length,
        }));
        return send(res, 200, {
          ok: true,
          summary: `${resMut.affectedCount} pedido(s) removidos do painel.`,
          orders: [],
          affectedCount: resMut.affectedCount,
        });
      }
      if (/(excluir|apagar|remover|limpar).*(simula|teste)/.test(lower)) {
        const resMut = await mutateOrders(directory, { readJsonFile, atomicWriteJson }, (list) => {
          const kept = list.filter((o) => !o?.isSimulation && !String(o?.order_ref || '').startsWith('SIM-'));
          return { orders: kept, affectedCount: list.length - kept.length };
        });
        return send(res, 200, {
          ok: true,
          summary: `${resMut.affectedCount} pedido(s) de simulação removidos.`,
          orders: resMut.orders,
          affectedCount: resMut.affectedCount,
        });
      }

      const { current } = await loadProfileState(user, directory);
      const targetMatch = /(entregue|conclu[ií]do)/.test(lower)
        ? 'concluido'
        : /(pago|confirmado|preparo)/.test(lower)
          ? 'confirmado'
          : /(aguardando pag|pix)/.test(lower)
            ? 'aguardando_pagamento'
            : null;
      const resMut = await mutateOrders(directory, { readJsonFile, atomicWriteJson }, (ordersList) => {
        if (!targetMatch || ordersList.length === 0) {
          return { orders: ordersList, dirty: false, updated: 0 };
        }
        let updated = 0;
        const nowIso = new Date().toISOString();
        const nextList = ordersList.map((o) => {
          if (targetMatch === 'concluido' && o.status === 'confirmado') {
            updated += 1;
            return { ...o, status: 'concluido', updated_at: nowIso };
          }
          if (targetMatch === 'confirmado' && (o.status === 'aguardando_pagamento' || o.status === 'aguardando_dados')) {
            updated += 1;
            return { ...o, status: 'confirmado', updated_at: nowIso };
          }
          return o;
        });
        return { orders: nextList, dirty: updated > 0, updated };
      });
      if (resMut.updated > 0) {
        return send(res, 200, {
          ok: true,
          summary: `${resMut.updated} pedido(s) movido(s) para ${targetMatch}.`,
          orders: resMut.orders,
          affectedCount: resMut.updated,
        });
      }

      const sampleNames = resMut.orders.slice(0, 6).map((o) => `${o.order_ref}:${o.customer_name}:${o.status}`).join(', ');
      throw new ApiError(
        422,
        `Comando não aplicado automaticamente. Exemplos válidos: "limpar simulações", "excluir todos os pedidos" ou "marcar aguardando pagamento como confirmados". (Atuais: ${resMut.orders.length} · ${sampleNames || 'nenhum'})`,
      );
      void current;
    });
  }

  async function dashboardHandler(req, res, user, directory) {
    if (req.method !== 'GET') throw new ApiError(405, 'Método indisponível.');
    const parsedUrl = new URL(req.url || '/api/dashboard', 'http://localhost');
    const rawPeriod = parsedUrl.searchParams.get('period') || '';
    const rawDays = parsedUrl.searchParams.get('days');
    const days = rawDays === 'all' || rawDays === 'todos' || rawPeriod === 'all'
      ? 'all'
      : rawPeriod === '30d'
        ? 30
        : rawPeriod === '7d'
          ? 7
          : Number.isFinite(Number(rawDays)) && Number(rawDays) > 0
            ? Number(rawDays)
            : 7;

    const { current } = await loadProfileState(user, directory);
    const orders = await syncLocalOrders(user, directory);
    const localMetrics = await readJsonFile(path.join(directory, 'store_metrics.json'), { visits_total: 0, visits_by_day: {} });
    const remoteMetrics = await cloudMetrics(user.id, user.bearer);
    const metrics = (remoteMetrics && Number(remoteMetrics.visits_total) >= Number(localMetrics.visits_total)) ? remoteMetrics : localMetrics;
    const conversas = await readJsonFile(path.join(directory, 'conversas.json'), []);
    const config = await readJsonFile(path.join(directory, 'configuracoes.json'), {});
    const eventsState = await readJsonFile(path.join(directory, 'whatsapp_events.json'), {});
    const funnel = computeD1FunnelMetrics({ storeMetrics: metrics, eventsState, orders });
    const manualOrdersCount = (Array.isArray(orders) ? orders : []).filter(
      (o) =>
        o &&
        o.status !== 'cancelado' &&
        !o.isSimulation &&
        !o.is_simulation &&
        (o.manual === true ||
          String(o.order_ref || '').startsWith('PED-') ||
          (Array.isArray(o.items) && o.items.some((i) => i?.variation === 'Balcão'))),
    ).length;
    const dashboard = {
      ...buildDashboardProjection(current.data, current.revision, orders, metrics, {
        conversas,
        conectado: Boolean(config?.conectado),
      }, { period: rawPeriod, days }),
      d1StrictConversion: {
        visits: funnel.visits,
        productClicks: funnel.productClicks,
        whatsappPurchaseMessages: funnel.whatsappPurchaseMessages,
        d1ConfirmedOrders: funnel.d1ConfirmedOrders,
        d1RevenueCents: funnel.d1RevenueCents,
        conversionRatePct: funnel.conversionRatePct,
        manualOrdersCount,
      },
    };
    send(res, 200, { dashboard });
  }

  async function backupExportHandler(req, res, user, directory) {
    if (req.method !== 'GET') throw new ApiError(405, 'Método indisponível.');
    const { current } = await loadProfileState(user, directory);
    const [customTemplates, stdTemplates, whatsappFlows] = await Promise.all([
      readJsonFile(path.join(directory, 'ai_custom_templates.json'), []),
      readJsonFile(path.join(directory, 'templates.json'), []),
      readJsonFile(path.join(directory, 'whatsapp_flows.json'), []),
    ]);
    const rawPayload = stripSecretKeys({
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      profile: current.data,
      quickReplies: Array.isArray(stdTemplates) && stdTemplates.length > 0 ? stdTemplates : Array.isArray(customTemplates) ? customTemplates : [],
      whatsappFlows: Array.isArray(whatsappFlows) ? whatsappFlows : [],
      formulaIr: current.data?.storeLayout?.formulasIr || null,
    });
    const payloadJson = JSON.stringify(rawPayload, null, 2);
    const sha256 = createHash('sha256').update(payloadJson, 'utf8').digest('hex');
    const manifest = {
      schemaVersion: 1,
      exportedAt: rawPayload.exportedAt,
      sha256,
      app: 'companygen-post-studio',
    };

    const zip = new JSZip();
    zip.file('manifest.json', JSON.stringify(manifest, null, 2));
    zip.file('payload.json', payloadJson);
    const zipBuffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
    const parsedUrl = new URL(req.url || '/api/workspace/backup-export', 'http://localhost');
    if (parsedUrl.searchParams.get('format') === 'json') {
      return send(res, 200, {
        ok: true,
        sha256,
        filename: `companygen-backup-${new Date().toISOString().slice(0, 10)}.zip`,
        zipBase64: zipBuffer.toString('base64'),
        sizeBytes: zipBuffer.length,
      });
    }
    res.writeHead(200, {
      'Content-Type': 'application/zip',
      'Content-Disposition': `attachment; filename="companygen-backup-${new Date().toISOString().slice(0, 10)}.zip"`,
      'X-Backup-Sha256': sha256,
      'Cache-Control': 'private, no-store',
    });
    res.end(zipBuffer);
  }

  async function backupRestoreHandler(req, res, user, directory) {
    if (req.method !== 'POST') throw new ApiError(405, 'Método indisponível.');
    const body = await readJson(req, 12 * 1024 * 1024);
    const rawBase64 = String(body?.zipBase64 || '').replace(/^data:[^;]+;base64,/, '').trim();
    if (!rawBase64) {
      throw new ApiError(400, 'Arquivo .zip de backup não enviado.');
    }
    const zipBuffer = Buffer.from(rawBase64, 'base64');
    // M5: Validacao de magic bytes ZIP ("PK\x03\x04" ou "PK\x05\x06")
    if (zipBuffer.length < 22 || zipBuffer[0] !== 0x50 || zipBuffer[1] !== 0x4b) {
      throw new ApiError(400, 'Arquivo inválido: formato .zip corrompido ou não reconhecido.');
    }

    let zip;
    try {
      zip = await JSZip.loadAsync(zipBuffer);
    } catch {
      throw new ApiError(400, 'Não foi possível ler o pacote .zip de backup.');
    }

    const manifestFile = zip.file('manifest.json');
    const payloadFile = zip.file('payload.json');
    if (!manifestFile || !payloadFile) {
      throw new ApiError(400, 'Backup incompleto: manifest.json ou payload.json ausente.');
    }

    const manifestText = await manifestFile.async('string');
    const payloadText = await payloadFile.async('string');
    let manifest;
    let payload;
    try {
      manifest = JSON.parse(manifestText);
      payload = JSON.parse(payloadText);
    } catch {
      throw new ApiError(400, 'Conteúdo JSON do backup está corrompido.');
    }

    const expectedSha = String(manifest?.sha256 || '').trim().toLowerCase();
    const computedSha = createHash('sha256').update(payloadText, 'utf8').digest('hex').toLowerCase();
    if (!expectedSha || expectedSha !== computedSha) {
      throw new ApiError(400, 'Checksum SHA-256 inválido ou arquivo adulterado.');
    }

    if (
      !payload ||
      typeof payload !== 'object' ||
      !payload.profile ||
      typeof payload.profile !== 'object' ||
      !payload.profile.business ||
      typeof payload.profile.business !== 'object' ||
      !Array.isArray(payload.profile.catalog?.products)
    ) {
      throw new ApiError(400, 'Estrutura de loja inválida dentro do snapshot.');
    }

    const sanitizedProfile = normalizeProfile(stripSecretKeys(payload.profile));
    if (payload.formulaIr && typeof payload.formulaIr === 'object') {
      sanitizedProfile.storeLayout = {
        ...sanitizedProfile.storeLayout,
        formulasIr: stripSecretKeys(payload.formulaIr),
      };
    }

    const { current } = await loadProfileState(user, directory);
    const saved = await saveProfileState(user, directory, current.revision, sanitizedProfile);
    if (Array.isArray(payload.quickReplies)) {
      const cleanReplies = stripSecretKeys(payload.quickReplies).slice(0, 80);
      await Promise.all([
        atomicWriteJson(path.join(directory, 'ai_custom_templates.json'), cleanReplies),
        atomicWriteJson(path.join(directory, 'templates.json'), cleanReplies),
      ]);
    }
    if (Array.isArray(payload.whatsappFlows)) {
      await atomicWriteJson(
        path.join(directory, 'whatsapp_flows.json'),
        stripSecretKeys(payload.whatsappFlows).slice(0, 60),
      );
    }

    send(res, 200, {
      ok: true,
      restoredAt: new Date().toISOString(),
      sha256: computedSha,
      revision: saved?.current?.revision ?? current.revision + 1,
      profile: saved?.current?.data ?? sanitizedProfile,
    });
  }

  async function whatsapp(req, res, user, directory, pathname) {
    const target = pathname.slice('/api/whatsapp'.length);
    const media = target.startsWith('/media/') && privateFile(target.slice('/media/'.length));
    const allowedMethod = media ? 'GET' : routes.get(target);
    if (!allowedMethod) throw new ApiError(404, 'Rota indisponível.');
    if (req.method !== allowedMethod) throw new ApiError(405, 'Método indisponível.');
    const body = req.method === 'POST' ? await readJson(req, 15 * 1024 * 1024) : undefined;
    if (
      target === '/api/chat/send' &&
      body?.imagemUrl &&
      (String(body.imagemUrl).includes('..') || !/^\/media\/[\w.-]+$/.test(String(body.imagemUrl)))
    ) {
      throw new ApiError(400, 'Anexe a imagem antes de enviar.');
    }
    let worker;
    try {
      worker = await startWorker(user, directory);
    } catch (err) {
      if (req.method === 'GET' && target === '/api/dados') {
        return send(res, 200, { ok: true, connected: false, status: 'disconnected', pedidos: [], clientes: [], mensagens: [] });
      }
      throw err;
    }
    const { port, secret } = worker;
    const upstream = await request('http://127.0.0.1:' + port + target, {
      method: req.method, redirect: 'error', signal: AbortSignal.timeout(45000),
      headers: { 'X-CompanyGen-Worker': secret, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const type = upstream.headers.get('content-type') || 'application/octet-stream';
    if (target === '/api/dados' && upstream.ok) {
      const data = await upstream.json();
      const cloudState = whatsappCloud.get(user.id);
      void syncWhatsapp(user, directory, worker);
      return send(res, 200, {
        ...data,
        persistencia: {
          provider: cloudState?.available ? 'supabase' : 'servidor',
          syncedAt: cloudState?.syncedAt || null,
          error: cloudState?.error || null,
        },
      });
    }
    res.writeHead(upstream.status, {
      'Content-Type': type, 'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff', ...(media ? { 'Content-Security-Policy': "default-src 'none'" } : {}),
    });
    if (upstream.body) await pipeline(upstream.body, res);
    else res.end();
    if (req.method === 'POST' && upstream.ok) void syncWhatsapp(user, directory, worker, true);
  }

  async function huntFallbackWikimedia(query, maxCount) {
    try {
      const apiUrl = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrsearch=${encodeURIComponent(query)}&gsrlimit=${Math.min(10, maxCount)}&prop=imageinfo&iiprop=url|size|mime&iiurlwidth=800&format=json`;
      const r = await request(apiUrl, { signal: AbortSignal.timeout(8000), headers: { 'User-Agent': 'CompanyGenPostStudio/1.0' } });
      if (!r.ok) return [];
      const data = await r.json().catch(() => null);
      const pages = Object.values(data?.query?.pages || {});
      return pages
        .map((pg) => {
          const info = Array.isArray(pg?.imageinfo) ? pg.imageinfo[0] : null;
          const url = info?.thumburl || info?.url || '';
          if (!url || !/^https?:\/\//i.test(url)) return null;
          return {
            rawUrl: url,
            thumbnailUrl: info?.thumburl || url,
            titleSnippet: String(pg?.title || query).replace(/^File:/i, ''),
            sourceDomain: 'commons.wikimedia.org',
            declaredWidth: Number(info?.width || 800),
            declaredHeight: Number(info?.height || 600),
            mediaType: 'image',
          };
        })
        .filter(Boolean)
        .slice(0, maxCount);
    } catch {
      return [];
    }
  }

  async function hunt(req, res) {
    if (req.method !== 'POST') throw new ApiError(405, 'Método indisponível.');
    const { query, count, mediaType = 'image' } = await readJson(req, 8192);
    if (typeof query !== 'string' || !query.trim() || query.length > 300 ||
        !['image', 'video', 'all'].includes(mediaType)) throw new ApiError(400, 'Busca inválida.');
    if (activeSearches >= 4) throw new ApiError(429, 'Busca ocupada. Tente novamente em instantes.');
    activeSearches++;
    const maxCount = Math.min(20, Math.max(1, Number.parseInt(count, 10) || 5));
    try {
      const { stdout } = await execFileAsync(process.env.CG_HUNT_PYTHON || 'python', [
        path.join(app, 'scripts', 'hunt-product-assets.py'), '--query=' + query.trim(),
        '--count', String(maxCount), '--media-type', mediaType,
      ], { timeout: 25000, maxBuffer: 1024 * 1024, windowsHide: true, env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
      const items = JSON.parse(stdout);
      if (Array.isArray(items) && items.length > 0) {
        return send(res, 200, { success: true, items });
      }
      const fallbackItems = await huntFallbackWikimedia(query.trim(), maxCount);
      return send(res, 200, { success: true, items: fallbackItems, fallback: 'wikimedia' });
    } catch {
      const fallbackItems = await huntFallbackWikimedia(query.trim(), maxCount);
      return send(res, 200, { success: true, items: fallbackItems, fallback: 'wikimedia' });
    } finally {
      activeSearches--;
    }
  }

  async function analyzeInstagram(req, res, user, directory) {
    if (req.method !== 'POST') throw new ApiError(405, 'Método indisponível.');
    const { handle } = await readJson(req, 4096);
    const cleaned = String(handle || '').trim();
    if (!cleaned || cleaned.length > 120 || cleaned.startsWith('-')) {
      throw new ApiError(400, 'Informe um @usuario válido do Instagram.');
    }
    const logoDir = path.join(directory, 'brand-logos');
    await mkdir(logoDir, { recursive: true });
    try {
      const { stdout } = await execFileAsync(process.env.CG_HUNT_PYTHON || 'python', [
        path.join(app, 'scripts', 'analyze-instagram.py'),
        '--handle', cleaned,
        '--output-dir', logoDir,
      ], { timeout: 30000, maxBuffer: 512 * 1024, windowsHide: true, env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
      const parsed = JSON.parse(stdout || '{}');
      const photoFile = String(parsed.photoFile || '');
      const safeFile = /^[A-Za-z0-9._-]+_logo\.(jpg|png|webp|gif)$/i.test(photoFile) ? photoFile : '';
      const logoUrl = safeFile ? `/api/brand-logo/${encodeURIComponent(user.id)}/${encodeURIComponent(safeFile)}?v=${Date.now()}` : '';
      return send(res, 200, {
        ok: Boolean(parsed.ok),
        handle: parsed.handle || cleaned,
        fullName: String(parsed.fullName || ''),
        bio: String(parsed.bio || ''),
        category: String(parsed.category || ''),
        logoUrl,
        logoDataUrl: String(parsed.logoDataUrl || ''),
        dominantColors: Array.isArray(parsed.dominantColors) ? parsed.dominantColors.map(String).slice(0, 2) : [],
        source: String(parsed.source || ''),
        phone: String(parsed.phone || ''),
        address: String(parsed.address || ''),
        hours: String(parsed.hours || ''),
        differentials: Array.isArray(parsed.differentials) ? parsed.differentials.map(String).slice(0, 3) : [],
        links: Array.isArray(parsed.links) ? parsed.links.map(String).slice(0, 5) : [],
        error: parsed.error ? String(parsed.error) : '',
      });
    } catch {
      throw new ApiError(502, 'Não foi possível analisar este perfil do Instagram no momento.');
    }
  }

  async function serveBrandLogo(req, res, pathname) {
    if (req.method !== 'GET') throw new ApiError(405, 'Método indisponível.');
    const match = /^\/api\/brand-logo\/([A-Za-z0-9_-]{4,80})\/([A-Za-z0-9._-]+_logo\.(jpg|png|webp|gif))$/i.exec(pathname);
    if (!match) throw new ApiError(404, 'Logo não encontrada.');
    const [, uid, filename, ext] = match;
    const baseDir = path.resolve(root, uid, 'brand-logos');
    const filePath = path.resolve(baseDir, filename);
    if (!filePath.startsWith(baseDir + path.sep)) throw new ApiError(403, 'Acesso negado.');
    try {
      const bytes = await readFile(filePath);
      const mimeMap = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif' };
      res.writeHead(200, {
        'Content-Type': mimeMap[ext.toLowerCase()] || 'application/octet-stream',
        'Cache-Control': 'public, max-age=3600',
        'X-Content-Type-Options': 'nosniff',
      });
      res.end(bytes);
    } catch {
      throw new ApiError(404, 'Logo não encontrada.');
    }
  }

  async function serveStoreMoldeAsset(req, res, pathname) {
    if (!['GET', 'HEAD'].includes(req.method)) throw new ApiError(405, 'Método indisponível.');
    const match = /^\/api\/store-molde\/([A-Za-z0-9_-]{4,80})(?:\/(.*))?$/i.exec(pathname);
    if (!match) throw new ApiError(404, 'Arquivo da Pasta Molde não encontrado.');
    const [, uid, rawRel = 'index.html'] = match;
    if (['state', 'generate-full', 'create-page', 'edit-block', 'generate-image', 'upload-asset', 'media', 'save-ir'].includes(uid.toLowerCase())) {
      return false;
    }
    let decodedRel;
    try {
      decodedRel = decodeURIComponent(rawRel || 'index.html').replace(/^\/+/, '') || 'index.html';
    } catch {
      throw new ApiError(400, 'Caminho inválido.');
    }
    const baseDir = path.resolve(getStorefrontMoldeDir(path.join(root, uid)));
    const filePath = path.resolve(baseDir, decodedRel);
    if (!filePath.startsWith(baseDir + path.sep) && filePath !== baseDir) {
      throw new ApiError(403, 'Acesso negado.');
    }

    const normalizedRel = path.relative(baseDir, filePath).replace(/\\/g, '/').toLowerCase();
    const isRasterProductAsset =
      normalizedRel.startsWith('assets/generated/') &&
      /\.(png|jpe?g|webp|gif)$/i.test(normalizedRel);

    let authorizedOwner = false;
    if (req.headers.authorization) {
      try {
        const caller = await identify(req);
        authorizedOwner = caller?.id === uid;
      } catch {}
    }
    let isPublished = false;
    if (!authorizedOwner && !isRasterProductAsset) {
      const profSnap = await readJsonFile(path.join(root, uid, 'profile.json'), null);
      isPublished = profSnap?.data?.publishedStore?.published === true;
      if (!isPublished && isCloudStorageEnabled()) {
        isPublished = await fetchCloudPublishedFlag({ userId: uid, fetchImpl: request });
      }
    }
    if (!authorizedOwner && !isPublished && !isRasterProductAsset) {
      throw new ApiError(403, 'Acesso negado.');
    }

    if (normalizedRel === 'data/image-jobs.json' || normalizedRel.endsWith('/image-jobs.json')) {
      if (!authorizedOwner) {
        throw new ApiError(403, 'Acesso negado.');
      }
    }
    try {
      let bytes;
      let targetFile = filePath;
      try {
        const realBase = await realpath(baseDir);
        const st = await stat(targetFile);
        if (st.isDirectory()) targetFile = path.join(targetFile, 'index.html');
        const realTarget = await realpath(targetFile);
        if (!realTarget.startsWith(realBase + path.sep) && realTarget !== realBase) {
          throw new ApiError(403, 'Acesso negado.');
        }
        bytes = await readFile(realTarget);
      } catch (diskErr) {
        if (diskErr instanceof ApiError) throw diskErr;
        if (!isCloudStorageEnabled()) throw diskErr;
        const storageBytes = await downloadStorefrontFileFromStorage({
          userId: uid,
          relativePath: decodedRel,
          fetchImpl: request,
        });
        if (!storageBytes) throw diskErr;
        bytes = storageBytes;
        targetFile = filePath;
        await mkdir(path.dirname(targetFile), { recursive: true }).catch(() => {});
        await writeFile(targetFile, bytes).catch(() => {});
      }
      const ext = path.extname(targetFile).toLowerCase();
      const mimeMap = {
        '.html': 'text/html; charset=utf-8',
        '.css': 'text/css; charset=utf-8',
        '.js': 'text/javascript; charset=utf-8',
        '.json': 'application/json; charset=utf-8',
        '.png': 'image/png',
        '.jpg': 'image/jpeg',
        '.jpeg': 'image/jpeg',
        '.webp': 'image/webp',
        '.gif': 'image/gif',
        '.svg': 'image/svg+xml',
        '.woff2': 'font/woff2',
      };
      const isHtmlOrSvg = ext === '.html' || ext === '.svg';
      res.writeHead(200, {
        'Content-Type': mimeMap[ext] || 'application/octet-stream',
        'Cache-Control': ext === '.html' || ext === '.json' ? 'no-cache' : 'public, max-age=3600',
        'X-Content-Type-Options': 'nosniff',
        ...(isHtmlOrSvg
          ? {
              'Content-Security-Policy':
                "default-src 'self' data: blob:; img-src * data: blob:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; script-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'self';",
            }
          : {}),
      });
      if (req.method === 'HEAD') res.end();
      else res.end(bytes);
      return true;
    } catch {
      throw new ApiError(404, 'Arquivo da Pasta Molde não encontrado.');
    }
  }

  async function handler(req, res, next) {
    const pathname = req.url?.split('?')[0] || '';
    if (pathname.startsWith('/q/')) {
      try {
        const handledQr = await handlePublicQrRedirect(req, res, {
          root,
          readJsonFile,
          atomicWriteJson,
          fetchImpl: request,
        });
        if (handledQr) return;
      } catch {
        if (!res.headersSent) send(res, 500, { ok: false, error: 'Falha ao redirecionar QR Code.' });
        return;
      }
    }
    if (pathname.startsWith('/api/brand-logo/')) {
      try {
        return await serveBrandLogo(req, res, pathname);
      } catch (error) {
        if (!res.headersSent) send(res, error.status || 404, { ok: false, error: error.message || 'Logo não encontrada.' });
        return;
      }
    }

    if (
      pathname.startsWith('/api/store-molde/') &&
      !pathname.startsWith('/api/store-molde/job/') &&
      ![
        '/api/store-molde/state',
        '/api/store-molde/analyze-brief',
        '/api/store-molde/onboarding-assist',
        '/api/store-molde/recommended-pages',
        '/api/store-molde/generate-full',
        '/api/store-molde/create-page',
        '/api/store-molde/edit-block',
        '/api/store-molde/patch-section',
        '/api/store-molde/generate-image',
        '/api/store-molde/generate-product-images',
        '/api/store-molde/upload-asset',
        '/api/store-molde/media/upload',
        '/api/store-molde/save-ir',
      ].includes(pathname)
    ) {
      try {
        const handled = await serveStoreMoldeAsset(req, res, pathname);
        if (handled) return;
      } catch (error) {
        if (!res.headersSent) send(res, error.status || 404, { ok: false, error: error.message || 'Arquivo não encontrado.' });
        return;
      }
    }

    if (pathname.startsWith('/api/public/store/') && pathname.endsWith('/events')) {
      if (req.method !== 'GET') return send(res, 405, { ok: false, error: 'Método indisponível.' });
      const lookupKey = decodeURIComponent(pathname.slice('/api/public/store/'.length, -'/events'.length)).trim();
      const ownerId = await resolveStoreOwnerId({ lookupKey, root, readJsonFile, fetchImpl: request });
      const published = ownerId ? await readJsonFile(path.join(root, ownerId, 'storefront-cg1-published.json'), null) : null;
      if (!ownerId || !published?.htmlPublic) return send(res, 404, { ok: false, error: 'Vitrine ainda não publicada.' });
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-store',
        Connection: 'keep-alive',
      });
      res.write(`data: ${JSON.stringify({ revision: Number(published.publicationRevision) || 0 })}\n\n`);
      const unsubscribe = subscribePublishedStorefront(ownerId, (revision) => {
        if (!res.destroyed) res.write(`data: ${JSON.stringify({ revision })}\n\n`);
      });
      const heartbeat = setInterval(() => {
        if (!res.destroyed) res.write(': ping\n\n');
      }, 25000);
      heartbeat.unref?.();
      req.on('close', () => { clearInterval(heartbeat); unsubscribe(); });
      return;
    }

    const publicPageMatch = pathname.match(/^\/api\/public\/store\/([^/]+)\/page\/([a-z0-9_-]+\.html)$/i);
    if (publicPageMatch) {
      if (req.method !== 'GET') return send(res, 405, { ok: false, error: 'Método indisponível.' });
      const lookupKey = decodeURIComponent(publicPageMatch[1]);
      const filename = publicPageMatch[2].toLowerCase();
      const snap = await loadStorefrontSnapshot({ lookupKey, allowDraft: false, root, readJsonFile, fetchImpl: request });
      if (!snap.ok) return send(res, snap.status || 404, { ok: false, error: snap.error });
      const html = filename === 'vitrine.html' ? snap.cg1PublicHtml : snap.extraPages?.[filename];
      if (!html) return send(res, 404, { ok: false, error: 'Tela não encontrada.' });
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      });
      res.end(sanitizePublicStorefrontHtml(html));
      return;
    }

    if (pathname.startsWith('/api/public/store/')) {
      if (req.method !== 'GET') {
        send(res, 405, { ok: false, error: 'Método indisponível.' });
        return;
      }
      try {
        const lookupKey = decodeURIComponent(pathname.slice('/api/public/store/'.length)).trim();
        const snap = await loadStorefrontSnapshot({
          lookupKey,
          allowDraft: false,
          root,
          readJsonFile,
          fetchImpl: request,
        });
        if (!snap.ok) {
          send(res, snap.status || 404, { ok: false, error: snap.error });
          return;
        }
        res.setHeader('Cache-Control', 'no-store');
        send(res, 200, snap);
      } catch (error) {
        send(res, error.status || 500, { ok: false, error: error.message || 'Erro ao carregar vitrine pública.' });
      }
      return;
    }

    if (
      pathname === '/api/access/validate' ||
      pathname === '/api/access/showcase-status' ||
      pathname === '/api/access/local-showcase-login' ||
      pathname === '/api/access/guest-start' ||
      pathname === '/api/kiwify/lookup-code' ||
      pathname === '/api/credits/costs' ||
      (pathname === '/api/checkout/plans' && !req.headers.authorization)
    ) {
      try {
        const publicCtx = {
          user: { id: 'public-visitor' },
          bearer: '',
          fetchImpl: request,
          directory: path.join(root, 'public-visitor'),
          readJson,
          send,
          ApiError,
          loadProfileState,
          readJsonFile,
          atomicWriteJson,
        };
        if ((await handleAccessAndCheckoutRoutes(req, res, publicCtx)) || res.headersSent) return;
      } catch (error) {
        if (!res.headersSent) send(res, error.status || 500, { ok: false, error: error.message || 'Erro de validação.' });
        return;
      }
    }

    if (pathname === '/api/desktop/webview-scripts') {
      if (req.method !== 'GET') {
        send(res, 405, { ok: false, error: 'Método indisponível.' });
        return;
      }
      const bundle = getWebviewScriptsBundle();
      const signedBundle = signWebviewScriptsPayload(bundle);
      res.setHeader('Cache-Control', 'public, max-age=300');
      send(res, 200, { ok: true, ...signedBundle });
      return;
    }

    if (
      pathname === '/api/desktop/release-policy' ||
      pathname === '/api/desktop/download' ||
      pathname === '/api/desktop/install.cmd' ||
      pathname === '/api/desktop/install.ps1'
    ) {
      try {
        const publicFleetCtx = {
          user: { id: 'public-visitor' },
          root,
          readJson,
          send,
          ApiError,
          readJsonFile,
          atomicWriteJson,
        };
        if (await handlePublicOrUserFleetRoutes(req, res, publicFleetCtx)) return;
      } catch (error) {
        if (!res.headersSent) send(res, error.status || 500, { ok: false, error: error.message || 'Erro ao consultar política desktop.' });
        return;
      }
    }

    if (pathname === '/api/telemetry/crash') {
      if (req.method !== 'POST') {
        send(res, 405, { ok: false, error: 'Método indisponível.' });
        return;
      }
      const clientIp = resolveClientIp(req);
      const count = Number(telemetryRateByIp.get(clientIp) || 0);
      if (count >= 25) {
        return send(res, 429, { ok: false, error: 'Limite temporário de envio de telemetria atingido.' });
      }
      telemetryRateByIp.set(clientIp, count + 1);
      try {
        const body = await readJson(req, 32 * 1024);
        const authedUser = await identify(req).catch(() => null);
        const uid = authedUser?.id || 'public-visitor';
        const isAdm = authedUser
          ? await isAdminRequest({ root, user: authedUser, readJsonFile }).catch(() => false)
          : false;
        let inferredStore = String(body?.appContext?.storeName || '').trim();
        if (!inferredStore && uid !== 'public-visitor') {
          const prof = await readJsonFile(path.join(root, uid, 'profile.json'), null);
          inferredStore = String(prof?.data?.business?.name || '').trim();
        }
        const sessionId = String(req.headers['x-cg-session-id'] || body?.sessionId || body?.appContext?.sessionId || '').trim();
        const correlationId = String(req.headers['x-cg-correlation-id'] || body?.correlationId || '').trim();
        const saved = await recordCrashTelemetry({
          root,
          source: body?.source || 'client_react',
          severity: body?.severity || 'error',
          category: body?.category || 'CLIENT_CRASH',
          title: body?.title || '',
          message: body?.message || '',
          stack: body?.stack || '',
          componentStack: body?.componentStack || '',
          endpoint: body?.endpoint || '',
          method: body?.method || '',
          statusCode: body?.statusCode || 0,
          userId: uid,
          userRole: isAdm ? 'admin' : 'normal_user',
          storeName: inferredStore,
          appContext: body?.appContext || {},
          breadcrumbs: body?.breadcrumbs || [],
          extra: {
            ...(body?.extra && typeof body.extra === 'object' ? body.extra : {}),
            ...(sessionId ? { sessionId } : {}),
            ...(correlationId ? { correlationId } : {}),
          },
          readJsonFile,
          atomicWriteJson,
        });
        if (sessionId) {
          await appendSessionTimelineEvent({
            root,
            userId: uid,
            sessionId,
            correlationId,
            actor: isAdm ? 'admin' : 'merchant',
            phase: String(body?.appContext?.activeTab || 'RUNTIME').toUpperCase(),
            event: `crash:${String(body?.category || 'CLIENT_CRASH')}`,
            status: Number(body?.statusCode || 500) || 500,
            details: {
              endpoint: body?.endpoint || '',
              message: body?.message || body?.title || '',
              crashFingerprint: saved?.fingerprint || null,
            },
          });
        }
        return send(res, 201, {
          ok: true,
          id: saved?.id || null,
          fingerprint: saved?.fingerprint || null,
          sessionId: sessionId || null,
          suspectedFiles: saved?.suspectedFiles || [],
        });
      } catch (error) {
        return send(res, error?.status || 400, { ok: false, error: error?.message || 'Payload de telemetria inválido.' });
      }
    }

    if (pathname === '/api/telemetry/session-event') {
      if (req.method !== 'POST') {
        send(res, 405, { ok: false, error: 'Método indisponível.' });
        return;
      }
      try {
        const authedUser = await identify(req);
        const body = await readJson(req, 16 * 1024);
        const sessionId = String(req.headers['x-cg-session-id'] || body?.sessionId || '').trim();
        const correlationId = String(req.headers['x-cg-correlation-id'] || body?.correlationId || '').trim();
        if (!sessionId) return send(res, 400, { ok: false, error: 'sessionId obrigatório.' });
        const recorded = await appendSessionTimelineEvent({
          root,
          userId: authedUser?.id || 'public-visitor',
          sessionId,
          correlationId,
          actor: 'merchant',
          phase: String(body?.phase || 'RUNTIME'),
          event: String(body?.event || 'user_action'),
          status: Number(body?.status || 200),
          revisions: body?.revisions || {},
          details: body?.details || {},
        });
        return send(res, 201, { ok: true, entry: recorded });
      } catch (error) {
        return send(res, error?.status || 400, { ok: false, error: error?.message || 'Evento de sessão inválido.' });
      }
    }

    if (pathname === '/api/health' || pathname === '/health') {
      return send(res, 200, {
        ok: true,
        status: 'healthy',
        uptimeSec: Math.round(process.uptime()),
        persistence: process.env.CG_PERSISTENCE === 'local' ? 'local' : 'cloud',
      });
    }

    if (
      pathname === '/prompt-studio' ||
      pathname === '/prompt-studio/' ||
      pathname === '/acompanhamento' ||
      pathname === '/acompanhamento/' ||
      pathname.startsWith('/acompanhamento/') ||
      pathname.startsWith('/api/acompanhamento/') ||
      pathname === '/api/pipeline/studio' ||
      pathname === '/api/pipeline/test-glm' ||
      pathname.startsWith('/api/pipeline/prompts/')
    ) {
      const host = String(req.headers?.host || '');
      if (host.startsWith('127.0.0.1') || host.startsWith('localhost')) {
        if (await handlePromptStudioRoutes(req, res, { pathname, readJson, send })) return;
      }
    }

    if (pathname === '/api/ready' || pathname === '/ready') {
      const checks = {
        storageDir: false,
        glmConfigured: Boolean(String(process.env.DEEPSEEK_API_KEY || '').trim()),
        supabaseConfigured: Boolean(String(process.env.SUPABASE_URL || '').trim()),
      };
      try {
        await stat(root);
        checks.storageDir = true;
      } catch {}
      const isLocal = process.env.CG_PERSISTENCE === 'local';
      const ready = checks.storageDir && (isLocal || checks.supabaseConfigured);
      return send(res, ready ? 200 : 503, {
        ok: ready,
        status: ready ? 'ready' : 'not_ready',
        checks,
      });
    }

    const owned = [
      '/api/workspace',
      '/api/workspace/backup-export',
      '/api/workspace/backup-restore',
      '/api/profile',
      '/api/store/public',
      '/api/store/visit',
      '/api/orders',
      '/api/orders/import-batch',
      '/api/orders/ai-modify',
      '/api/dashboard',
      '/api/hunt',
      '/api/instagram/analyze',
      '/api/images/status',
      '/api/access/redeem',
      '/api/access/claim-email',
      '/api/checkout/plans',
      '/api/credits/balance',
      '/api/credits/costs',
      '/api/credits/redeem-code',
      '/api/credits/redemption-quota',
      '/api/checkout/order',
      '/api/checkout/confirm',
      '/api/support/tickets',
      '/api/store/qr-code',
      '/api/desktop/release-policy',
      '/api/desktop/heartbeat',
      '/api/features',
      '/api/account/delete',
      '/api/account/reset',
    ].includes(pathname) ||
      pathname.startsWith('/api/workspace/catalog/') ||
      pathname.startsWith('/api/workspace/cg1/') ||
      pathname.startsWith('/api/pipeline/') ||
      pathname.startsWith('/api/whatsapp/') ||
      pathname.startsWith('/api/ai/') ||
      pathname.startsWith('/api/store-molde/') ||
      pathname.startsWith('/api/onboarding/') ||
      pathname.startsWith('/api/admin/');
    if (!owned) return next();
    let currentReqUser = null;
    let currentReqIsAdmin = false;
    try {
      const user = await identify(req);
      currentReqUser = user;
      const directory = path.join(root, user.id);
      const touchState = await recordUserTouchAndCheckBan({
        root,
        user,
        readJsonFile,
        atomicWriteJson,
      });
      currentReqIsAdmin = Boolean(touchState.isAdmin);
      if (touchState.banned && pathname !== '/api/admin/status') {
        return send(res, 403, {
          ok: false,
          error: 'ACCOUNT_BANNED',
          message: touchState.reason || 'Sua conta foi suspensa pelo administrador.',
        });
      }
      const readonlyHeader = String(req.headers['x-support-readonly'] || '').trim().toLowerCase();
      if (
        (readonlyHeader === '1' || readonlyHeader === 'true') &&
        ['POST', 'PUT', 'PATCH', 'DELETE'].includes(String(req.method || '').toUpperCase()) &&
        !pathname.startsWith('/api/admin/')
      ) {
        return send(res, 403, {
          ok: false,
          error: 'SUPPORT_READONLY_BLOCKED',
          message: 'Modo Suporte Somente Leitura ativo — ações de escrita estão bloqueadas.',
        });
      }
      if (
        req.method === 'POST' &&
        (pathname.startsWith('/api/ai/') ||
          pathname.startsWith('/api/store-molde/generate') ||
          pathname.startsWith('/api/whatsapp/ai/'))
      ) {
        const reg = await readJsonFile(path.join(root, '_admin_registry.json'), null);
        const tier = reg?.userLimits?.[user.id]?.tier || 'standard';
        const limitCheck = checkUserAiTierLimit(user.id, tier);
        if (!limitCheck.allowed) {
          res.setHeader('Retry-After', String(limitCheck.retryAfterSeconds || 60));
          return send(res, 429, {
            ok: false,
            error: 'AI_TIER_RATE_LIMIT',
            tier: limitCheck.tier,
            message: limitCheck.reason,
          });
        }
      }
      const aiCtx = {
        user,
        bearer: user?.bearer || '',
        fetchImpl: request,
        root,
        directory,
        isAdmin: Boolean(touchState.isAdmin),
        isAdminRequest: () => isAdminRequest({ root, user, readJsonFile }),
        readJson,
        send,
        ApiError,
        loadProfileState,
        saveProfileState,
        readJsonFile,
        atomicWriteJson,
      };
      if (await handlePublicOrUserFleetRoutes(req, res, aiCtx)) return;
      if (await handleAdminRoutes(req, res, aiCtx)) return;
      if (await handleSupportAndQrClientRoutes(req, res, aiCtx)) return;
      if (await handleCatalogWorkspaceRoutes(req, res, aiCtx)) return;
      if (await handleCg1IntentRoutes(req, res, aiCtx)) return;
      if (await handleStorePipelineRoutes(req, res, aiCtx)) return;
      if (pathname === '/api/account/delete') {
        if (req.method !== 'POST') throw new ApiError(405, 'Método indisponível.');
        const body = await readJson(req, 4096).catch(() => ({}));
        if (String(body?.confirm || '').trim().toUpperCase() !== 'EXCLUIR') {
          throw new ApiError(400, 'Confirme a exclusão enviando confirm="EXCLUIR".');
        }
        const worker = workers.get(user.id);
        if (worker) {
          workers.delete(user.id);
          await worker.then(({ child }) => child.kill()).catch(() => {});
        }
        const adminCfg = resolveSupabaseAdminConfig();
        if (adminCfg.url && adminCfg.serviceRoleKey && user?.id && !user.isLocalShowcase) {
          await request(`${adminCfg.url}/auth/v1/admin/users/${encodeURIComponent(user.id)}`, {
            method: 'DELETE',
            headers: { apikey: adminCfg.serviceRoleKey, Authorization: `Bearer ${adminCfg.serviceRoleKey}` },
            signal: AbortSignal.timeout(8000),
          }).catch(() => null);
        }
        await rm(directory, { recursive: true, force: true }).catch(() => {});
        return send(res, 200, { ok: true, deletedAt: new Date().toISOString() });
      }
      if (pathname === '/api/account/reset') {
        if (req.method !== 'POST') throw new ApiError(405, 'Método indisponível.');
        const worker = workers.get(user.id);
        if (worker) {
          workers.delete(user.id);
          await worker.then(({ child }) => child.kill()).catch(() => {});
        }
        const ledgerPath = path.join(directory, 'credits_ledger.json');
        const savedLedger = await readFile(ledgerPath, 'utf8').catch(() => null);
        const remote = await cloudState(user.id, user.bearer).catch(() => null);
        if (remote && Number.isSafeInteger(remote.revision)) {
          await cloudSave(user.bearer, remote.revision, {}).catch(() => null);
        }
        await rm(directory, { recursive: true, force: true }).catch(() => {});
        if (savedLedger) {
          await mkdir(directory, { recursive: true }).catch(() => {});
          await writeFile(ledgerPath, savedLedger, 'utf8').catch(() => {});
        }
        return send(res, 200, { ok: true, resetAt: new Date().toISOString(), creditsPreserved: Boolean(savedLedger) });
      }
      if (pathname === '/api/workspace') return await storage(req, res, user, directory);
      if (pathname === '/api/workspace/backup-export') return await backupExportHandler(req, res, user, directory);
      if (pathname === '/api/workspace/backup-restore') return await backupRestoreHandler(req, res, user, directory);
      if (pathname === '/api/profile') return await profileHandler(req, res, user, directory);
      if (pathname === '/api/store/public') return await storePublicHandler(req, res, user, directory);
      if (pathname === '/api/store/visit') return await storeVisitHandler(req, res, user, directory);
      if (pathname === '/api/orders') return await ordersHandler(req, res, user, directory);
      if (pathname === '/api/orders/import-batch') return await ordersBatchImportHandler(req, res, user, directory);
      if (pathname === '/api/orders/ai-modify') return await ordersAiModifyHandler(req, res, user, directory);
      if (pathname === '/api/dashboard') return await dashboardHandler(req, res, user, directory);
      if (pathname === '/api/hunt') return await hunt(req, res);
      if (pathname === '/api/instagram/analyze') return await analyzeInstagram(req, res, user, directory);
      if (pathname === '/api/images/status') {
        return send(res, 200, { available: true, provider: 'ddgs', pexels_key_configured: false });
      }
      if (pathname === '/api/store-molde/state') {
        const snap = await loadProfileState(user, directory).catch(() => null);
        if (snap?.current?.data) {
          await ensureMoldeFromProfile(directory, snap.current.data).catch(() => false);
        }
      }
      if (await handleStorefrontMoldeRoutes(req, res, aiCtx)) {
        if (pathname === '/api/store-molde/generate-full' && process.env.CG_PERSISTENCE !== 'local') {
          void pruneStaleLocalWorkspaces(root, {
            keepUserId: user.id,
            activeWorkerUserIds: new Set(workers.keys()),
          }).catch(() => {});
        }
        return;
      }
      if (await handleSpreadsheetRoutes(req, res, aiCtx)) return;
      if (await handleGlobalAiRoutes(req, res, aiCtx)) return;
      if (await handleWhatsappAiRoutes(req, res, aiCtx)) return;
      if ((await handleAccessAndCheckoutRoutes(req, res, aiCtx)) || res.headersSent) return;
      if (pathname.startsWith('/api/ai/')) throw new ApiError(404, 'Endpoint não encontrado.');
      return await whatsapp(req, res, user, directory, pathname);
    } catch (error) {
      const errStatus = Number(error?.status || 503);
      console.error('[CompanyGen API]', req.method, pathname, error instanceof Error ? error.message : error);
      if (errStatus >= 500 || errStatus === 422 || !error?.status) {
        void recordCrashTelemetry({
          root,
          source: 'server_api',
          severity: errStatus >= 500 || !error?.status ? 'critical' : 'error',
          category: error?.status ? `API_HTTP_${errStatus}` : 'API_UNHANDLED_EXCEPTION',
          title: `Erro ${errStatus} em ${req.method} ${pathname}`,
          message: error instanceof Error ? error.message : String(error),
          stack: error instanceof Error ? error.stack || '' : '',
          endpoint: pathname,
          method: req.method || 'GET',
          statusCode: errStatus,
          userId: currentReqUser?.id || 'unauthenticated',
          userRole: currentReqIsAdmin ? 'admin' : 'normal_user',
          extra: {
            memoryRssMb: Math.round(process.memoryUsage().rss / 1048576),
            uptimeSec: Math.round(process.uptime()),
            activeWorkers: workers.size,
          },
          readJsonFile,
          atomicWriteJson,
        }).catch(() => {});
      }
      if (!res.headersSent) {
        const realMessage = error instanceof Error && error.message ? error.message : 'Erro interno no servidor.';
        send(res, error.status || 503, { ok: false, error: error.status ? error.message : realMessage });
      }
      else if (!res.writableEnded) res.destroy();
    }
  }

  return {
    handler,
    async close() {
      await Promise.allSettled([...workers.values()].map(async promise => {
        const { child, closed } = await promise;
        child.kill();
        await closed;
      }));
    },
  };
}
