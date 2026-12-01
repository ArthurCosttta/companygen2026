import { createHash, randomUUID } from 'node:crypto';
import path from 'node:path';
import { CREDIT_ACTION_COSTS, debitCredits, getCreditBalance, refundCredits } from '../../access-and-checkout.mjs';
import { synthesizeWhatsappReplyAudio } from '../../whatsapp/media/synthesize-reply-audio.mjs';
import { transcribeWhatsappAudio } from '../../whatsapp/media/transcribe-audio.mjs';
import { mutateOrders } from '../../stores/orders-store.mjs';
import { profileWithStoreBriefCatalog } from '../../whatsapp/profile-with-brief.mjs';
import { createWhatsappPublication } from '../../whatsapp/create-publication.mjs';
import { handleLibraryRoute } from '../../whatsapp/handle-library-route.mjs';
import { handleAckRoute } from '../../whatsapp/handle-ack-route.mjs';
import { handleHumanDraftsRoute } from '../../whatsapp/handle-human-drafts-route.mjs';
import { handleRefundRoute } from '../../whatsapp/handle-refund-route.mjs';
import { handleBrainRoute } from '../../whatsapp/handle-brain-route.mjs';
import { handleTrafficRoute } from '../../whatsapp/handle-traffic-route.mjs';
import { handleRuntimeRoute } from '../../whatsapp/handle-runtime-route.mjs';
import { handleEventsRoute } from '../../whatsapp/handle-events-route.mjs';
import { handleTranscribeRoute } from '../../whatsapp/handle-transcribe-route.mjs';
import { handleTestAlarmRoute } from '../../whatsapp/handle-test-alarm-route.mjs';
import { serializeForDir } from '../../whatsapp/serialize-dir.mjs';
import { emptyRuntimeVisualizer } from '../../whatsapp/empty-runtime.mjs';
import { normalizeRuntimeVisualizer } from '../../whatsapp/normalize-runtime.mjs';
import { emptyEventsState } from '../../whatsapp/empty-events.mjs';
import { normalizeEventsState } from '../../whatsapp/normalize-events.mjs';
import { DEFAULT_ESCALATION_KEYWORDS, DEFAULT_SOFIA_BRAIN } from '../../whatsapp/brain-defaults.mjs';
import { sanitizePhoneDigits } from '../../whatsapp/sanitize-phone.mjs';
import { normalizeBrainConfig } from '../../whatsapp/normalize-brain.mjs';
import { computeD1FunnelMetrics } from '../../whatsapp/compute-d1-funnel.mjs';
import { DEFAULT_OLLAMA_URL } from './default_ollama_url.mjs';
import { getGlmConfig } from './get-glm-config.mjs';
import { loadCustomQuickReplies } from './load-custom-quick-replies.mjs';
import { checkAntiBanRateLimit } from './check-anti-ban-rate-limit.mjs';
import { recordAntiBanReply } from './record-anti-ban-reply.mjs';
import { formatBRL } from './format-brl.mjs';
import { normalizeForMatch } from './normalize-for-match.mjs';
import { sanitizeCustomerDisplayName } from './sanitize-customer-display-name.mjs';
import { isOffHours } from './is-off-hours.mjs';
import { normalizeCatalogProducts } from './normalize-catalog-products.mjs';
import { classifyWhatsappMessage, detectUnavailableOrHandoffReply } from './classify-whatsapp-message.mjs';
import { catalogItemFacts } from './catalog-item-facts.mjs';
import { splitReplyIntoBubbles } from './split-reply-into-bubbles.mjs';
import { verifyFinancialOutput } from './verify-financial-output.mjs';
import { classifyAndRespondWithLocalAi } from './classify-and-respond-with-local-ai.mjs';
import { loadRagDocsFromDisk } from './load-rag-docs-from-disk.mjs';
import { syncBrainDocsToContextDir } from './sync-brain-docs-to-context-dir.mjs';
import { handleTraceEventRoute } from '../handle-trace-event-route.mjs';
import { handleMessageJobRoute } from '../handle-message-job-route.mjs';
import { messageJobKey, pruneMessageJobs, transitionMessageJob } from '../message-job-state.mjs';
import { sanitizeTraceSteps } from '../media/sanitize-trace-steps.mjs';
import { attachVisualContext } from '../media/attach-visual-context.mjs';
import { readVisualDescription } from '../media/read-visual-description.mjs';
import { attachThreadContext } from '../attach-thread-context.mjs';
import { resolveItem } from '../resolve-item.mjs';
import { sortQueueItems } from './sort-queue-items.mjs';
import { sortNotifications } from './sort-notifications.mjs';
import { detectOllamaModels } from './detect-ollama-models.mjs';

export async function handleWhatsappAiRoutes(
  req,
  res,
  {
    user,
    directory,
    readJson,
    send,
    ApiError,
    loadProfileState,
    saveProfileState,
    readJsonFile,
    atomicWriteJson,
    ollamaUrl = process.env.AI_LOCAL_ENDPOINT || DEFAULT_OLLAMA_URL,
    fetchImpl = fetch,
    timeoutMs = 8000,
    skipOllama = false,
  },
) {
  const pathname = (req.url || '').split('?')[0];
  const eventsPath = path.join(directory, 'whatsapp_events.json');
  const brainPath = path.join(directory, 'sofia_brain.json');
  const ordersPath = path.join(directory, 'orders.json');
  const metricsPath = path.join(directory, 'store_metrics.json');
  const configPath = path.join(directory, 'configuracoes.json');
  const skusPath = path.join(directory, 'skus.json');
  if (await handleTraceEventRoute(req, res, { directory, readJson, readJsonFile, atomicWriteJson, send, ApiError })) return true;
  if (await handleMessageJobRoute(req, res, { directory, readJson, readJsonFile, atomicWriteJson, send, ApiError })) return true;
  if (await handleAckRoute(req, res, { directory, readJson, send, ApiError, readJsonFile, atomicWriteJson })) return true;
  if (await handleHumanDraftsRoute(req, res, { user, directory, readJson, send, ApiError, loadProfileState, readJsonFile, classifyAndRespondWithLocalAi })) return true;
  if (await handleRefundRoute(req, res, { user, directory, readJson, send, ApiError, readJsonFile, atomicWriteJson })) return true;
  if (await handleBrainRoute(req, res, { user, directory, readJson, send, ApiError, readJsonFile, atomicWriteJson, ollamaUrl, fetchImpl, detectOllamaModels, getGlmConfig, syncBrainDocsToContextDir })) return true;
  if (await handleTrafficRoute(req, res, { directory, readJson, send, ApiError, readJsonFile, atomicWriteJson })) return true;
  if (await handleRuntimeRoute(req, res, { directory, readJson, send, ApiError, readJsonFile, atomicWriteJson })) return true;
  if (await handleEventsRoute(req, res, { directory, readJsonFile, send, ApiError, sortNotifications, sortQueueItems })) return true;

  if (await handleLibraryRoute(req, res, { directory, readJson, send, ApiError, readJsonFile, atomicWriteJson })) return true;
  if (await handleTranscribeRoute(req, res, { readJson, send, ApiError, fetchImpl })) return true;
  if (await handleTestAlarmRoute(req, res, { directory, readJson, send, ApiError, readJsonFile, atomicWriteJson })) return true;

function findPausedThreadKey(pausedThreads, { threadKey = '', digits = '', customerJid = '', customerName = '' } = {}) {
  if (!pausedThreads || typeof pausedThreads !== 'object') return '';
  if (threadKey && pausedThreads[threadKey]) return threadKey;
  if (customerJid && pausedThreads[customerJid]) return customerJid;
  if (digits && pausedThreads[digits]) return digits;
  if (digits && pausedThreads[`${digits}@s.whatsapp.net`]) return `${digits}@s.whatsapp.net`;

  const normTargetName = normalizeForMatch(customerName);
  for (const [k, entry] of Object.entries(pausedThreads)) {
    if (!entry || typeof entry !== 'object') continue;
    const entryDigits = sanitizePhoneDigits(entry.customerPhone || entry.customerJid || k);
    if (digits && entryDigits && entryDigits === digits) return k;
    if (customerJid && entry.customerJid && entry.customerJid === customerJid) return k;
    if (!digits && normTargetName && normTargetName !== 'cliente whatsapp' && normalizeForMatch(entry.customerName || '') === normTargetName) {
      return k;
    }
  }
  return '';
}

  // 4. Resposta única para simulador e WhatsApp ao vivo.
  if (pathname === '/api/whatsapp/ai/simulate-or-reply') {
    if (req.method !== 'POST') throw new ApiError(405, 'Método indisponível.');
    const body = await readJson(req, 8 * 1024 * 1024);
    const rawMessageText = String(body?.messageText || '').trim();
    const skipGlm = body?.skipGlm === true;
    const imageBase64List = (Array.isArray(body?.imageBase64List) ? body.imageBase64List : [])
      .slice(0, 3).map((image) => String(image || '').trim()).filter((image) => image && image.length <= 2_000_000);
    const imageBase64 = imageBase64List[0] || String(body?.imageBase64 || '').trim();
    const imageFailed = body?.imageFailed === true;
    const audioBase64 = String(body?.audioBase64 || '').trim();
    const audioMimeType = String(body?.audioMimeType || 'audio/ogg').trim();
    let audioFailed = Boolean(body?.audioFailed);
    let inputWasAudio = Boolean(body?.inputWasAudio || audioBase64 || /\[[Áá]udio do cliente/i.test(rawMessageText));
    const audioFailureReason = /^[a-z0-9_]{1,60}$/i.test(String(body?.audioFailureReason || ''))
      ? String(body.audioFailureReason)
      : '';
    const replyWithAudio = Boolean(body?.replyWithAudio);

    let sttTranscript = '';
    if (audioBase64 && !rawMessageText) {
      const sttRes = await transcribeWhatsappAudio({
        audioBase64,
        mimeType: audioMimeType,
        fetchImpl,
      });
      if (sttRes.ok && sttRes.transcript) {
        sttTranscript = sttRes.transcript;
        inputWasAudio = true;
      } else {
        audioFailed = true;
      }
    }

    let messageText =
      rawMessageText ||
      sttTranscript ||
      (imageBase64
        ? '[Cliente enviou uma foto]'
        : audioFailed
          ? '[Áudio do cliente sem transcrição disponível]'
          : imageFailed ? '[Imagem do cliente não pôde ser carregada]' : '');
    if (!messageText) {
      throw new ApiError(400, 'Informe a mensagem do cliente.');
    }

    const mode = body?.mode === 'live_whatsapp' ? 'live_whatsapp' : 'simulator';
    const rawCustomerName = String(body?.customerName || 'Cliente WhatsApp').trim() || 'Cliente WhatsApp';
    const explicitPhoneDigits = sanitizePhoneDigits(body?.customerPhone || '');
    const explicitJid = String(body?.customerJid || '').trim();
    const isSelfChatTest = body?.isSelfChat === true || /^(?:meu numero|you|voce)\b/.test(normalizeForMatch(rawCustomerName));
    const customerName = isSelfChatTest ? 'Cliente' : rawCustomerName;
    const fallbackSlug = normalizeForMatch(customerName).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'cliente';
    const digits =
      explicitPhoneDigits ||
      (explicitJid ? sanitizePhoneDigits(explicitJid.split('@')[0]) : '') ||
      (mode === 'simulator' && !explicitJid ? '5511991000001' : '');
    const customerJid = explicitJid || (digits ? `${digits}@s.whatsapp.net` : `wv:${fallbackSlug}`);
    const threadKey = isSelfChatTest ? 'wv:self-chat' : digits || customerJid;
    const msgKey = mode === 'live_whatsapp' ? String(body?.msgKey || '').slice(0, 180) : '';
    const jobKey = messageJobKey(threadKey, msgKey);

    const result = await serializeForDir(directory, async () => {
      const [{ current }, eventsRaw, ordersRaw, storeMetrics, brainRaw, diskSkus, diskDocs, botConfig, lojaConfig, storefrontState, stagedPublication, publishedSnapshot] =
        await Promise.all([
          loadProfileState(user, directory),
          readJsonFile(eventsPath, emptyEventsState()),
          readJsonFile(ordersPath, []),
          readJsonFile(metricsPath, { visits_total: 0, visits_by_day: {} }),
          readJsonFile(brainPath, DEFAULT_SOFIA_BRAIN),
          readJsonFile(skusPath, []),
          loadRagDocsFromDisk(directory),
          readJsonFile(configPath, {}),
          readJsonFile(path.join(directory, 'config_loja.json'), {}),
          readJsonFile(path.join(directory, 'storefront-cg1.json'), null),
          readJsonFile(path.join(directory, 'publication-cg1.json'), null),
          readJsonFile(path.join(directory, 'storefront-cg1-published.json'), null),
        ]);

      const livePublished = mode === 'live_whatsapp' && publishedSnapshot?.schemaVersion === 'cg/publication/1' && publishedSnapshot?.htmlPublic;
      const contextStorefront = livePublished ? publishedSnapshot : storefrontState;
      const rawProfile = livePublished ? publishedSnapshot.profile : current?.data || {};
      const confirmedBrief = contextStorefront?.rendererMode === 'editorial_html_v18' && contextStorefront?.staleCatalog !== true && contextStorefront?.htmlPublic
        ? contextStorefront.storeBrief
        : null;
      const briefProfile = profileWithStoreBriefCatalog(rawProfile, confirmedBrief);
      let profile = {
        ...briefProfile,
        business: {
          ...(briefProfile.business || {}),
          address: String(confirmedBrief ? (confirmedBrief.empresa?.endereco || '') : (rawProfile?.business?.address || lojaConfig?.endereco || '')).trim(),
          mapsUrl: String(confirmedBrief ? (confirmedBrief.empresa?.googleMapsUrl || '') : (rawProfile?.business?.mapsUrl || lojaConfig?.mapsUrl || '')).trim(),
        },
      };
      const briefSkus = new Set(confirmedBrief?.catalogo?.map((item) => String(item.sku)) || []);
      const publishedWhatsappRevision = livePublished
        ? createWhatsappPublication({ storeId: user?.id || publishedSnapshot.storeBrief?.empresa?.nome,
          profile: profileWithStoreBriefCatalog(publishedSnapshot.profile, publishedSnapshot.storeBrief) }).publicationRevision
        : null;
      const activePublication = confirmedBrief
        ? contextStorefront?.staleWhatsapp !== true && (!livePublished || stagedPublication?.publicationRevision === publishedWhatsappRevision) &&
          stagedPublication?.allowedSkus?.length === briefSkus.size && stagedPublication.allowedSkus.every((sku) => briefSkus.has(String(sku)))
          ? stagedPublication
          : null
        : await readJsonFile(path.join(directory, 'publication.json'), null).catch(() => null);
      const hasPublishedCatalog = livePublished || Boolean(activePublication?.pages?.some((page) => /^https?:\/\//i.test(String(page?.url || ''))));
      const publishedSkuSet = new Set((livePublished
        ? profile.catalog?.products?.map((item) => item.sku || item.id)
        : activePublication?.allowedSkus || []).map((sku) => String(sku || '').toUpperCase()));
      if (mode === 'live_whatsapp') {
        profile = { ...profile, catalog: { ...(profile.catalog || {}), products: hasPublishedCatalog
          ? (profile.catalog?.products || []).filter((item) => publishedSkuSet.has(String(item.sku || item.id || '').toUpperCase()))
          : [] } };
      }
      const publishedDiskSkus = mode === 'live_whatsapp'
        ? diskSkus.filter((item) => publishedSkuSet.has(String(item.sku || item.id || '').toUpperCase()))
        : diskSkus;
      const brain = normalizeBrainConfig(brainRaw);
      const eventsState = normalizeEventsState(eventsRaw);
      const existingJob = jobKey ? eventsState.messageJobs[jobKey] : null;
      if (existingJob?.response && ['resposta_pronta', 'falha_recuperavel', 'entregue', 'encerrada_sem_resposta'].includes(existingJob.state)) {
        return { ...existingJob.response, alreadyDelivered: existingJob.state === 'entregue' };
      }
      if (jobKey) {
        transitionMessageJob(eventsState.messageJobs, jobKey, 'recebida', { threadKey, msgKey });
        transitionMessageJob(eventsState.messageJobs, jobKey, 'processando', {
          threadKey, msgKey, chatTitle: rawCustomerName, customerPhone: digits,
          isSelfChat: isSelfChatTest, messageText: rawMessageText,
          audioFailed, imageFailed, inputWasAudio,
          msgKeys: (Array.isArray(body?.msgKeys) ? body.msgKeys : [msgKey]).map((key) => String(key || '').slice(0, 180)).filter(Boolean),
        });
      }
      const now = new Date().toISOString();
      messageText = attachVisualContext(messageText, eventsState.threadMemory?.[threadKey]);
      if (!imageFailed) messageText = attachThreadContext(messageText, eventsState.threadMemory?.[threadKey]);
      const clientTraceSteps = sanitizeTraceSteps(body?.mediaTrace);
      const trace = {
        id: randomUUID(), threadKey, msgKey, customerName, mode, createdAt: now,
        steps: [
          { stage: 'received', kind: inputWasAudio ? 'audio' : imageBase64 || imageFailed || readVisualDescription(messageText) ? 'image' : 'text', messageKey: msgKey,
            input: String(body?.source || mode).slice(0, 80), output: rawMessageText.slice(0, 800), status: 'ok', reason: '', provider: 'whatsapp', elapsedMs: 0, at: now },
          ...clientTraceSteps,
          { stage: 'reply_handoff', kind: 'text', input: `steps=${clientTraceSteps.length}`, output: messageText.slice(0, 800),
            status: 'ok', reason: '', provider: 'server', elapsedMs: 0, at: now },
        ],
      };
      eventsState.mediaTraces.unshift(trace);
      eventsState.mediaTraces = eventsState.mediaTraces.slice(0, 100);
      if (jobKey) await atomicWriteJson(eventsPath, eventsState);
      const orders = Array.isArray(ordersRaw) ? [...ordersRaw] : [];

      if (
        Number.isFinite(Number(body?.customerClicksCount)) &&
        Number(body.customerClicksCount) > eventsState.traffic.productClicks
      ) {
        eventsState.traffic.productClicks = Math.round(Number(body.customerClicksCount));
      }

      const isSelfChatTestFlag = Boolean(body?.isSelfChat === true || isSelfChatTest);
      const matchedPausedKey = findPausedThreadKey(eventsState.pausedThreads, {
        threadKey,
        digits,
        customerJid,
        customerName,
      });
      let isThreadPausedForHuman = Boolean(matchedPausedKey);
      if (isSelfChatTestFlag && isThreadPausedForHuman) {
        // Nunca prende o próprio chat de teste do lojista ("Meu numero:") entre sessões de teste
        if (matchedPausedKey) delete eventsState.pausedThreads[matchedPausedKey];
        delete eventsState.pausedThreads[threadKey];
        if (eventsState.pausedThreads['wv:meu-numero']) {
          delete eventsState.pausedThreads['wv:meu-numero'];
        }
        isThreadPausedForHuman = false;
      }

      // Log incoming customer message first
      const customerMsgRecord = {
        id: randomUUID(),
        sender: 'customer',
        customerName,
        customerPhone: digits,
        customerJid,
        threadKey,
        isSelfChat: isSelfChatTestFlag,
        text: messageText,
        ...(imageBase64 ? { hasImage: true } : {}),
        ...((imageBase64 || imageFailed || inputWasAudio || audioFailed)
          ? { mediaInput: {
              imageCount: imageBase64List.length || Number(Boolean(imageBase64)),
              imageFailed,
              inputWasAudio,
              audioFailed,
              ...(audioFailureReason ? { audioFailureReason } : {}),
            } }
          : {}),
        mode,
        createdAt: now,
      };

      if (isThreadPausedForHuman) {
        trace.steps.push({ stage: 'reply_suppressed', kind: 'text', input: messageText.slice(0, 800), output: '', status: 'ok', reason: 'human_paused', provider: 'server', elapsedMs: 0, at: now });
        const products = normalizeCatalogProducts(profile, publishedDiskSkus);
        const classification = classifyWhatsappMessage({
          messageText,
          products,
          brainConfig: brain,
          source: body?.source || mode,
          customerName,
          audioFailed,
        });
        customerMsgRecord.intent = classification.intent;
        eventsState.simulatorMessages = [...eventsState.simulatorMessages, customerMsgRecord].slice(-120);
        const activePausedKey = matchedPausedKey || threadKey;
        const existingPaused = eventsState.pausedThreads[activePausedKey];
        if (existingPaused && typeof existingPaused === 'object') {
          eventsState.pausedThreads[activePausedKey] = {
            ...existingPaused,
            customerName: customerName || existingPaused.customerName,
            customerPhone: digits || existingPaused.customerPhone || '',
            customerJid: customerJid || existingPaused.customerJid || '',
            lastMessage: messageText.slice(0, 220),
            updatedAt: now,
          };
        }
        eventsState.updatedAt = now;
        await atomicWriteJson(eventsPath, eventsState);

        const existingAlert = sortNotifications(eventsState.notifications).find(
          (n) => (n.customerPhone === digits || n.customerJid === customerJid) && n.level === 'HUMAN_ESCALATION' && !n.resolved,
        );
        const existingQueue = sortQueueItems(eventsState.queueItems).find(
          (q) => (q.customerPhone === digits || q.customerJid === customerJid) && q.pausedForHuman && q.status !== 'resolved',
        );
        const d1Funnel = computeD1FunnelMetrics({ storeMetrics, eventsState, orders });

        return {
          ok: true,
          intent: classification.intent,
          classification,
          notification: existingAlert || null,
          queueItem: existingQueue || null,
          orderCreated: null,
          replyText: '',
          modelUsed: 'human_paused',
          usedFallback: false,
          pausedForHuman: true,
          autoReplySuppressed: true,
          traceId: trace.id,
          d1Funnel,
        };
      }

      const preProducts = normalizeCatalogProducts(profile, publishedDiskSkus);
      const preClassification = classifyWhatsappMessage({
        messageText,
        products: preProducts,
        brainConfig: brain,
        source: body?.source || mode,
        customerName,
        audioFailed,
      });
      const ownerSafePhone = sanitizePhoneDigits(brain.safeTestPhone || profile?.whatsapp?.phoneE164 || '');
      const isSafeTestAllowedSender = Boolean(
        isSelfChatTest ||
          (ownerSafePhone && digits && digits === ownerSafePhone),
      );
      const safeTestModeSuppressed = Boolean(
        mode === 'live_whatsapp' &&
          brain.safeTestMode === true &&
          !isSafeTestAllowedSender &&
          preClassification.intent !== 'HUMAN_ESCALATION',
      );
      const antiBanBurst =
        mode === 'live_whatsapp' && !isSelfChatTest && preClassification.intent !== 'HUMAN_ESCALATION'
          ? checkAntiBanRateLimit(directory, threadKey, brain.antiBan)
          : { allowed: true, cooldownSeconds: 0 };
      const antiBanSuppressed = !antiBanBurst.allowed;

      const autonomySuggestionOnly = Boolean(
        mode === 'live_whatsapp' &&
          !isSelfChatTest &&
          brain.autonomyMode === 'sugestao' &&
          preClassification.intent !== 'HUMAN_ESCALATION',
      );
      const shouldSuppressLiveAutoReply = Boolean(
        (mode === 'live_whatsapp' &&
          !isSelfChatTest &&
          (brain.enabled === false || botConfig?.botAtivo === false || botConfig?.botManualmentePausado === true) &&
          preClassification.intent !== 'HUMAN_ESCALATION') ||
          (mode === 'live_whatsapp' && isSelfChatTest && botConfig?.botManualmentePausado === true) ||
          safeTestModeSuppressed ||
          antiBanSuppressed ||
          autonomySuggestionOnly,
      );

      const customTemplates = await loadCustomQuickReplies(directory, readJsonFile, atomicWriteJson);
      const isMockedFetch = fetchImpl && fetchImpl !== fetch;
      let creditDebitResult = null;
      const reserveModelCredit = async () => {
        if (isMockedFetch) return;
        creditDebitResult = await debitCredits({
          user, directory, action: 'glm_whatsapp', amount: CREDIT_ACTION_COSTS.glm_whatsapp,
          metadata: { customerName, phase: 'reserve', ...(jobKey ? { referenceId: `wa:${createHash('sha256').update(jobKey).digest('hex').slice(0, 32)}` } : {}) }, readJsonFile, atomicWriteJson,
        });
        if (!creditDebitResult.ok) throw new ApiError(402, creditDebitResult.message || 'Créditos insuficientes para consultar a IA.');
      };

      let aiOutcome;
      try {
        aiOutcome = shouldSuppressLiveAutoReply && !autonomySuggestionOnly
          ? {
              classification: preClassification,
              replyText: '',
              mediaItems: [],
              modelUsed: safeTestModeSuppressed
                ? 'suppressed_safe_test_mode'
                : antiBanSuppressed
                  ? 'suppressed_anti_ban_cooldown'
                  : autonomySuggestionOnly
                    ? 'suppressed_suggestion_only'
                    : 'suppressed_paused',
              usedFallback: false,
              hallucinationBlocked: false,
              fallbackLevel: 0,
              readDelayMs: 0,
              typingTimeMs: 0,
              serverElapsedMs: 0,
              targetTotalMs: 0,
              isOffHours: false,
            }
          : await classifyAndRespondWithLocalAi({
              messageText,
              imageBase64,
              imageBase64List,
              imageFailed,
              audioFailed,
              customerName,
              customerPhone: digits,
              customerJid,
              threadKey,
              isSelfChat: isSelfChatTestFlag,
              threadMemory: eventsState.threadMemory?.[threadKey] || null,
              historyMessages: eventsState.simulatorMessages.filter((entry) => entry?.threadKey === threadKey),
              profile,
              diskSkus: publishedDiskSkus,
              brainConfig: brain,
              ragDocuments: diskDocs,
              customTemplates,
              publication: activePublication,
              botConfig,
              source: body?.source || mode,
              ollamaUrl,
              fetchImpl,
              beforeModel: reserveModelCredit,
              timeoutMs,
              skipOllama,
              skipGlm,
              nowDate: body?.mockNowIso ? new Date(body.mockNowIso) : new Date(),
            });
      } catch (err) {
        trace.steps.push({ stage: 'reply_failed', kind: 'text', input: messageText.slice(0, 800), output: '', status: 'error', reason: String(err?.message || 'reply_error').slice(0, 120), provider: 'server', elapsedMs: 0, at: new Date().toISOString() });
        eventsState.updatedAt = new Date().toISOString();
        await atomicWriteJson(eventsPath, eventsState).catch(() => null);
        if (creditDebitResult?.ok && creditDebitResult.debited > 0) {
          await refundCredits({
            user,
            directory,
            action: 'glm_whatsapp',
            amount: creditDebitResult.debited,
            metadata: {
              reason: 'glm_error_refund',
              referenceId: creditDebitResult.entry?.id,
            },
            readJsonFile,
            atomicWriteJson,
          }).catch(() => null);
        }
        throw err;
      }

      const { classification } = aiOutcome;
      const catalogForAudit = normalizeCatalogProducts(profile, publishedDiskSkus);
      const serviceInOrder = classification.intent === 'PURCHASE_ORDER' &&
        (classification.itemsDetected || []).some((item) => {
          const product = catalogForAudit.find((candidate) => candidate.id === item.productId || candidate.sku === item.sku);
          const facts = catalogItemFacts(product, profile);
          return facts.isService || !facts.hasConfirmedPrice;
        });
      if (serviceInOrder || (classification.intent === 'PURCHASE_ORDER' && profile?.business?.businessModel === 'servicos' && !(classification.itemsDetected || []).length)) {
        const firstItem = classification.itemsDetected?.[0];
        const product = catalogForAudit.find((candidate) => candidate.id === firstItem?.productId || candidate.sku === firstItem?.sku);
        classification.intent = product && catalogItemFacts(product, profile).isService ? 'SERVICE_BOOKING' : 'PRODUCT_QUESTION';
        classification.isD1Purchase = false;
        classification.totalCents = 0;
        aiOutcome.modelUsed = 'catalog-integrity-guard';
        aiOutcome.usedFallback = true;
      }
      if (aiOutcome.replyText) {
        const financialAudit = verifyFinancialOutput(aiOutcome.replyText, { products: catalogForAudit, classification, profile });
        if (!financialAudit.valid) {
          aiOutcome.replyText = 'Não tenho um valor confirmado para essa informação. Posso pedir à equipe os detalhes corretos?';
          aiOutcome.replyParts = [aiOutcome.replyText];
          aiOutcome.modelUsed = 'catalog-integrity-guard';
          aiOutcome.usedFallback = true;
          aiOutcome.hallucinationBlocked = true;
        }
      }
      if (
        aiOutcome.replyText &&
        brain?.escalateOnOutOfCatalogDoubt !== false &&
        classification.intent !== 'HUMAN_ESCALATION' &&
        classification.intent !== 'PURCHASE_ORDER' &&
        classification.intent !== 'SERVICE_BOOKING'
      ) {
        const unavailableMatch = detectUnavailableOrHandoffReply(aiOutcome.replyText);
        if (unavailableMatch) {
          classification.intent = 'HUMAN_ESCALATION';
          classification.requiresHuman = true;
          classification.escalationReason = unavailableMatch.escalationReason;
          classification.isD1Purchase = false;
          classification.matchedKeywords = Array.from(
            new Set([...(classification.matchedKeywords || []), unavailableMatch.matchedKeyword]),
          );
        }
      }

      if (
        creditDebitResult?.ok &&
        creditDebitResult.debited > 0 &&
        (shouldSuppressLiveAutoReply || aiOutcome.usedQuickReply || !aiOutcome.replyText || aiOutcome.usedFallback || !['contextual_model', 'vision_model'].includes(aiOutcome.decisionReason))
      ) {
        const refundRes = await refundCredits({
          user,
          directory,
          action: 'glm_whatsapp',
          amount: creditDebitResult.debited,
          metadata: {
            reason: aiOutcome.usedFallback
              ? 'glm_fallback_no_charge'
              : aiOutcome.usedQuickReply
                ? 'quick_reply_no_charge'
                : 'reply_suppressed_no_charge',
            referenceId: creditDebitResult.entry?.id,
          },
          readJsonFile,
          atomicWriteJson,
        }).catch(() => null);
        if (refundRes?.ok) {
          creditDebitResult = {
            ...creditDebitResult,
            debited: 0,
            refunded: refundRes.refunded,
            balanceAfter: refundRes.balanceAfter,
          };
        }
      }

      if (mode === 'live_whatsapp' && !shouldSuppressLiveAutoReply && aiOutcome.replyText) {
        recordAntiBanReply(directory, threadKey);
      }

      const finalReplyText = shouldSuppressLiveAutoReply ? '' : aiOutcome.replyText;
      const finalMediaItems = shouldSuppressLiveAutoReply ? [] : aiOutcome.mediaItems || [];
      customerMsgRecord.intent = classification.intent;

      let orderCreated = null;
      let notification = null;
      let queueItem = null;
      let pausedForHuman = false;

      if (classification.intent === 'SERVICE_BOOKING') {
        const serviceName = String(classification.itemsDetected?.[0]?.name || 'Serviço').trim();
        const eventId = `evt-${randomUUID()}`;
        notification = {
          id: eventId,
          eventId,
          level: 'SERVICE_BOOKING',
          intent: 'SERVICE_BOOKING',
          colorHex: '#3B82F6',
          title: 'NOVO PEDIDO DE AGENDAMENTO',
          message: `${customerName} quer agendar ${serviceName}. Confirme dia, horário e escopo.`,
          customerName,
          customerPhone: digits,
          customerJid,
          totalCents: 0,
          sourceComponent: 'Painel de Agendamento',
          mode,
          acknowledged: false,
          resolved: false,
          createdAt: now,
          acknowledgedAt: null,
        };
        queueItem = {
          id: `queue-${randomUUID()}`,
          eventId,
          intent: 'SERVICE_BOOKING',
          priority: 2,
          colorHex: '#3B82F6',
          customerName,
          customerPhone: digits,
          customerJid,
          messageText,
          replyText: finalReplyText,
          whatsappPurchaseConfirmed: false,
          pausedForHuman: false,
          pinnedHumanHandoff: false,
          itemsDetected: classification.itemsDetected,
          totalCents: 0,
          sourceComponent: 'Painel de Agendamento',
          mode,
          status: 'pending',
          createdAt: now,
          updatedAt: now,
        };
        eventsState.notifications = [notification, ...eventsState.notifications].slice(0, 100);
        eventsState.queueItems = [queueItem, ...eventsState.queueItems].slice(0, 100);
      } else if (classification.intent === 'PURCHASE_ORDER') {
        const deliveryEnabled = profile?.delivery?.deliveryEnabled !== false;
        const shippingCents = deliveryEnabled
          ? Math.max(0, Number(profile?.shipping?.fixedFeeCents ?? profile?.delivery?.defaultFeeCents) || 0)
          : 0;
        const verifiedItems = (classification.itemsDetected || []).map((item) => ({
          sku: item.sku || 'ITEM',
          name: item.name,
          variation: item.variation || 'Padrão',
          quantity: item.quantity,
          unitPriceCents: item.unitPriceCents,
          lineTotalCents: item.lineTotalCents,
        }));
        const subtotalCents = verifiedItems.reduce((sum, i) => sum + i.lineTotalCents, 0);
        const pixDiscountPct = Math.max(
          0,
          Math.min(
            90,
            Number(profile?.payment?.pixDiscountPercent ?? profile?.delivery?.pixDiscountPct) || 0,
          ),
        );
        const wantsPix = /\bpix\b/i.test(messageText);
        const discountCents = wantsPix && pixDiscountPct > 0 ? Math.round((subtotalCents * pixDiscountPct) / 100) : 0;
        const totalCents = Math.max(0, subtotalCents - discountCents) + (verifiedItems.length > 0 ? shippingCents : 0);
        const orderRef =
          classification.orderRef || `CG-${randomUUID().slice(0, 4).toUpperCase()}`;

        orderCreated = {
          id: randomUUID(),
          order_ref: orderRef,
          customer_jid: customerJid,
          customer_name: customerName,
          items: verifiedItems,
          subtotal_cents: subtotalCents,
          discount_cents: discountCents,
          shipping_cents: verifiedItems.length > 0 ? shippingCents : 0,
          total_cents: totalCents,
          payment_method: wantsPix ? 'pix' : 'pendente',
          delivery_address: {},
          status: 'aguardando_pagamento',
          channel: 'whatsapp',
          source_channel: 'whatsapp_purchase_message',
          whatsapp_purchase_confirmed: true,
          isSimulation: mode !== 'live_whatsapp',
          mode,
          source_revision: Number(current?.revision || 0),
          created_at: now,
          updated_at: now,
        };

        // C25: Baixa real de estoque nos SKUs quando pedido WhatsApp real fechar itens
        if (mode === 'live_whatsapp' && verifiedItems.length > 0 && Array.isArray(profile?.catalog?.products)) {
          let stockChanged = false;
          const nextProducts = profile.catalog.products.map((prod) => {
            if (!prod) return prod;
            const boughtQty = verifiedItems
              .filter((vi) => vi.sku === prod.sku || normalizeForMatch(vi.name) === normalizeForMatch(prod.name))
              .reduce((acc, vi) => acc + Math.max(1, Number(vi.quantity || 1)), 0);
            if (boughtQty <= 0) return prod;
            stockChanged = true;
            const nextStock = Math.max(0, Number(prod.stock ?? 10) - boughtQty);
            return {
              ...prod,
              stock: nextStock,
              autoPausedOutOfStock: nextStock <= 0 ? true : prod.autoPausedOutOfStock,
            };
          });
          if (stockChanged && typeof saveProfileState === 'function') {
            await saveProfileState(
              user,
              directory,
              Number(current?.revision || 0),
              { ...profile, catalog: { ...profile.catalog, products: nextProducts } },
              { preserveRevision: true },
            ).catch(() => {});
          }
        }

        const { orders: persistedOrders } = await mutateOrders(
          directory,
          { readJsonFile, atomicWriteJson },
          (latestOrders) => {
            const filtered = latestOrders.filter((o) => o?.order_ref !== orderCreated.order_ref);
            return { orders: [orderCreated, ...filtered].slice(0, 200) };
          },
        );
        orders.splice(0, orders.length, ...persistedOrders);

        eventsState.traffic.whatsappPurchaseMessages += 1;

        const eventId = `evt-${randomUUID()}`;
        const itemsPreview =
          verifiedItems.length > 0
            ? verifiedItems.map((i) => `${i.quantity}x ${i.name}`).join(', ')
            : messageText.slice(0, 90);

        notification = {
          id: eventId,
          eventId,
          level: 'PURCHASE_MESSAGE_ARRIVED',
          intent: 'PURCHASE_ORDER',
          colorHex: '#10B981',
          title: 'NOVA COMPRA NO WHATSAPP — D1',
          message: `${customerName} enviou pedido (${itemsPreview}) — ${formatBRL(totalCents)}`,
          customerName,
          customerPhone: digits,
          customerJid,
          orderRef: orderCreated.order_ref,
          totalCents,
          sourceComponent: classification.sourceComponent || 'Sacola da Vitrine',
          mode,
          acknowledged: false,
          resolved: false,
          createdAt: now,
          acknowledgedAt: null,
        };

        queueItem = {
          id: `queue-${randomUUID()}`,
          eventId,
          intent: 'PURCHASE_ORDER',
          priority: 2,
          colorHex: '#10B981',
          customerName,
          customerPhone: digits,
          customerJid,
          messageText,
          replyText: finalReplyText,
          orderRef: orderCreated.order_ref,
          orderStatus: orderCreated.status,
          whatsappPurchaseConfirmed: true,
          pausedForHuman: false,
          pinnedHumanHandoff: false,
          itemsDetected: classification.itemsDetected,
          totalCents,
          sourceComponent: classification.sourceComponent || 'Sacola da Vitrine',
          mode,
          status: 'pending',
          createdAt: now,
          updatedAt: now,
        };

        eventsState.notifications = [notification, ...eventsState.notifications].slice(0, 100);
        eventsState.queueItems = [queueItem, ...eventsState.queueItems].slice(0, 100);
      } else if (classification.intent === 'HUMAN_ESCALATION') {
        pausedForHuman = !isSelfChatTest;
        if (!isSelfChatTest) {
          eventsState.pausedThreads[threadKey] = {
            customerName,
            customerPhone: digits,
            customerJid,
            reason: classification.escalationReason || 'Solicitação de atendimento humano',
            lastMessage: messageText.slice(0, 220),
            pausedAt: now,
            updatedAt: now,
            assumedByHuman: false,
            assumedAt: null,
          };
        }

        const eventId = `evt-${randomUUID()}`;
        notification = {
          id: eventId,
          eventId,
          level: 'HUMAN_ESCALATION',
          intent: 'HUMAN_ESCALATION',
          colorHex: '#FF2E54',
          title: 'PRECISA DE HUMANO AGORA',
          message: `URGENTE: ${customerName} — ${classification.escalationReason || messageText.slice(0, 90)}`,
          customerName,
          customerPhone: digits,
          customerJid,
          totalCents: 0,
          sourceComponent: classification.sourceComponent || 'WhatsApp Direto',
          mode,
          acknowledged: false,
          resolved: false,
          createdAt: now,
          acknowledgedAt: null,
        };

        queueItem = {
          id: `queue-${randomUUID()}`,
          eventId,
          intent: 'HUMAN_ESCALATION',
          priority: 1,
          colorHex: '#FF2E54',
          customerName,
          customerPhone: digits,
          customerJid,
          messageText,
          replyText: finalReplyText,
          escalationReason: classification.escalationReason || 'Solicitação de atendimento humano',
          whatsappPurchaseConfirmed: false,
          pausedForHuman: true,
          pinnedHumanHandoff: true,
          itemsDetected: classification.itemsDetected || [],
          totalCents: 0,
          sourceComponent: classification.sourceComponent || 'WhatsApp Direto',
          mode,
          status: 'pending',
          createdAt: now,
          updatedAt: now,
        };

        eventsState.notifications = [notification, ...eventsState.notifications].slice(0, 100);
        eventsState.queueItems = [queueItem, ...eventsState.queueItems].slice(0, 100);
      } else if (shouldSuppressLiveAutoReply) {
        const eventId = `evt-${randomUUID()}`;
        notification = {
          id: eventId,
          eventId,
          level: 'NEW_MESSAGE_WAITING',
          intent: classification.intent,
          colorHex: '#F59E0B',
          title: 'NOVA MENSAGEM AGUARDANDO',
          message: `${customerName}: ${messageText.slice(0, 90)}`,
          customerName,
          customerPhone: digits,
          customerJid,
          totalCents: 0,
          sourceComponent: classification.sourceComponent || 'WhatsApp Direto',
          mode,
          acknowledged: false,
          resolved: false,
          createdAt: now,
          acknowledgedAt: null,
        };
        eventsState.notifications = [notification, ...eventsState.notifications].slice(0, 100);
      }

      const newMessages = [customerMsgRecord];
      trace.steps.push({ stage: 'reply_draft', kind: 'text', input: messageText.slice(0, 800), output: finalReplyText.slice(0, 800),
        status: finalReplyText || shouldSuppressLiveAutoReply ? 'ok' : 'error', reason: String(aiOutcome.decisionReason || '').slice(0, 120),
        provider: String(aiOutcome.modelUsed || '').slice(0, 80), elapsedMs: Number(aiOutcome.serverElapsedMs || 0), at: new Date().toISOString() });
      if (finalReplyText) {
        newMessages.push({
          id: randomUUID(),
          sender: 'sofia',
          customerName,
          customerPhone: digits,
          customerJid,
          threadKey,
          text: finalReplyText,
          intent: classification.intent,
          mode,
          modelUsed: aiOutcome.modelUsed,
          decisionReason: aiOutcome.decisionReason || null,
          usedFallback: aiOutcome.usedFallback,
          fallbackLevel: aiOutcome.fallbackLevel,
          serverElapsedMs: aiOutcome.serverElapsedMs,
          orderRef: orderCreated?.order_ref,
          createdAt: new Date().toISOString(),
        });
      }

      const prevRuntime = eventsState.runtimeVisualizer || emptyRuntimeVisualizer();
      const recentEvents = Array.isArray(prevRuntime.recentEvents) ? [...prevRuntime.recentEvents] : [];
      recentEvents.unshift({
        id: randomUUID(),
        chatTitle: customerName,
        phase: pausedForHuman ? 'paused_human' : shouldSuppressLiveAutoReply ? 'idle' : 'typing',
        summary: finalReplyText ? finalReplyText.slice(0, 140) : messageText.slice(0, 140),
        mediaCount: finalMediaItems.length,
        createdAt: now,
      });
      eventsState.runtimeVisualizer = normalizeRuntimeVisualizer({
        ...prevRuntime,
        phase: pausedForHuman ? 'paused_human' : finalReplyText ? 'typing' : prevRuntime.phase,
        chatTitle: customerName,
        draftText: finalReplyText || prevRuntime.draftText,
        typedChars: 0,
        totalChars: finalReplyText.length,
        lastModelUsed: aiOutcome.modelUsed,
        lastMediaCount: finalMediaItems.length,
        recentEvents: recentEvents.slice(0, 20),
        updatedAt: now,
      });
      const existingMem = eventsState.threadMemory?.[threadKey] || {};
      const explicitItem = resolveItem(rawMessageText, normalizeCatalogProducts(profile, publishedDiskSkus));
      const newSkus = (classification.itemsDetected || []).map((it) => it.name || it.sku).filter(Boolean);
      const mergedSkus = Array.from(new Set([...newSkus, ...(existingMem.discussedSkus || [])])).slice(0, 6);
      eventsState.threadMemory = {
        ...(eventsState.threadMemory || {}),
        [threadKey]: {
          customerName: sanitizeCustomerDisplayName(customerName, false) || existingMem.customerName || '',
          customerPhone: digits || existingMem.customerPhone || '',
          lastIntent: classification.intent,
          discussedSkus: mergedSkus,
          lastItem: explicitItem ? { sku: explicitItem.sku, name: explicitItem.name, at: now } : existingMem.lastItem || null,
          lastQuestion: messageText.slice(0, 140),
          lastReply: finalReplyText.slice(0, 140),
          lastVisual: readVisualDescription(rawMessageText)
            ? { description: readVisualDescription(rawMessageText).slice(0, 800), at: now }
            : existingMem.lastVisual || null,
          turnCount: Number(existingMem.turnCount || 0) + 1,
          updatedAt: now,
        },
      };
      {
        const tu = aiOutcome.tokenUsage || {};
        const totalTok = Math.max(0, Number(tu.totalTokens || 0));
        const isAiCall = totalTok > 0;
        const prevTel = eventsState.tokenTelemetry || emptyEventsState().tokenTelemetry;
        const callEntry = {
          at: now,
          customerName,
          intent: classification.intent,
          modelUsed: aiOutcome.modelUsed || 'store-facts',
          strategy: tu.strategy || aiOutcome.decisionReason || 'local',
          promptTokens: Math.max(0, Number(tu.promptTokens || 0)),
          cacheHitTokens: Math.max(0, Number(tu.cacheHitTokens || 0)),
          cacheMissTokens: Math.max(0, Number(tu.cacheMissTokens || 0)),
          completionTokens: Math.max(0, Number(tu.completionTokens || 0)),
          totalTokens: totalTok,
          estimatedCostUsd: isAiCall ? Math.max(0, Number(tu.estimatedCostUsd || 0)) : 0,
          serverElapsedMs: Math.max(0, Number(aiOutcome.serverElapsedMs || 0)),
          messagePreview: String(messageText || '').slice(0, 72),
        };
        eventsState.tokenTelemetry = {
          calls: Number(prevTel.calls || 0) + (isAiCall ? 1 : 0),
          zeroTokenReplies: Number(prevTel.zeroTokenReplies || 0) + (isAiCall ? 0 : 1),
          promptTokens: Number(prevTel.promptTokens || 0) + callEntry.promptTokens,
          cacheHitTokens: Number(prevTel.cacheHitTokens || 0) + callEntry.cacheHitTokens,
          cacheMissTokens: Number(prevTel.cacheMissTokens || 0) + callEntry.cacheMissTokens,
          completionTokens: Number(prevTel.completionTokens || 0) + callEntry.completionTokens,
          totalTokens: Number(prevTel.totalTokens || 0) + callEntry.totalTokens,
          totalCostUsd: Number((Number(prevTel.totalCostUsd || 0) + callEntry.estimatedCostUsd).toFixed(6)),
          lastUsage: isAiCall ? { ...tu, at: now, modelUsed: callEntry.modelUsed } : prevTel.lastUsage || null,
          recentCalls: [callEntry, ...(Array.isArray(prevTel.recentCalls) ? prevTel.recentCalls : [])].slice(0, 30),
        };
      }
      eventsState.simulatorMessages = [...eventsState.simulatorMessages, ...newMessages].slice(-300);
      eventsState.updatedAt = now;
      const d1Funnel = computeD1FunnelMetrics({ storeMetrics, eventsState, orders });

      const suppressionReason = shouldSuppressLiveAutoReply
        ? safeTestModeSuppressed
          ? 'safe_test_mode_third_party'
          : antiBanSuppressed
            ? 'anti_ban_cooldown'
            : autonomySuggestionOnly
              ? 'autonomy_suggestion_only'
              : botConfig?.botManualmentePausado === true
                ? 'bot_manual_pause'
                : botConfig?.botAtivo === false
                  ? 'bot_inactive'
                  : 'brain_disabled'
        : undefined;

      let replyAudio = null;
      if (
        !shouldSuppressLiveAutoReply &&
        finalReplyText &&
        (replyWithAudio || (inputWasAudio && brain.replyAudioOnVoice !== false))
      ) {
        const ttsOut = await synthesizeWhatsappReplyAudio({
          text: finalReplyText,
          fetchImpl,
        }).catch(() => null);
        if (ttsOut?.ok && ttsOut.audioBase64) {
          replyAudio = {
            audioBase64: ttsOut.audioBase64,
            mimeType: ttsOut.mimeType || 'audio/wav',
            provider: ttsOut.provider || 'tts',
          };
        }
      }

      const creditsCharged = creditDebitResult?.debited || 0;
      const responsePayload = {
        ok: true,
        intent: classification.intent,
        classification,
        notification,
        queueItem,
        orderCreated,
        replyText: finalReplyText,
        traceId: trace.id,
        ...(replyAudio
          ? {
              replyAudioBase64: replyAudio.audioBase64,
              replyAudioMime: replyAudio.mimeType,
              replyAudioProvider: replyAudio.provider,
            }
          : {}),
        suggestedReplyText: autonomySuggestionOnly ? aiOutcome.replyText : undefined,
        autonomyMode: brain.autonomyMode,
        replyParts: aiOutcome.replyParts || splitReplyIntoBubbles(finalReplyText, finalMediaItems),
        mediaItems: finalMediaItems,
        autoReplySuppressed: shouldSuppressLiveAutoReply,
        suppressionReason,
        cooldownSeconds: antiBanSuppressed ? antiBanBurst.cooldownSeconds : 0,
        creditsCharged,
        modelUsed: aiOutcome.modelUsed,
        decisionReason: aiOutcome.decisionReason || null,
        usedFallback: aiOutcome.usedFallback,
        hallucinationBlocked: aiOutcome.hallucinationBlocked,
        securityBlocked: Boolean(aiOutcome.securityBlocked),
        fallbackLevel: aiOutcome.fallbackLevel,
        readDelayMs: aiOutcome.readDelayMs,
        typingTimeMs: aiOutcome.typingTimeMs,
        serverElapsedMs: aiOutcome.serverElapsedMs,
        targetTotalMs: aiOutcome.targetTotalMs || 12000,
        isOffHours: aiOutcome.isOffHours,
        pausedForHuman,
        d1Funnel,
        tokenUsage: aiOutcome.tokenUsage || null,
        threadMemory: eventsState.threadMemory?.[threadKey] || null,
        ...(creditDebitResult
          ? {
              debited: creditDebitResult.debited,
              balanceAfter: creditDebitResult.balanceAfter,
              debitReferenceId: creditDebitResult.entry?.id || null,
            }
          : {}),
      };
      if (jobKey) {
        const cachedResponse = {
          ok: true, replyText: responsePayload.replyText, replyParts: responsePayload.replyParts,
          mediaItems: (responsePayload.mediaItems || []).filter((item) => !/^data:/i.test(String(item?.url || ''))),
          traceId: responsePayload.traceId, modelUsed: responsePayload.modelUsed,
          autoReplySuppressed: responsePayload.autoReplySuppressed,
          suppressionReason: responsePayload.suppressionReason,
          cooldownSeconds: responsePayload.cooldownSeconds,
          pausedForHuman: responsePayload.pausedForHuman,
          creditsCharged: responsePayload.creditsCharged,
          debited: responsePayload.debited, balanceAfter: responsePayload.balanceAfter,
          debitReferenceId: responsePayload.debitReferenceId,
        };
        transitionMessageJob(eventsState.messageJobs, jobKey,
          finalReplyText && !shouldSuppressLiveAutoReply ? 'resposta_pronta' : 'encerrada_sem_resposta', {
            threadKey, msgKey, traceId: trace.id,
            response: cachedResponse,
            customerName, customerPhone: digits, isSelfChat: isSelfChatTestFlag,
            chatTitle: rawCustomerName, messageText: rawMessageText,
            audioFailed, imageFailed, inputWasAudio,
            msgKeys: (Array.isArray(body?.msgKeys) ? body.msgKeys : [msgKey]).map((key) => String(key || '').slice(0, 180)).filter(Boolean),
          });
        pruneMessageJobs(eventsState.messageJobs);
      }
      await atomicWriteJson(eventsPath, eventsState);
      return responsePayload;
    });

    if (result?.__httpStatus === 402) {
      const { __httpStatus, ...payload402 } = result;
      send(res, 402, payload402);
      return true;
    }

    console.log(
      `[WPP reply] mode=${mode} customer=${customerName} model=${result.modelUsed} reason=${result.decisionReason} intent=${result.intent} elapsedMs=${result.serverElapsedMs ?? 0} suppressed=${Boolean(result.autoReplySuppressed)}`,
    );
    send(res, 200, result);
    return true;
  }

  return false;
}
