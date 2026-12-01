import { useEffect, useRef, useState } from 'react';
import { authenticatedFetch } from '@/services/supabase-client';
import {
  playSharedHumanEscalationAlert,
  playSharedOrderChime,
} from '@/utils/audio-alerts';
import {
  createBurstDebounceAccumulator,
  type BurstDebounceItem,
} from '../../shared/sofia/debounce-accumulator.mjs';
import { makeTraceStep, type MediaTraceStep } from './whatsapp-media/make-trace-step';

export { createBurstDebounceAccumulator, type BurstDebounceItem };

export interface DesktopHealthSnapshot {
  trayActive: boolean;
  webviewConnected: boolean;
  lastPollMs: number;
  appVersion: string;
  soundEnabled: boolean;
}

export interface ManualHumanReplyEvent {
  action?: string;
  customerKey?: string;
  customerName?: string;
  chatTitle?: string;
  chatPhone?: string;
  snippet?: string;
  msgKey?: string;
  ts?: number;
}

export interface DesktopWhatsappBridge {
  isDesktop?: boolean;
  openWhatsAppExternal?: () => Promise<unknown>;
  readWhatsAppIdentity?: () => Promise<{
    connected?: boolean;
    loggedIn?: boolean;
    phoneE164?: string;
    source?: string;
  }>;
  pollWhatsAppInbox?: () => Promise<{
    loggedIn?: boolean;
    connected?: boolean;
    phoneE164?: string;
    action?: string;
    customerKey?: string;
    customerName?: string;
    snippet?: string;
    chatTitle?: string;
    chatPhone?: string;
    isSelfChat?: boolean;
    msgKey?: string;
    msgKeys?: string[];
    text?: string;
    hasAudio?: boolean;
    hasImage?: boolean;
    imgMsgKey?: string;
    items?: Array<{
      kind: 'text' | 'audio' | 'image' | 'text_image' | 'document' | 'video' | 'sticker';
      hasAudio?: boolean;
      hasImage?: boolean;
      imgMsgKey?: string;
      durationHint?: string;
      durationSeconds?: number;
      text?: string;
      msgKey: string;
      prePlain?: string;
    }>;
    selectorHealth?: 'ok' | 'degraded';
    missingSelector?: string;
    error?: string;
  }>;
  settleWhatsAppMessage?: (payload: { msgKeys: string[]; terminal: boolean }) => Promise<{ ok?: boolean }>;
  extractWhatsAppAudio?: (payload: { msgKey?: string }) => Promise<{
    ok?: boolean;
    audioBase64?: string;
    mimeType?: string;
    sizeBytes?: number;
    durationSeconds?: number;
    reason?: string;
  }>;
  extractWhatsAppImage?: (payload: { msgKey?: string }) => Promise<{
    ok?: boolean;
    imageBase64?: string;
    mimeType?: string;
    width?: number;
    height?: number;
    sizeBytes?: number;
    reason?: string;
    debug?: string;
  }>;
  transcribeLocalAudio?: (payload: {
    audioBase64?: string;
    mimeType?: string;
    durationSeconds?: number;
  }) => Promise<{ ok?: boolean; transcript?: string; reason?: string; provider?: string }>;
  describeLocalImage?: (payload: {
    imageBase64?: string;
    question?: string;
  }) => Promise<{ ok?: boolean; description?: string; reason?: string; model?: string }>;
  repairWhatsAppWebview?: () => Promise<{ ok?: boolean; preservedSession?: boolean; reason?: string }>;
  sendWhatsAppReply?: (payload: {
    chatTitle?: string;
    text: string;
    replyParts?: string[];
    mediaItems?: Array<{ url: string; caption?: string; productName?: string }>;
    replyAudioBase64?: string;
    replyAudioMime?: string;
    typingDurationMs?: number;
    fastReply?: boolean;
    replyJobId?: string;
  }) => Promise<{ ok?: boolean; uncertain?: boolean; method?: string; mediaSentCount?: number; error?: string }>;
  logoutWhatsAppWebview?: () => Promise<{ ok?: boolean }>;
  showWindow?: (tab?: string) => Promise<{ ok?: boolean }>;
  quitApp?: () => Promise<{ ok?: boolean }>;
  notifyDesktop?: (payload: { title: string; body: string }) => Promise<{ ok?: boolean }>;
  setTrayStatus?: (payload: {
    active?: boolean;
    phase?: string;
    summary?: string;
    repliedCount?: number;
    soundEnabled?: boolean;
  }) => Promise<{ ok?: boolean }>;
  getHealthSnapshot?: () => Promise<DesktopHealthSnapshot>;
  onWhatsappTypingProgress?: (
    callback: (data: {
      chatTitle?: string;
      replyJobId?: string;
      typedChars?: number;
      totalChars?: number;
      phase?: string;
      navigateTab?: string;
    }) => void,
  ) => () => void;
  onManualHumanReply?: (callback: (data: ManualHumanReplyEvent) => void) => () => void;
  onUpdaterStatus?: (
    callback: (data: { status: 'checking' | 'available' | 'downloaded' | 'error'; version?: string }) => void,
  ) => () => void;
  installDesktopUpdate?: () => Promise<{ ok?: boolean }>;
}

export interface LiveTypingPreview {
  chatTitle: string;
  phase: 'thinking' | 'typing' | 'sent' | 'paused_human';
  draftText: string;
  visibleChars: number;
  totalChars: number;
  etaSeconds: number;
}

export interface RuntimeFeedEvent {
  id: string;
  chatTitle: string;
  phase: string;
  summary: string;
  mediaCount?: number;
  createdAt: string;
}

export interface WebviewResponderStatus {
  active: boolean;
  processing: boolean;
  repliedCount: number;
  lastReplyAt: string | null;
  lastChatTitle: string;
  lastError: string;
  pauseReason?: 'credit_exhausted' | 'selector_degraded' | null;
  selectorHealth?: 'ok' | 'degraded';
  missingSelector?: string;
  cooldownRemainingSeconds?: number;
  liveTypingPreview?: LiveTypingPreview | null;
  recentEvents?: RuntimeFeedEvent[];
  humanPausedCustomerKeys?: string[];
}

export function isSoundMuted(): boolean {
  try {
    if (typeof window === 'undefined') return false;
    return window.localStorage.getItem('companygen:sound_muted') === '1';
  } catch {
    return false;
  }
}

export function playSoftOrderChime(): void {
  if (isSoundMuted() || typeof window === 'undefined') return;
  playSharedOrderChime();
}

export function playHumanEscalationAlert(): void {
  if (isSoundMuted() || typeof window === 'undefined') return;
  playSharedHumanEscalationAlert();
}

const sharedInFlightChatKeys = new Set<string>();
const sharedProcessedMsgIds = new Map<string, number>();
const sharedRecentBotEchoes = new Map<string, number>();
const sharedRetryAttempts = new Map<string, number>();
const sharedHumanPausedKeys = new Set<string>();

function normalizeEchoText(raw: string): string {
  return String(raw || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\u200e\u200f\u202a-\u202e]/g, '')
    .replace(/[*_~`"'.,!?;:()[\]{}]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function pruneSharedMaps() {
  const now = Date.now();
  for (const [k, ts] of sharedProcessedMsgIds.entries()) {
    if (now - ts > 5 * 60 * 1000) sharedProcessedMsgIds.delete(k);
  }
  for (const [k, ts] of sharedRecentBotEchoes.entries()) {
    if (now - ts > 2 * 60 * 1000) sharedRecentBotEchoes.delete(k);
  }
}

export function getDesktopBridge(): DesktopWhatsappBridge | undefined {
  if (typeof window === 'undefined') return undefined;
  return (window as Window & { companygenDesktop?: DesktopWhatsappBridge }).companygenDesktop;
}

export function useWebviewWhatsappResponder({
  userId,
  enabled,
  connected,
  phoneE164,
  onActivity,
}: {
  userId: string;
  enabled: boolean;
  connected: boolean;
  phoneE164?: string;
  onActivity?: () => void;
}): WebviewResponderStatus {
  const [status, setStatus] = useState<WebviewResponderStatus>({
    active: false,
    processing: false,
    repliedCount: 0,
    lastReplyAt: null,
    lastChatTitle: '',
    lastError: '',
    recentEvents: [],
    humanPausedCustomerKeys: [],
  });

  const inFlightRef = useRef(false);
  const recentKeysRef = useRef<Set<string>>(new Set());
  const repliedCountRef = useRef(0);
  const onActivityRef = useRef(onActivity);
  onActivityRef.current = onActivity;

  useEffect(() => {
    try {
      window.dispatchEvent(new CustomEvent('companygen:wa-runtime-update', { detail: status }));
    } catch {}
  }, [status]);

  useEffect(() => {
    const bridge = getDesktopBridge();
    if (!bridge?.isDesktop || !bridge.pollWhatsAppInbox || !bridge.sendWhatsAppReply || !enabled || !connected) {
      setStatus((prev) => (prev.active ? { ...prev, active: false, processing: false } : prev));
      void bridge?.setTrayStatus?.({
        active: false,
        phase: 'idle',
        summary: connected ? 'Sofia IA pausada' : 'Aguardando WhatsApp',
      });
      return;
    }

    const pollInbox = bridge.pollWhatsAppInbox;
    const sendReply = bridge.sendWhatsAppReply;
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const activeReplyProgressRef = { current: { replyJobId: '', visibleChars: 0, totalChars: 0 } };

    const persistRuntime = (payload: Record<string, unknown>) => {
      if (!userId) return;
      void authenticatedFetch(
        '/api/whatsapp/ai/runtime',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ active: true, trayBackground: true, ...payload }),
        },
        userId,
      ).catch(() => {});
    };

    const handleManualTakeoverSignal = async (signal: ManualHumanReplyEvent) => {
      if (!live) return;
      const customerName = String(signal.customerName || signal.chatTitle || 'Cliente WhatsApp').trim();
      const customerPhone = String(signal.chatPhone || '').trim();
      const customerKey = normalizeEchoText(signal.customerKey || customerPhone || customerName || 'chat');
      if (!customerKey) return;

      sharedHumanPausedKeys.add(customerKey);
      burstAccumulator.cancel(customerKey);
      playHumanEscalationAlert();

      setStatus((prev) => ({
        ...prev,
        humanPausedCustomerKeys: Array.from(sharedHumanPausedKeys),
        liveTypingPreview: {
          chatTitle: customerName,
          phase: 'paused_human',
          draftText: `Resposta manual detectada — IA pausada somente para ${customerName}.`,
          visibleChars: 64,
          totalChars: 64,
          etaSeconds: 0,
        },
      }));

      if (userId) {
        await authenticatedFetch(
          '/api/whatsapp/events/ack',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              action: 'human_takeover_pause',
              customerKey,
              customerPhone,
              customerName,
              snippet: String(signal.snippet || '').slice(0, 140),
            }),
          },
          userId,
        ).catch(() => {});
      }
      onActivityRef.current?.();
    };

    const markMessageProcessed = (msgDedupeKey: string) => {
      sharedProcessedMsgIds.set(msgDedupeKey, Date.now());
      sharedRetryAttempts.delete(msgDedupeKey);
      recentKeysRef.current.add(msgDedupeKey);
      if (recentKeysRef.current.size > 400) {
        const first = recentKeysRef.current.values().next().value;
        if (first) recentKeysRef.current.delete(first);
      }
    };

    const pendingBurstAudioFailed = new Map<string, boolean>();
    const pendingBurstWasAudio = new Map<string, boolean>();
    const recentImageByChat = new Map<string, { description: string; seenAt: number }>();

    const processCustomerBurst = async (
      chatDedupKey: string,
      mergedText: string,
      meta: {
        chatTitle: string;
        chatPhone: string;
        isSelfChat: boolean;
        lastMsgDedupeKey: string;
        msgKeys?: string[];
        imageFailed?: boolean;
        audioFailed?: boolean;
        inputWasAudio?: boolean;
        audioFailureReason?: string;
        mediaTrace?: MediaTraceStep[];
      },
    ) => {
      if (!live || sharedHumanPausedKeys.has(chatDedupKey)) return;
      if (sharedInFlightChatKeys.has(chatDedupKey)) return;
      sharedInFlightChatKeys.add(chatDedupKey);

      const { chatTitle, chatPhone, isSelfChat, lastMsgDedupeKey } = meta;
      const normalizedQuestion = normalizeEchoText(mergedText);
      const refersToRecentPhoto = /\b(?:o que e|que e|o que tem|e agora|isso|essa foto|esta foto|essa imagem|esta imagem|que objeto|qual objeto)\b/.test(normalizedQuestion);
      const priorImage = recentImageByChat.get(chatDedupKey);
      const currentDescription = String(mergedText).match(/\[(?:Descrição visual da foto enviada|Imagem identificada)\]:\s*"([^"]+)"/i)?.[1] || '';
      if (currentDescription) {
        recentImageByChat.set(chatDedupKey, { description: currentDescription, seenAt: Date.now() });
        if (recentImageByChat.size > 4) {
          const oldest = recentImageByChat.keys().next().value;
          if (oldest) recentImageByChat.delete(oldest);
        }
      }
      const contextualText = !meta.imageFailed && !currentDescription && refersToRecentPhoto && priorImage && Date.now() - priorImage.seenAt < 2 * 60_000
        ? `${mergedText}\n[Imagem identificada]: "${priorImage.description}"`
        : mergedText;
      const burstAudioFailed = Boolean(meta.audioFailed || pendingBurstAudioFailed.get(chatDedupKey));
      const burstWasAudio = Boolean(meta.inputWasAudio || pendingBurstWasAudio.get(chatDedupKey));
      pendingBurstAudioFailed.delete(chatDedupKey);
      pendingBurstWasAudio.delete(chatDedupKey);

      let settle: ((terminal: boolean, state: 'entregue' | 'falha_recuperavel' | 'encerrada_sem_resposta', traceId?: string, reason?: string) => Promise<void>) | null = null;
      try {
        setStatus((prev) => ({
          ...prev,
          processing: true,
          lastError: '',
          liveTypingPreview: {
            chatTitle,
            phase: 'thinking',
            draftText: '',
            visibleChars: 0,
            totalChars: 0,
            etaSeconds: 4,
          },
        }));
        void bridge.setTrayStatus?.({
          active: true,
          phase: 'thinking',
          summary: `Pensando resposta para ${chatTitle}...`,
        });
        persistRuntime({ phase: 'thinking', chatTitle, draftText: '', typedChars: 0, totalChars: 0 });

        const fallbackTitleSlug = (chatTitle || 'cliente')
          .normalize('NFKD')
          .replace(/[\u0300-\u036f]/g, '')
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '') || 'cliente';
        const resolvedCustomerPhone = String(chatPhone || (isSelfChat ? phoneE164 || '' : '')).replace(/\D/g, '');
        const resolvedCustomerJid = resolvedCustomerPhone
          ? `${resolvedCustomerPhone}@s.whatsapp.net`
          : `wv:${fallbackTitleSlug}`;
      const threadKey = isSelfChat ? 'wv:self-chat' : resolvedCustomerPhone || resolvedCustomerJid;
      const msgKey = String(meta.msgKeys?.at(-1) || lastMsgDedupeKey.split('::').at(-1) || '');
      settle = async (terminal: boolean, state: 'entregue' | 'falha_recuperavel' | 'encerrada_sem_resposta', traceId = '', reason = '') => {
        if (userId) {
          for (const key of meta.msgKeys?.length ? meta.msgKeys : [msgKey]) {
            await authenticatedFetch('/api/whatsapp/ai/message-job', {
              method: 'POST', headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ threadKey, msgKey: key, state, traceId, reason }),
            }, userId).catch(() => null);
          }
        }
        try { await bridge.settleWhatsAppMessage?.({ msgKeys: meta.msgKeys?.length ? meta.msgKeys : [msgKey], terminal }); } catch {}
      };

        const aiRes = await authenticatedFetch(
          '/api/whatsapp/ai/simulate-or-reply',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              customerName: chatTitle || 'Cliente WhatsApp',
              customerPhone: resolvedCustomerPhone,
              customerJid: resolvedCustomerJid,
              isSelfChat: Boolean(isSelfChat),
              messageText: contextualText,
              msgKey,
              msgKeys: meta.msgKeys || [msgKey],
              mediaTrace: meta.mediaTrace || [],
              ...(meta.imageFailed ? { imageFailed: true } : {}),
              ...(burstAudioFailed ? { audioFailed: true } : {}),
              ...(burstWasAudio ? { inputWasAudio: true } : {}),
              ...(meta.audioFailureReason ? { audioFailureReason: meta.audioFailureReason } : {}),
              mode: 'live_whatsapp',
              source: 'electron_webview',
            }),
          },
          userId,
        );

        const aiJson = (await aiRes.json().catch(() => null)) as {
          ok?: boolean;
          intent?: string;
          replyText?: string;
          replyParts?: string[];
          mediaItems?: Array<{ url: string; caption?: string; productName?: string }>;
          replyAudioBase64?: string;
          replyAudioMime?: string;
          modelUsed?: string;
          traceId?: string;
          alreadyDelivered?: boolean;
          autoReplySuppressed?: boolean;
          suppressionReason?: string;
          cooldownSeconds?: number;
          pausedForHuman?: boolean;
          required?: number;
          balance?: number;
          creditsCharged?: number;
          debited?: number;
          balanceAfter?: number;
          debitReferenceId?: string | null;
          error?: string;
        } | null;

        const recordDelivery = async (status: 'ok' | 'error', output: string, reason = '') => {
          if (!userId || !aiJson?.traceId) return;
          await authenticatedFetch('/api/whatsapp/ai/trace-event', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ traceId: aiJson.traceId, step: makeTraceStep({
              stage: 'whatsapp_delivery', kind: 'text', messageKey: lastMsgDedupeKey,
              input: String(aiJson.replyText || '').slice(0, 800), output, status, reason,
              provider: 'whatsapp_webview',
            }) }),
          }, userId).catch(() => {});
        };

        if (!live) return;

        if (aiRes.status === 402) {
          await settle(false, 'falha_recuperavel', aiJson?.traceId, 'insufficient_credits');
          pausedByCredits = true;
          const errText = aiJson?.error || 'Créditos de IA esgotados. Recarregue para continuar respondendo.';
          setStatus((prev) => ({
            ...prev,
            active: false,
            processing: false,
            pauseReason: 'credit_exhausted',
            liveTypingPreview: null,
            lastError: errText,
          }));
          persistRuntime({ phase: 'paused_credits', lastError: errText });
          try {
            window.dispatchEvent(new CustomEvent('companygen:insufficient-credits', { detail: aiJson || { status: 402 } }));
          } catch {}
          return;
        }

        if (!aiRes.ok || !aiJson?.ok) {
          const tries = (sharedRetryAttempts.get(lastMsgDedupeKey) || 0) + 1;
          sharedRetryAttempts.set(lastMsgDedupeKey, tries);
          const errText = aiJson?.error || `Falha ao gerar resposta (${aiRes.status}).`;
          await settle(tries >= 3, tries >= 3 ? 'encerrada_sem_resposta' : 'falha_recuperavel', aiJson?.traceId, errText);
          if (tries >= 3) {
            markMessageProcessed(lastMsgDedupeKey);
          }
          setStatus((prev) => ({
            ...prev,
            processing: false,
            liveTypingPreview: null,
            lastError: errText,
          }));
          persistRuntime({ phase: 'error', lastError: errText });
          return;
        }

        if (aiJson.alreadyDelivered) {
          try { await bridge.settleWhatsAppMessage?.({ msgKeys: meta.msgKeys?.length ? meta.msgKeys : [msgKey], terminal: true }); } catch {}
          markMessageProcessed(lastMsgDedupeKey);
          return;
        }

        if (!aiJson.autoReplySuppressed && String(aiJson.replyText || '').trim()) {
          const replyText = String(aiJson.replyText || '').trim();
          const replyParts = Array.isArray(aiJson.replyParts) && aiJson.replyParts.length >= 2
            ? aiJson.replyParts.slice(0, 2)
            : [replyText];
          const echoKey = `${chatDedupKey}::${normalizeEchoText(replyText)}`;
          sharedRecentBotEchoes.set(echoKey, Date.now());
          for (const part of replyParts) {
            sharedRecentBotEchoes.set(`${chatDedupKey}::${normalizeEchoText(part)}`, Date.now());
          }

          const totalChars = Array.from(replyText).length;
          const fastReply = [
            'greeting-template',
            'catalog-service-menu',
            'menu-router',
            'catalog-grounded-booking',
            'quick-reply-trigger',
            'deterministic-rules-engine',
            'store-facts',
            'audio-unavailable',
            'image-unavailable',
          ].includes(String(aiJson.modelUsed || ''));
          const remainingTypingMs = fastReply ? 700 : Math.max(2400, Math.min(35000, totalChars * 75 + 900));
          const typingStartedAt = Date.now();
          const replyJobId = `${threadKey}::${msgKey}`;
          activeReplyProgressRef.current = { replyJobId, visibleChars: 0, totalChars };

          setStatus((prev) => ({
            ...prev,
            processing: true,
            liveTypingPreview: {
              chatTitle,
              phase: 'typing',
              draftText: replyText,
              visibleChars: 0,
              totalChars,
              etaSeconds: Math.max(1, Math.ceil(remainingTypingMs / 1000)),
            },
          }));
          void bridge.setTrayStatus?.({
            active: true,
            phase: 'typing',
            summary: `Digitando para ${chatTitle}...`,
          });

          const animTimer = setInterval(() => {
            if (!live) return;
            if (activeReplyProgressRef.current.visibleChars > 0) return;
            const elapsed = Date.now() - typingStartedAt;
            const ratio = Math.min(0.95, elapsed / Math.max(800, remainingTypingMs));
            const etaSeconds = Math.max(1, Math.ceil((remainingTypingMs - elapsed) / 1000));
            setStatus((prev) => ({
              ...prev,
              processing: true,
              liveTypingPreview: {
                chatTitle,
                phase: 'typing',
                draftText: replyText,
                visibleChars: Math.max(1, Math.round(totalChars * ratio)),
                totalChars,
                etaSeconds,
              },
            }));
          }, 320);

          let sent: { ok?: boolean; uncertain?: boolean; method?: string; mediaSentCount?: number; error?: string } | undefined;
          try {
            sent = await sendReply({
              chatTitle,
              text: replyText,
              replyParts,
              mediaItems: Array.isArray(aiJson.mediaItems) ? aiJson.mediaItems : [],
              ...(aiJson.replyAudioBase64
                ? { replyAudioBase64: aiJson.replyAudioBase64, replyAudioMime: aiJson.replyAudioMime || 'audio/wav' }
                : {}),
              typingDurationMs: remainingTypingMs,
              fastReply,
              replyJobId,
            });
          } catch (error) {
            sent = { ok: false, error: error instanceof Error ? error.message : 'whatsapp_send_exception' };
          } finally {
            clearInterval(animTimer);
            activeReplyProgressRef.current = { replyJobId: '', visibleChars: 0, totalChars: 0 };
          }
          if (!live) return;

          if (sent?.ok) {
            await recordDelivery('ok', `method=${sent.method || 'webview'};media=${Number(sent.mediaSentCount || 0)}`);
            await settle(true, 'entregue', aiJson.traceId);
            markMessageProcessed(lastMsgDedupeKey);
            if (typeof aiJson.balanceAfter === 'number') {
              try {
                window.dispatchEvent(
                  new CustomEvent('companygen:credits-updated', { detail: { balance: aiJson.balanceAfter } }),
                );
              } catch {}
            }
            const sentAt = new Date().toISOString();
            const nextMediaCount = Number(sent.mediaSentCount || 0);
            if (aiJson.pausedForHuman) {
              sharedHumanPausedKeys.add(chatDedupKey);
              playHumanEscalationAlert();
              void bridge.notifyDesktop?.({
                title: `Fila Humana: ${chatTitle}`,
                body: 'Cliente pediu atendimento humano e foi pausado para você assumir.',
              });
            } else if (aiJson.intent === 'PURCHASE_ORDER') {
              playSoftOrderChime();
              void bridge.notifyDesktop?.({
                title: `Novo pedido no WhatsApp: ${chatTitle}`,
                body: replyText.slice(0, 120),
              });
            }
            const updatedCount = repliedCountRef.current + 1;
            repliedCountRef.current = updatedCount;
            setStatus((prev) => {
              const newEvent: RuntimeFeedEvent = {
                id: replyJobId,
                chatTitle,
                phase: aiJson.pausedForHuman ? 'paused_human' : 'sent',
                summary: replyText.slice(0, 140),
                mediaCount: nextMediaCount,
                createdAt: sentAt,
              };
              return {
                ...prev,
                processing: false,
                repliedCount: Math.max(prev.repliedCount + 1, updatedCount),
                lastReplyAt: sentAt,
                lastChatTitle: chatTitle,
                lastError: '',
                humanPausedCustomerKeys: Array.from(sharedHumanPausedKeys),
                recentEvents: [newEvent, ...(prev.recentEvents || [])].slice(0, 20),
                liveTypingPreview: {
                  chatTitle,
                  phase: aiJson.pausedForHuman ? 'paused_human' : 'sent',
                  draftText: replyText,
                  visibleChars: totalChars,
                  totalChars,
                  etaSeconds: 0,
                },
              };
            });
            void bridge.setTrayStatus?.({
              active: true,
              phase: 'sent',
              summary: `Sofia IA ativa (${updatedCount} enviadas)`,
              repliedCount: updatedCount,
            });
            persistRuntime({
              phase: aiJson.pausedForHuman ? 'paused_human' : 'sent',
              chatTitle,
              lastChatTitle: chatTitle,
              lastReplyAt: sentAt,
              draftText: replyText,
              typedChars: totalChars,
              totalChars,
              lastMediaCount: nextMediaCount,
              repliedCount: updatedCount,
              lastError: '',
            });
          } else {
            if (sent?.uncertain) {
              await recordDelivery('error', '', 'delivery_unconfirmed');
              await settle(true, 'falha_recuperavel', aiJson.traceId, 'delivery_unconfirmed');
              setStatus((prev) => ({ ...prev, processing: false, liveTypingPreview: null,
                lastError: 'Envio sem confirmação no WhatsApp. Confira a conversa antes de tentar novamente.' }));
              return;
            }
            await recordDelivery('error', '', String(sent?.error || 'whatsapp_send_failed').slice(0, 120));
            // QA13-08: falha no envio WhatsApp = estorno automático (zero cobrança)
            const charged = Number(aiJson.creditsCharged ?? aiJson.debited ?? 0);
            if (charged > 0 && aiJson.debitReferenceId && userId) {
              try {
                const refundRes = await authenticatedFetch(
                  '/api/whatsapp/ai/refund-failed-send',
                  {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                      referenceId: aiJson.debitReferenceId,
                      amount: charged,
                      reason: sent?.error || 'whatsapp_send_failed',
                    }),
                  },
                  userId,
                );
                const refundJson = (await refundRes.json().catch(() => null)) as { balanceAfter?: number } | null;
                if (typeof refundJson?.balanceAfter === 'number') {
                  window.dispatchEvent(
                    new CustomEvent('companygen:credits-updated', { detail: { balance: refundJson.balanceAfter } }),
                  );
                }
              } catch {}
            }
            const tries = (sharedRetryAttempts.get(lastMsgDedupeKey) || 0) + 1;
            sharedRetryAttempts.set(lastMsgDedupeKey, tries);
            await settle(tries >= 3, tries >= 3 ? 'encerrada_sem_resposta' : 'falha_recuperavel', aiJson.traceId, sent?.error || 'whatsapp_send_failed');
            if (tries >= 3) markMessageProcessed(lastMsgDedupeKey);
            const errText = sent?.error || 'Não foi possível enviar a resposta no WhatsApp Web.';
            setStatus((prev) => ({
              ...prev,
              processing: false,
              liveTypingPreview: null,
              lastError: errText,
            }));
            persistRuntime({ phase: 'error', lastError: errText });
          }
        } else {
          // Não descarta para sempre quando o motivo é cooldown temporário; apenas para pausas explícitas ou filtros definitivos
          if (aiJson.suppressionReason !== 'anti_ban_cooldown') {
            await settle(true, 'encerrada_sem_resposta', aiJson.traceId, aiJson.suppressionReason || 'suppressed');
            markMessageProcessed(lastMsgDedupeKey);
          } else {
            await settle(false, 'falha_recuperavel', aiJson.traceId, 'anti_ban_cooldown');
          }
          const suppressionMessage =
            aiJson.suppressionReason === 'safe_test_mode_third_party'
              ? 'Modo Teste Seguro ativo: resposta a terceiros ignorada.'
              : aiJson.suppressionReason === 'anti_ban_cooldown'
                ? `Proteção anti-ban ativa (${aiJson.cooldownSeconds || 15}s de pausa).`
                : aiJson.suppressionReason === 'bot_manual_pause'
                  ? 'Bot pausado manualmente neste atendimento.'
                  : aiJson.suppressionReason === 'bot_inactive' || aiJson.suppressionReason === 'brain_disabled'
                    ? 'Auto-resposta da Sofia está desativada nas configurações do WhatsApp.'
                    : aiJson.pausedForHuman
                      ? `Chat "${chatTitle || 'Cliente'}" está pausado aguardando humano na Fila Humana. Clique em "Retomar IA" para voltar a responder.`
                      : '';
          setStatus((prev) => ({
            ...prev,
            processing: false,
            cooldownRemainingSeconds: Number(aiJson.cooldownSeconds || 0) || undefined,
            lastError: suppressionMessage || prev.lastError,
            liveTypingPreview: aiJson.pausedForHuman
              ? {
                  chatTitle,
                  phase: 'paused_human',
                  draftText: 'Aguardando atendimento humano na Fila Humana.',
                  visibleChars: 48,
                  totalChars: 48,
                  etaSeconds: 0,
                }
              : null,
          }));
        }

        onActivityRef.current?.();
      } catch (error) {
        await settle?.(false, 'falha_recuperavel', '', error instanceof Error ? error.message : 'responder_failed');
      } finally {
        sharedInFlightChatKeys.delete(chatDedupKey);
        const queued = pendingDuringFlight.get(chatDedupKey);
        if (queued && queued.length > 0 && live) {
          pendingDuringFlight.delete(chatDedupKey);
          setTimeout(() => {
            if (!live) return;
            for (const entry of queued) {
              burstAccumulator.enqueue(chatDedupKey, entry.text, entry.meta);
            }
          }, 500);
        }
      }
    };

    const pendingDuringFlight = new Map<
      string,
      Array<{
        text: string;
        meta: {
          chatTitle: string;
          chatPhone: string;
          isSelfChat: boolean;
          lastMsgDedupeKey: string;
          msgKeys?: string[];
          imageFailed?: boolean;
          audioFailed?: boolean;
          inputWasAudio?: boolean;
          audioFailureReason?: string;
          mediaTrace?: MediaTraceStep[];
        };
      }>
    >();

    const burstAccumulator = createBurstDebounceAccumulator<{
      chatTitle: string;
      chatPhone: string;
      isSelfChat: boolean;
      lastMsgDedupeKey: string;
      msgKeys?: string[];
      imageFailed?: boolean;
      audioFailed?: boolean;
      inputWasAudio?: boolean;
      audioFailureReason?: string;
      mediaTrace?: MediaTraceStep[];
    }>({
      debounceMs: 4000,
      maxWaitMs: 12000,
      onFlush: (chatDedupKey, mergedText, meta) => processCustomerBurst(chatDedupKey, mergedText, meta),
    });

    if (userId) {
      void authenticatedFetch('/api/whatsapp/ai/message-job', undefined, userId)
        .then((res) => res.ok ? res.json() : null)
        .then((json: { jobs?: Array<{ state?: string; msgKey?: string; msgKeys?: string[]; messageText?: string; chatTitle?: string; customerPhone?: string; isSelfChat?: boolean; attempts?: number; audioFailed?: boolean; imageFailed?: boolean; inputWasAudio?: boolean }> } | null) => {
          if (!live) return;
          for (const job of (json?.jobs || []).slice(0, 10)) {
            if (!job.msgKey || Number(job.attempts || 0) >= 3) continue;
            if (job.state === 'recebida' || !job.messageText) {
              void Promise.resolve(bridge.settleWhatsAppMessage?.({ msgKeys: job.msgKeys?.length ? job.msgKeys : [job.msgKey], terminal: false })).catch(() => null);
              continue;
            }
            const chatTitle = String(job.chatTitle || 'Cliente WhatsApp');
            const chatPhone = String(job.customerPhone || '');
            const chatDedupKey = normalizeEchoText(chatPhone || chatTitle || 'chat');
            void processCustomerBurst(chatDedupKey, job.messageText, {
              chatTitle, chatPhone, isSelfChat: Boolean(job.isSelfChat),
              lastMsgDedupeKey: `${chatDedupKey}::${job.msgKey}`,
              msgKeys: job.msgKeys?.length ? job.msgKeys : [job.msgKey],
              audioFailed: job.audioFailed, imageFailed: job.imageFailed, inputWasAudio: job.inputWasAudio,
            });
          }
        }).catch(() => null);
    }

    if (userId) {
      void authenticatedFetch('/api/whatsapp/ai/runtime', undefined, userId)
        .then((r) => r.json())
        .then((json: { ok?: boolean; runtime?: { repliedCount?: number; lastReplyAt?: string | null; lastChatTitle?: string; recentEvents?: RuntimeFeedEvent[] } }) => {
          if (!live || !json?.ok || !json.runtime) return;
          const rt = json.runtime;
          const persistedCount = Math.max(repliedCountRef.current, Number(rt.repliedCount) || 0);
          repliedCountRef.current = persistedCount;
          setStatus((prev) => ({
            ...prev,
            repliedCount: Math.max(prev.repliedCount, persistedCount),
            lastReplyAt: prev.lastReplyAt || rt.lastReplyAt || null,
            lastChatTitle: prev.lastChatTitle || rt.lastChatTitle || '',
            recentEvents:
              (prev.recentEvents?.length || 0) > 0
                ? prev.recentEvents
                : Array.isArray(rt.recentEvents)
                  ? rt.recentEvents
                  : [],
          }));
          void bridge.setTrayStatus?.({
            active: true,
            phase: 'listening',
            summary: `Sofia IA ativa (${Math.max(0, Number(rt.repliedCount) || 0)} enviadas)`,
            repliedCount: Math.max(0, Number(rt.repliedCount) || 0),
          });
        })
        .catch(() => {});
    }

    const unsubProgress = bridge.onWhatsappTypingProgress?.((data) => {
      if (!live || !data) return;
      if (data.replyJobId && activeReplyProgressRef.current.replyJobId === data.replyJobId) {
        const nextChars = Math.max(0, Number(data.typedChars) || 0);
        const total = Math.max(nextChars, Number(data.totalChars) || activeReplyProgressRef.current.totalChars || 1);
        activeReplyProgressRef.current.visibleChars = nextChars;
        const remainingEta = Math.max(1, Math.ceil(((total - nextChars) * 72) / 1000));
        setStatus((prev) =>
          prev.liveTypingPreview?.phase === 'typing'
            ? {
                ...prev,
                liveTypingPreview: {
                  ...prev.liveTypingPreview,
                  visibleChars: nextChars,
                  totalChars: total,
                  etaSeconds: remainingEta,
                },
              }
            : prev,
        );
      }
    });

    const unsubManualHuman = bridge.onManualHumanReply?.((ev) => {
      void handleManualTakeoverSignal(ev);
    });

    setStatus((prev) => ({ ...prev, active: true, lastError: '' }));
    void bridge.setTrayStatus?.({
      active: true,
      phase: 'listening',
      summary: 'Sofia IA ativa em 2º plano',
      soundEnabled: !isSoundMuted(),
    });

    let pausedByCredits = false;
    let lastActivityAt = Date.now();

    const handleCreditsUpdated = () => {
      if (pausedByCredits && live) {
        pausedByCredits = false;
        setStatus((prev) => ({
          ...prev,
          active: true,
          pauseReason: null,
          lastError: '',
        }));
        if (timer) clearTimeout(timer);
        timer = setTimeout(runCycle, 400);
      }
    };
    window.addEventListener('companygen:credits-updated', handleCreditsUpdated);

    const handleResumeAi = (ev: Event) => {
      const detail = (ev as CustomEvent<{ eventId?: string; customerPhone?: string; customerJid?: string }>).detail || {};
      const hintId = String(detail.eventId || '').replace(/^paused-/, '').trim();
      const phoneDigits = String(detail.customerPhone || '').replace(/\D/g, '');
      const jidDigits = String(detail.customerJid || '').split('@')[0].replace(/\D/g, '');
      const candidates = [hintId, phoneDigits, jidDigits, normalizeEchoText(hintId)]
        .map((s) => s.trim())
        .filter(Boolean);
      for (const k of Array.from(sharedHumanPausedKeys)) {
        const kDigits = k.replace(/\D/g, '');
        if (
          candidates.some(
            (c) => k === c || k.includes(c) || c.includes(k) || (kDigits && c && kDigits === c),
          )
        ) {
          sharedHumanPausedKeys.delete(k);
        }
      }
      if (live) {
        setStatus((prev) => ({
          ...prev,
          humanPausedCustomerKeys: Array.from(sharedHumanPausedKeys),
          liveTypingPreview:
            prev.liveTypingPreview?.phase === 'paused_human' ? null : prev.liveTypingPreview,
        }));
      }
    };
    window.addEventListener('companygen:wa-resume-ai', handleResumeAi);

    const runCycle = async () => {
      if (!live || pausedByCredits || inFlightRef.current) {
        if (live && !pausedByCredits) timer = setTimeout(runCycle, 1200);
        return;
      }

      inFlightRef.current = true;
      // Poll adaptativo para PCs fracos (4 GB RAM): 1,2s ativo -> 3s após 2 min sem movimento
      let nextDelayMs = Date.now() - lastActivityAt > 120_000 ? 3000 : 1200;
      try {
        const poll = await pollInbox();
        if (!live) return;

        if (poll?.action === 'opened_unread_chat') {
          lastActivityAt = Date.now();
          nextDelayMs = 400;
        } else if (poll?.action === 'incoming' || poll?.action === 'manual_human_takeover') {
          lastActivityAt = Date.now();
          nextDelayMs = 1200;
        }

        if (poll?.selectorHealth === 'degraded') {
          setStatus((prev) => ({
            ...prev,
            selectorHealth: 'degraded',
            missingSelector: poll.missingSelector || '',
            pauseReason: 'selector_degraded',
            lastError: prev.lastError || `Seletor WhatsApp Web degradado (${poll.missingSelector || 'DOM alterado'}).`,
          }));
        } else if (poll?.loggedIn) {
          setStatus((prev) =>
            prev.selectorHealth === 'degraded'
              ? { ...prev, selectorHealth: 'ok', missingSelector: '', pauseReason: prev.pauseReason === 'selector_degraded' ? null : prev.pauseReason }
              : prev,
          );
        }

        const hasIncomingAudio = Boolean(
          poll?.hasAudio || (Array.isArray(poll?.items) && poll.items.some((item) => item.kind === 'audio' || item.hasAudio)),
        );
        const hasIncomingImage = Boolean(
          poll?.hasImage ||
            (Array.isArray(poll?.items) &&
              poll.items.some((item) => item.kind === 'image' || item.kind === 'text_image' || item.hasImage)),
        );

        if (poll?.action === 'manual_human_takeover') {
          await handleManualTakeoverSignal(poll);
        } else if (poll?.action === 'incoming' && (poll.text?.trim() || hasIncomingAudio || hasIncomingImage)) {
          pruneSharedMaps();
          const chatTitle = String(poll.chatTitle || 'Cliente WhatsApp').trim();
          const chatDedupKey = normalizeEchoText(poll.chatPhone || chatTitle || 'chat');
          const rawText = String(poll.text || '').trim();
          const msgDedupeKey = `${chatDedupKey}::${poll.msgKey || normalizeEchoText(rawText || (hasIncomingImage ? 'image' : 'audio'))}`;
          const incomingEchoKey = rawText ? `${chatDedupKey}::${normalizeEchoText(rawText)}` : '';

          if (
            !sharedHumanPausedKeys.has(chatDedupKey) &&
            !sharedProcessedMsgIds.has(msgDedupeKey) &&
            (!incomingEchoKey || !sharedRecentBotEchoes.has(incomingEchoKey)) &&
            !recentKeysRef.current.has(msgDedupeKey)
          ) {
            // Monta o texto final da rajada, transcrevendo balões de áudio e extraindo imagens se houver
            const parts: string[] = [];
            const mediaTrace: MediaTraceStep[] = [];
            let burstImageFailed = false;
            let identifiedImageCount = 0;
            let burstAudioFailed = false;
            let burstWasAudio = false;
            let burstAudioFailureReason = '';
            const fallbackKind = hasIncomingAudio && !rawText
              ? ('audio' as const)
              : hasIncomingImage && rawText
                ? ('text_image' as const)
                : hasIncomingImage
                  ? ('image' as const)
                  : ('text' as const);
            const pollItems = Array.isArray(poll.items) && poll.items.length > 0
              ? poll.items
              : [{
                  kind: fallbackKind,
                  hasAudio: hasIncomingAudio,
                  hasImage: hasIncomingImage,
                  imgMsgKey: poll.imgMsgKey || '',
                  text: rawText,
                  msgKey: poll.msgKey || '',
                }];
            if (userId) {
              const identity = poll.isSelfChat ? 'wv:self-chat' : String(poll.chatPhone || '').replace(/\D/g, '') || `wv:${normalizeEchoText(chatTitle).replace(/[^a-z0-9]+/g, '-')}`;
              for (const item of pollItems) {
                void authenticatedFetch('/api/whatsapp/ai/message-job', {
                  method: 'POST', headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ threadKey: identity, msgKey: item.msgKey, state: 'recebida',
                    chatTitle, customerPhone: poll.chatPhone || '', isSelfChat: Boolean(poll.isSelfChat), kind: item.kind,
                    batchTailKey: pollItems[pollItems.length - 1]?.msgKey || item.msgKey,
                    msgKeys: pollItems.map((entry) => entry.msgKey) }),
                }, userId).catch(() => null);
              }
            }

            for (const item of pollItems) {
              const messageKey = String(item.msgKey || poll.msgKey || '');
              const mediaKind = item.hasAudio || item.kind === 'audio' ? 'audio' : item.hasImage || item.kind === 'image' || item.kind === 'text_image' ? 'image' : item.kind === 'document' || item.kind === 'video' || item.kind === 'sticker' ? item.kind : 'text';
              mediaTrace.push(makeTraceStep({ stage: 'bubble_received', kind: mediaKind, messageKey,
                input: `kind=${item.kind || mediaKind}`, output: String(item.text || '').slice(0, 500),
                status: 'ok', reason: '', provider: 'whatsapp_webview' }));
              if (item.text?.trim()) {
                parts.push(item.text.trim());
              }
              if (item.kind === 'document' || item.kind === 'video' || item.kind === 'sticker') {
                mediaTrace.push(makeTraceStep({ stage: 'unsupported_media_type', kind: item.kind, messageKey,
                  input: item.kind, output: '', status: 'error', reason: 'media_not_supported', provider: 'whatsapp_webview' }));
              }
              if (item.kind === 'audio' || item.hasAudio) {
                burstWasAudio = true;
                let transcribed = '';
                let audioInfo = '';
                let transcriptProvider = '';
                const extractionStartedAt = performance.now();
                let transcriptionStartedAt = 0;
                if (bridge.extractWhatsAppAudio && userId) {
                  try {
                    const extracted = await bridge.extractWhatsAppAudio({ msgKey: item.msgKey });
                    if (extracted?.ok && extracted.audioBase64) {
                      audioInfo = `mime=${extracted.mimeType || 'audio/ogg'};bytes=${Number(extracted.sizeBytes || 0)};duration=${Number(extracted.durationSeconds || item.durationSeconds || 0)}`;
                      mediaTrace.push(makeTraceStep({ stage: 'audio_extracted', kind: 'audio', messageKey,
                        input: `msgKey=${messageKey}`, output: audioInfo, status: 'ok', reason: '', provider: 'electron', startedAt: extractionStartedAt }));
                      transcriptionStartedAt = performance.now();
                      if (bridge.transcribeLocalAudio) {
                        const localStt = await bridge.transcribeLocalAudio({
                          audioBase64: extracted.audioBase64,
                          mimeType: extracted.mimeType || 'audio/ogg',
                          durationSeconds: extracted.durationSeconds || item.durationSeconds || 0,
                        }).catch(() => null);
                        if (localStt?.ok && localStt.transcript?.trim()) {
                          transcribed = localStt.transcript.trim();
                          transcriptProvider = String(localStt.provider || 'local_stt');
                        } else if (localStt?.reason) {
                          burstAudioFailureReason = String(localStt.reason).slice(0, 60);
                        }
                      }
                      // A segunda chamada só agrega valor quando o desktop não tem STT.
                      // Repetir o mesmo arquivo após formato inválido/timeout duplica latência e custo.
                      if (!transcribed && (!bridge.transcribeLocalAudio || ['stt_not_configured', 'python_not_found', 'local_stt_failed'].includes(burstAudioFailureReason))) {
                        try {
                          const sttRes = await authenticatedFetch(
                            '/api/whatsapp/ai/transcribe-audio',
                            {
                              method: 'POST',
                              headers: { 'Content-Type': 'application/json' },
                              body: JSON.stringify({
                                audioBase64: extracted.audioBase64,
                                mimeType: extracted.mimeType || 'audio/ogg',
                                durationSeconds: extracted.durationSeconds || item.durationSeconds || 0,
                              }),
                            },
                            userId,
                          );
                          const sttJson = (await sttRes.json().catch(() => null)) as { ok?: boolean; transcript?: string; reason?: string } | null;
                          if (sttJson?.ok && sttJson.transcript?.trim()) {
                            transcribed = sttJson.transcript.trim();
                            transcriptProvider = 'server_stt';
                          } else if (sttJson?.reason) {
                            burstAudioFailureReason = String(sttJson.reason).slice(0, 60);
                          }
                        } catch {
                          burstAudioFailureReason ||= 'stt_request_failed';
                        }
                      }
                    } else {
                      burstAudioFailureReason = String(extracted?.reason || 'audio_extract_failed').slice(0, 60);
                    }
                  } catch {
                    burstAudioFailureReason = 'audio_bridge_failed';
                  }
                } else {
                  burstAudioFailureReason = 'audio_bridge_unavailable';
                }
                if (!audioInfo) mediaTrace.push(makeTraceStep({ stage: 'audio_extracted', kind: 'audio', messageKey,
                  input: `msgKey=${messageKey}`, output: '', status: 'error', reason: burstAudioFailureReason || 'audio_extract_failed', provider: 'electron', startedAt: extractionStartedAt }));
                mediaTrace.push(makeTraceStep({ stage: 'audio_transcribed', kind: 'audio', messageKey,
                  input: audioInfo, output: transcribed, status: transcribed ? 'ok' : 'error',
                  reason: transcribed ? '' : burstAudioFailureReason || 'transcription_unavailable',
                  provider: transcriptProvider || 'stt', startedAt: transcriptionStartedAt || extractionStartedAt }));
                if (transcribed) {
                  parts.push(transcribed);
                } else {
                  burstAudioFailed = true;
                  burstAudioFailureReason ||= 'transcription_unavailable';
                  console.warn('[Sofia media] audio_transcription_failed', burstAudioFailureReason);
                  parts.push('[Áudio do cliente sem transcrição disponível]');
                }
              }
              if (item.kind === 'image' || item.kind === 'text_image' || item.hasImage) {
                let imageInfo = '';
                let identified = '';
                let imageReason = '';
                let visionProvider = '';
                const imageKey = item.imgMsgKey || item.msgKey || poll.imgMsgKey || poll.msgKey;
                const extractionStartedAt = performance.now();
                let visionStartedAt = 0;
                if (bridge.extractWhatsAppImage && identifiedImageCount < 3) {
                  try {
                    const imgRes = await bridge.extractWhatsAppImage({ msgKey: imageKey });
                    if (imgRes?.ok && imgRes.imageBase64) {
                      imageInfo = `mime=${imgRes.mimeType || 'image/jpeg'};width=${Number(imgRes.width || 0)};height=${Number(imgRes.height || 0)};bytes=${Number(imgRes.sizeBytes || 0)}`;
                      mediaTrace.push(makeTraceStep({ stage: 'image_extracted', kind: 'image', messageKey: String(imageKey || messageKey),
                        input: `msgKey=${imageKey || messageKey}`, output: imageInfo, status: 'ok', reason: '', provider: 'electron', startedAt: extractionStartedAt }));
                      visionStartedAt = performance.now();
                      if (bridge.describeLocalImage) {
                        const visionHint = await bridge.describeLocalImage({
                          imageBase64: imgRes.imageBase64,
                          question: item.text || '',
                        }).catch(() => null);
                        if (visionHint?.ok && visionHint.description?.trim()) {
                          identified = visionHint.description.trim().replace(/["\r\n]/g, ' ').slice(0, 800);
                          visionProvider = String(visionHint.model || 'local_vision');
                          identifiedImageCount += 1;
                          parts.push(`[Imagem identificada]: "${identified}"`);
                        } else {
                          imageReason = String(visionHint?.reason || 'vision_identification_failed').slice(0, 80);
                        }
                      } else {
                        imageReason = 'vision_provider_unavailable';
                      }
                    } else {
                      imageReason = String(imgRes?.reason || 'image_extract_failed').slice(0, 80);
                      mediaTrace.push(makeTraceStep({ stage: 'image_extracted', kind: 'image', messageKey: String(imageKey || messageKey),
                        input: `msgKey=${imageKey || messageKey}`, output: String(imgRes?.debug || '').slice(0, 500),
                        status: 'error', reason: imageReason, provider: 'electron', startedAt: extractionStartedAt }));
                    }
                  } catch {
                    imageReason = 'image_bridge_error';
                  }
                } else {
                  imageReason = bridge.extractWhatsAppImage ? 'image_limit_exceeded' : 'image_bridge_unavailable';
                }
                if (!imageInfo && !mediaTrace.some((step) => step.stage === 'image_extracted' && step.messageKey === String(imageKey || messageKey))) {
                  mediaTrace.push(makeTraceStep({ stage: 'image_extracted', kind: 'image', messageKey: String(imageKey || messageKey),
                    input: `msgKey=${imageKey || messageKey}`, output: '', status: 'error', reason: imageReason || 'image_extract_failed',
                    provider: 'electron', startedAt: extractionStartedAt }));
                }
                mediaTrace.push(makeTraceStep({ stage: 'image_identified', kind: 'image', messageKey: String(imageKey || messageKey),
                  input: imageInfo, output: identified, status: identified ? 'ok' : 'error',
                  reason: identified ? '' : imageReason || 'vision_identification_failed', provider: visionProvider || 'vision',
                  startedAt: visionStartedAt || extractionStartedAt }));
                if (!identified) {
                  burstImageFailed = true;
                  console.warn('[Sofia media] image_identification_failed', imageReason || 'vision_identification_failed');
                  parts.push('[Imagem não identificada]');
                }
              }
            }

            if (burstAudioFailed) {
              pendingBurstAudioFailed.set(chatDedupKey, true);
            }
            if (burstWasAudio) {
              pendingBurstWasAudio.set(chatDedupKey, true);
            }

            const finalIncomingText = parts.join('\n').trim();
            if (finalIncomingText) {
              const normalizedFastText = finalIncomingText.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
              const isFastText = !hasIncomingImage && !burstWasAudio &&
                /^(?:oi+|ola|bom dia|boa tarde|boa noite|servicos?|consultas?)[!?.]*$/.test(normalizedFastText);
              const burstMeta = {
                chatTitle,
                chatPhone: String(poll.chatPhone || '').trim(),
                isSelfChat: Boolean(poll.isSelfChat),
                lastMsgDedupeKey: msgDedupeKey,
                msgKeys: pollItems.map((item) => String(item.msgKey || '')).filter(Boolean),
                mediaTrace,
                ...(burstImageFailed ? { imageFailed: true } : {}),
                ...(burstAudioFailed ? { audioFailed: true } : {}),
                ...(burstWasAudio ? { inputWasAudio: true } : {}),
                ...(burstAudioFailureReason ? { audioFailureReason: burstAudioFailureReason } : {}),
                ...(isFastText ? { debounceMs: 850 } : {}),
              };
              if (sharedInFlightChatKeys.has(chatDedupKey)) {
                const list = pendingDuringFlight.get(chatDedupKey) || [];
                list.push({ text: finalIncomingText, meta: burstMeta });
                pendingDuringFlight.set(chatDedupKey, list.slice(-10));
              } else {
                burstAccumulator.enqueue(chatDedupKey, finalIncomingText, burstMeta);
              }
            }
          }
        }
      } catch (err) {
        nextDelayMs = Math.min(3000, Math.max(1500, nextDelayMs * 2));
        if (live) {
          setStatus((prev) => ({
            ...prev,
            processing: false,
            lastError: err instanceof Error ? err.message : 'Erro no ciclo do atendente WhatsApp Web.',
          }));
        }
      } finally {
        inFlightRef.current = false;
        if (live && !pausedByCredits) {
          timer = setTimeout(runCycle, nextDelayMs);
        }
      }
    };

    void runCycle();

    return () => {
      live = false;
      burstAccumulator.clearAll();
      pendingBurstAudioFailed.clear();
      window.removeEventListener('companygen:credits-updated', handleCreditsUpdated);
      window.removeEventListener('companygen:wa-resume-ai', handleResumeAi);
      if (timer) clearTimeout(timer);
      unsubProgress?.();
      unsubManualHuman?.();
    };
  }, [connected, enabled, phoneE164, userId]);

  return status;
}
