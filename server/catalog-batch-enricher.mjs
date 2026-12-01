import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { formatBRL } from '../shared/formatters.mjs';
import { validateCg1Artifact } from '../shared/schemas/cg1/validator.mjs';
import { serializeCreditOp } from './access-and-checkout.mjs';
import { appendSessionTimelineEvent } from './crash-telemetry.mjs';
import { getStageModelConfig } from './lib/prompt-registry.mjs';
import { resolveAiProvider } from './lib/ai-provider-registry.mjs';
import {
  ingestMultipleSpreadsheets,
  resolveCatalogConflicts,
  restoreLastCatalogSnapshot,
  saveCatalogWithSnapshot,
} from './stores/catalog-store.mjs';

const PROMPT_PATH = fileURLToPath(new URL('../prompts/cg1/07-catalog-batch-analyzer.md', import.meta.url));
const BATCH_SIZE = 12;

function readAnalyzerPromptText() {
  if (!existsSync(PROMPT_PATH)) {
    return 'Analise cada SKU em batches, gere JSON conforme catalog-enrichment.schema.json sem inventar preços ou dados.';
  }
  return readFileSync(PROMPT_PATH, 'utf8');
}

function resolveGlmCredentials() {
  const choice = getStageModelConfig('catalog');
  const provider = resolveAiProvider(choice.provider);
  const apiKey = String(provider.apiKey || '').trim();
  const base = String(provider.baseUrl || '').replace(/\/+$/, '');
  const endpointUrl = /\/chat\/completions$/i.test(base) ? base : `${base}/chat/completions`;
  return { apiKey, endpointUrl, model: choice.model, provider: choice.provider, configured: Boolean(apiKey && base) };
}

function buildDeterministicEnrichedSku(product, batchSiblings = [], storeMeta = {}) {
  const sku = String(product.sku || '').trim();
  const name = String(product.name || sku).trim();
  const storeName = String(storeMeta?.name || 'nossa loja').trim();
  const variant = product.variantLabel ? ` (${product.variantLabel})` : '';
  const hasConfirmedPrice = product.priceStatus === 'confirmed' && Number.isFinite(product.priceCents);
  const priceTokenOrPhrase = hasConfirmedPrice
    ? '{PRECO}'
    : 'valor atualizado sob consulta';

  const siblings = batchSiblings
    .filter((other) => other && other.sku && other.sku !== sku)
    .slice(0, 2);
  const compSkus = siblings.map((s) => s.sku);
  const compNames = siblings.map((s) => s.name).join(' ou ');

  const keyAttrs = [
    ...(Array.isArray(product.attributes) ? product.attributes.map((a) => `${a.key}: ${a.value}`) : []),
    product.brand ? `Marca: ${product.brand}` : '',
    product.categoryId ? `Linha ${product.categoryId}` : '',
  ]
    .filter(Boolean)
    .slice(0, 5);

  if (keyAttrs.length === 0) {
    keyAttrs.push(`Item oficial ${name}`);
  }

  return {
    sku,
    resumoComercial: `${name}${variant} — item do catálogo ${storeName} com especificações registradas.`,
    publicoIdeal: [`Clientes buscando ${name}`],
    situacoesDeUso: [`Escolha direta de ${name} para atendimento e compra na ${storeName}`],
    caracteristicasChave: keyAttrs,
    complementaresSkus: compSkus,
    mensagensWhatsApp: {
      apresentacao: `Olá {NOME}! O ${name}${variant} está no catálogo da ${storeName} (${hasConfirmedPrice ? `por ${priceTokenOrPhrase}` : priceTokenOrPhrase}). Quer que eu envie os detalhes?`,
      tirarDuvida: `Sobre o ${name}${variant}: ${product.description ? String(product.description).slice(0, 180) : `trabalhamos com ${keyAttrs.join(', ')} conforme cadastro oficial`}. Qual informação você precisa?`,
      recomendarUso: `Para aproveitar melhor o ${name}, confirme se prefere ${variant ? `a opção ${product.variantLabel}` : 'retirada na loja ou entrega'}.`,
      sugestaoComplementar: compNames
        ? `Quem escolhe ${name} costuma combinar com ${compNames}. Quer ver essas opções juntas?`
        : `Posso verificar outros itens da mesma linha para montar seu pedido completo na ${storeName}.`,
      conducaoCompra: hasConfirmedPrice
        ? `Posso separar o ${name} (${priceTokenOrPhrase}) no seu pedido? Me confirme a quantidade e a forma de entrega.`
        : `Me confirme a quantidade desejada do ${name} que já verifico a disponibilidade e o valor final para você fechar o pedido.`,
    },
  };
}

function normalizeAiEnrichedItem(rawItem, product, allowedSkuSet, storeMeta, siblings) {
  const fallback = buildDeterministicEnrichedSku(product, siblings, storeMeta);
  if (!rawItem || typeof rawItem !== 'object') return fallback;

  const cleanList = (arr, max, minLen, fallbackArr) => {
    if (!Array.isArray(arr)) return fallbackArr;
    const filtered = arr
      .map((s) => String(s || '').trim())
      .filter((s) => s.length >= minLen)
      .slice(0, max);
    return filtered.length > 0 ? filtered : fallbackArr;
  };

  const comps = Array.isArray(rawItem.complementaresSkus)
    ? rawItem.complementaresSkus
        .map((s) => String(s || '').trim())
        .filter((s) => s && s !== product.sku && allowedSkuSet.has(s))
        .slice(0, 5)
    : fallback.complementaresSkus;

  const rawMsgs = rawItem.mensagensWhatsApp && typeof rawItem.mensagensWhatsApp === 'object'
    ? rawMsgsOr(rawItem.mensagensWhatsApp)
    : {};

  function rawMsgsOr(m) { return m; }

  const pickMsg = (k) => {
    const val = String(rawMsgs[k] || '').trim();
    if (val.length < 8) return fallback.mensagensWhatsApp[k];
    // Segurança: não permitir preço hardcoded inventado quando status != confirmed
    if (product.priceStatus !== 'confirmed' && /R\$\s*\d/.test(val)) {
      return fallback.mensagensWhatsApp[k];
    }
    return val.slice(0, 480);
  };

  return {
    sku: product.sku,
    resumoComercial: String(rawItem.resumoComercial || '').trim().slice(0, 260) || fallback.resumoComercial,
    publicoIdeal: cleanList(rawItem.publicoIdeal, 5, 2, fallback.publicoIdeal),
    situacoesDeUso: cleanList(rawItem.situacoesDeUso, 5, 2, fallback.situacoesDeUso),
    caracteristicasChave: cleanList(rawItem.caracteristicasChave, 6, 2, fallback.caracteristicasChave),
    complementaresSkus: comps,
    mensagensWhatsApp: {
      apresentacao: pickMsg('apresentacao'),
      tirarDuvida: pickMsg('tirarDuvida'),
      recomendarUso: pickMsg('recomendarUso'),
      sugestaoComplementar: pickMsg('sugestaoComplementar'),
      conducaoCompra: pickMsg('conducaoCompra'),
    },
  };
}

/**
 * Percorre 100% do catálogo em lotes determinísticos (12 SKUs por lote),
 * chama GLM dentro do molde `catalog-enrichment.schema.json` e garante zero SKUs perdidos.
 */
export async function enrichCatalogInBatches({
  catalogDoc,
  directory,
  readJsonFile,
  atomicWriteJson,
  fetchImpl = globalThis.fetch,
  skipGlm = false,
  onBatchProgress = null,
}) {
  const products = Array.isArray(catalogDoc?.products) ? catalogDoc.products : [];
  if (products.length === 0) {
    throw new Error('Catálogo vazio: importe ao menos 1 produto antes de analisar.');
  }

  const allowedSkuSet = new Set(products.map((p) => String(p.sku)));
  const glm = resolveGlmCredentials();
  if (!skipGlm && glm.provider === 'deepseek' && !glm.configured) throw new Error('DEEPSEEK_API_KEY ausente para análise do catálogo.');
  const useGlm = !skipGlm && glm.configured && typeof fetchImpl === 'function';
  const sysPrompt = readAnalyzerPromptText();
  const totalBatches = Math.ceil(products.length / BATCH_SIZE);
  const allItems = [];
  let glmBatchesSucceeded = 0;
  let fallbackItemsCount = 0;

  for (let b = 0; b < totalBatches; b += 1) {
    const start = b * BATCH_SIZE;
    const batchProducts = products.slice(start, start + BATCH_SIZE);
    let parsedBatchMap = new Map();

    if (useGlm) {
      try {
        const compactBatch = batchProducts.map((p) => ({
          sku: p.sku,
          name: p.name,
          categoryId: p.categoryId,
          brand: p.brand,
          description: p.description,
          variantLabel: p.variantLabel,
          priceStatus: p.priceStatus,
          priceFormatted: p.priceStatus === 'confirmed' && p.priceCents != null ? formatBRL(p.priceCents) : null,
        }));

        const resp = await fetchImpl(glm.endpointUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${glm.apiKey}`,
          },
          body: JSON.stringify({
            model: glm.model,
            temperature: 0.2,
            max_tokens: 1800,
            thinking: { type: 'disabled' },
            messages: [
              { role: 'system', content: sysPrompt },
              {
                role: 'user',
                content: JSON.stringify({
                  schemaVersion: 'cg/1.0',
                  storeId: catalogDoc.storeId,
                  catalogRevision: catalogDoc.revision,
                  store: { name: catalogDoc.store?.name, niche: catalogDoc.store?.niche },
                  allowedSkus: Array.from(allowedSkuSet).slice(0, 120),
                  items: compactBatch,
                }),
              },
            ],
          }),
          signal: AbortSignal.timeout(12_000),
        });
        if (resp.ok) {
          const payload = await resp.json().catch(() => null);
          const rawContent = String(payload?.choices?.[0]?.message?.content || '').trim();
          const cleaned = rawContent.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
          const parsed = JSON.parse(cleaned);
          const itemsArr = Array.isArray(parsed?.items) ? parsed.items : [];
          for (const it of itemsArr) {
            if (it?.sku) parsedBatchMap.set(String(it.sku), it);
          }
          if (parsedBatchMap.size > 0) glmBatchesSucceeded += 1;
        }
      } catch {
        // Deterministically fill remaining SKUs so 100% coverage never breaks
      }
    }

    for (const product of batchProducts) {
      const fromAi = parsedBatchMap.get(String(product.sku)) || null;
      if (!fromAi) fallbackItemsCount += 1;
      allItems.push(
        normalizeAiEnrichedItem(fromAi, product, allowedSkuSet, catalogDoc.store, batchProducts),
      );
    }

    if (typeof onBatchProgress === 'function') {
      onBatchProgress({
        batchIndex: b + 1,
        totalBatches,
        processedCount: allItems.length,
        totalProducts: products.length,
      });
    }
  }

  const enrichedDoc = {
    schemaVersion: 'cg/1.0',
    storeId: catalogDoc.storeId,
    catalogRevision: catalogDoc.revision,
    items: allItems,
  };

  const validation = validateCg1Artifact('catalog-enrichment', enrichedDoc);
  if (!validation.ok) {
    throw new Error(`Falha ao validar análise de catálogo: ${validation.errors[0]?.message || 'inválido'}`);
  }

  if (directory && readJsonFile && atomicWriteJson) {
    const outPath = path.join(directory, 'skus_enriched.json');
    const snapPath = path.join(directory, 'catalog_enrich_snapshots.json');
    await serializeCreditOp(outPath, async () => {
      const prev = await readJsonFile(outPath, null);
      if (prev && prev.catalogRevision) {
        const snaps = await readJsonFile(snapPath, []);
        const hist = Array.isArray(snaps) ? [...snaps, { savedAt: new Date().toISOString(), doc: prev }] : [{ savedAt: new Date().toISOString(), doc: prev }];
        await atomicWriteJson(snapPath, hist.slice(-4));
      }
      await atomicWriteJson(outPath, enrichedDoc);
    });
  }

  return {
    ok: true,
    totalProducts: products.length,
    processedCount: allItems.length,
    coveragePercent: 100,
    totalBatches,
    glmBatchesSucceeded,
    fallbackItemsCount,
    modelUsed: glmBatchesSucceeded > 0 ? glm.model : 'deterministic-batch-enricher',
    enriched: enrichedDoc,
  };
}

export async function handleCatalogWorkspaceRoutes(
  req,
  res,
  { root, user, directory, readJson, send, ApiError, loadProfileState, readJsonFile, atomicWriteJson, fetchImpl },
) {
  const url = new URL(req.url || '/', 'http://localhost');
  const pathname = url.pathname;
  if (!pathname.startsWith('/api/workspace/catalog/')) return false;

  const sessionId = String(req.headers['x-cg-session-id'] || '').trim();
  const correlationId = String(req.headers['x-cg-correlation-id'] || '').trim();

  if (req.method === 'GET' && pathname === '/api/workspace/catalog/state') {
    const [catalog, enriched, snapshots] = await Promise.all([
      readJsonFile(path.join(directory, 'catalog.json'), null),
      readJsonFile(path.join(directory, 'skus_enriched.json'), null),
      readJsonFile(path.join(directory, 'catalog_snapshots.json'), []),
    ]);
    return send(res, 200, {
      ok: true,
      catalog,
      enriched,
      canUndo: Array.isArray(snapshots) && snapshots.length > 0,
    });
  }

  if (req.method === 'POST' && pathname === '/api/workspace/catalog/ingest') {
    const body = await readJson(req, 36 * 1024 * 1024);
    const snap = await loadProfileState(user, directory).catch(() => null);
    const biz = snap?.current?.data?.business || {};
    const wa = snap?.current?.data?.whatsapp || {};

    try {
      const outcome = await ingestMultipleSpreadsheets({
        storeId: user.id,
        storeMeta: {
          name: biz.name || 'Minha Loja',
          niche: biz.segment || 'Comércio Autoral',
          description: biz.description || null,
          phoneE164: wa.phoneE164 || null,
        },
        filesInput: Array.isArray(body?.files) ? body.files : [],
        existingResolutions: body?.resolutions && typeof body.resolutions === 'object' ? body.resolutions : {},
      });

      await saveCatalogWithSnapshot(directory, { readJsonFile, atomicWriteJson }, outcome.catalog);

      if (sessionId) {
        await appendSessionTimelineEvent({
          root,
          userId: user.id,
          sessionId,
          correlationId,
          actor: 'merchant',
          phase: 'F0_SPREADSHEET',
          event: 'catalog_multi_ingest',
          status: 200,
          revisions: { catalogRevision: outcome.catalog.revision },
          details: {
            filesCount: outcome.fileSummaries.length,
            productsCount: outcome.catalog.products.length,
            unresolvedConflicts: outcome.unresolvedConflictsCount,
          },
        });
      }

      return send(res, 200, {
        ok: true,
        ...outcome,
      });
    } catch (err) {
      if (sessionId) {
        await appendSessionTimelineEvent({
          root,
          userId: user.id,
          sessionId,
          correlationId,
          actor: 'merchant',
          phase: 'F0_SPREADSHEET',
          event: 'catalog_multi_ingest_error',
          status: 400,
          details: { message: err instanceof Error ? err.message : String(err) },
        });
      }
      throw new ApiError(400, err instanceof Error ? err.message : 'Erro ao processar planilhas.');
    }
  }

  if (req.method === 'POST' && pathname === '/api/workspace/catalog/resolve-conflicts') {
    const body = await readJson(req, 512 * 1024);
    try {
      const updated = await resolveCatalogConflicts(
        directory,
        { readJsonFile, atomicWriteJson },
        body?.resolutions && typeof body.resolutions === 'object' ? body.resolutions : {},
      );
      if (sessionId) {
        await appendSessionTimelineEvent({
          root,
          userId: user.id,
          sessionId,
          correlationId,
          actor: 'merchant',
          phase: 'F0_SPREADSHEET',
          event: 'catalog_conflicts_resolved',
          status: 200,
          revisions: { catalogRevision: updated.revision },
          details: {
            unresolvedLeft: (updated.conflicts || []).filter((c) => c.status === 'unresolved').length,
          },
        });
      }
      return send(res, 200, { ok: true, catalog: updated });
    } catch (err) {
      throw new ApiError(400, err instanceof Error ? err.message : 'Erro ao resolver conflitos.');
    }
  }

  if (req.method === 'POST' && pathname === '/api/workspace/catalog/undo') {
    try {
      const restored = await restoreLastCatalogSnapshot(directory, { readJsonFile, atomicWriteJson });
      if (sessionId) {
        await appendSessionTimelineEvent({
          root,
          userId: user.id,
          sessionId,
          correlationId,
          actor: 'merchant',
          phase: 'F0_SPREADSHEET',
          event: 'catalog_undo_snapshot',
          status: 200,
          revisions: { catalogRevision: restored.revision },
        });
      }
      return send(res, 200, { ok: true, catalog: restored });
    } catch (err) {
      throw new ApiError(400, err instanceof Error ? err.message : 'Nada para desfazer no catálogo.');
    }
  }

  if (req.method === 'POST' && pathname === '/api/workspace/catalog/enrich-batch') {
    const body = await readJson(req, 512 * 1024);
    let catalogDoc = await readJsonFile(path.join(directory, 'catalog.json'), null);
    if (!catalogDoc || !Array.isArray(catalogDoc.products) || catalogDoc.products.length === 0) {
      const snap = await loadProfileState(user, directory).catch(() => null);
      const profileProds = Array.isArray(snap?.current?.data?.catalog?.products)
        ? snap.current.data.catalog.products
        : [];
      if (profileProds.length === 0) {
        throw new ApiError(400, 'Nenhum produto encontrado no catálogo para analisar.');
      }
      catalogDoc = {
        schemaVersion: 'cg/1.0',
        storeId: user.id,
        revision: '0'.repeat(64),
        store: {
          name: snap?.current?.data?.business?.name || 'Minha Loja',
          niche: snap?.current?.data?.business?.segment || 'Comércio Autoral',
        },
        products: profileProds.map((p, idx) => ({
          sku: String(p.sku || p.id || `SKU-${idx + 1}`),
          name: String(p.name || 'Produto'),
          categoryId: String(p.category || 'geral'),
          brand: p.brand || null,
          description: p.description || null,
          variantLabel: p.variation || null,
          priceCents: Number.isFinite(Number(p.priceCents)) ? Math.round(Number(p.priceCents)) : null,
          priceStatus: Number.isFinite(Number(p.priceCents)) ? 'confirmed' : 'unknown',
          attributes: [],
        })),
      };
    }

    const result = await enrichCatalogInBatches({
      catalogDoc,
      directory,
      readJsonFile,
      atomicWriteJson,
      fetchImpl,
      skipGlm: Boolean(body?.skipGlm),
    });

    if (sessionId) {
      await appendSessionTimelineEvent({
        root,
        userId: user.id,
        sessionId,
        correlationId,
        actor: 'merchant',
        phase: 'F0_SPREADSHEET',
        event: 'catalog_enrich_100_percent',
        status: 200,
        revisions: { catalogRevision: catalogDoc.revision },
        details: {
          totalProducts: result.totalProducts,
          processedCount: result.processedCount,
          modelUsed: result.modelUsed,
        },
      });
    }

    return send(res, 200, result);
  }

  return false;
}
