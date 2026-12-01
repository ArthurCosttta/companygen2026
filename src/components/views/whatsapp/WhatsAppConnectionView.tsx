import * as React from 'react';
import { AnimatePresence, m } from 'motion/react';
import {
  Bot,
  CheckCircle2,
  FileText,
  FolderClosed,
  ImagePlus,
  Maximize2,
  Mic,
  Minimize2,
  Paperclip,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldCheck,
  Smartphone,
  Trash2,
  Undo2,
  Unplug,
  UserCheck,
  Users,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
  Wrench,
  X,
} from 'lucide-react';
import {
  ActionButton,
  SkeletonBlock,
  useToast,
} from '@/components/ui';
import { RealWhatsAppWeb } from '@/components/views/WhatsAppView';
import {
  useConnectionPhaseInfo,
  type WhatsappRuntimeStatus,
} from '@/hooks/useConnectionPhase';
import { useHighSaturationNotifications } from '@/hooks/useHighSaturationNotifications';
import { getDesktopBridge, useWebviewWhatsappResponder } from '@/hooks/useWebviewWhatsappResponder';
import {
  sanitizePhoneE164,
  type BusinessProfile,
} from '@/schemas/profile.schema';
import { authenticatedFetch } from '@/services/supabase-client';
import { DisconnectConfirmModal } from './DisconnectConfirmModal';
import { LibraryPanel } from './LibraryPanel';

export interface WhatsappDadosResponse extends WhatsappRuntimeStatus {
  conectado: boolean;
  status: string;
  numeroBot: string;
  qr?: string;
  configLoja?: Record<string, string | number | boolean>;
  config?: {
    botAtivo?: boolean;
    enviarFotoAutomatica?: boolean;
  };
}

interface LocalKnowledgeFile {
  id: string;
  title: string;
  content: string;
  category?: string;
  updatedAt?: string;
}

export interface WhatsAppConnectionViewProps {
  userId: string;
  profile?: BusinessProfile | null;
  whatsappData?: WhatsappDadosResponse | null;
  whatsapp?: WhatsappDadosResponse | null;
  onRefresh?: () => Promise<unknown> | void;
  onStatusChange?: (data: WhatsappDadosResponse) => void;
  onBrowserIdentity?: (identity: { connected: boolean; phoneE164: string }) => void;
  notificationState?: ReturnType<typeof useHighSaturationNotifications>;
  onNavigateOrders?: () => void;
}

function formatPhoneDisplay(raw: string): string {
  const digits = sanitizePhoneE164(raw);
  if (!digits) return '';
  if (digits.startsWith('55') && digits.length === 13) {
    return `+55 (${digits.slice(2, 4)}) ${digits.slice(4, 9)}-${digits.slice(9)}`;
  }
  if (digits.startsWith('55') && digits.length === 12) {
    return `+55 (${digits.slice(2, 4)}) ${digits.slice(4, 8)}-${digits.slice(8)}`;
  }
  return `+${digits}`;
}

export function WhatsAppConnectionView({
  userId,
  profile,
  whatsappData,
  whatsapp: whatsappProp,
  onRefresh,
  onStatusChange,
  onBrowserIdentity,
  notificationState,
}: WhatsAppConnectionViewProps) {
  const { showToast } = useToast();
  const effectiveUserId = userId?.trim() || '';

  const externalWhatsapp = whatsappData !== undefined ? whatsappData : whatsappProp;
  const hasManagedWhatsapp = externalWhatsapp !== undefined || Boolean(onRefresh);

  const [localData, setLocalData] = React.useState<WhatsappDadosResponse | null>(null);
  const data = externalWhatsapp !== undefined ? externalWhatsapp : localData;
  const [initialLoading, setInitialLoading] = React.useState(!hasManagedWhatsapp);
  const [connectionError, setConnectionError] = React.useState('');
  const [embeddedIdentity, setEmbeddedIdentity] = React.useState<{
    connected: boolean;
    phoneE164: string;
  } | null>(null);
  const [disconnectModalOpen, setDisconnectModalOpen] = React.useState(false);

  // IA Local: Instrução única + arquivos locais reais
  const [aiPrompt, setAiPrompt] = React.useState('');
  const [aiEnabled, setAiEnabled] = React.useState(true);
  const [aiFiles, setAiFiles] = React.useState<LocalKnowledgeFile[]>([]);
  const [ollamaOnline, setOllamaOnline] = React.useState<boolean | null>(null);
  const [cloudAiAvailable, setCloudAiAvailable] = React.useState(true);
  const [creditBalance, setCreditBalance] = React.useState<number | null>(null);
  const [safeTestMode, setSafeTestMode] = React.useState(false);
  const [autonomyMode, setAutonomyMode] = React.useState<'sugestao' | 'misto' | 'autonomo'>('misto');
  const [replyAudioOnVoice, setReplyAudioOnVoice] = React.useState(true);
  const [antiBanConfig, setAntiBanConfig] = React.useState({
    enabled: true,
    maxRepliesPer15s: 3,
    maxRepliesPerMinute: 12,
    minReadDelayMs: 1500,
    maxReadDelayMs: 4000,
    maxBubbles: 2,
  });
  const [whatsappFullscreen, setWhatsappFullscreen] = React.useState(false);
  const [repairingWhatsapp, setRepairingWhatsapp] = React.useState(false);
  const [soundMuted, setSoundMuted] = React.useState<boolean>(() => {
    try {
      return window.localStorage.getItem('companygen:sound_muted') === '1';
    } catch {
      return false;
    }
  });
  const [dragOverLibrary, setDragOverLibrary] = React.useState(false);
  const [copilotDraftsByKey, setCopilotDraftsByKey] = React.useState<
    Record<string, Array<{ id: string; label: string; text: string }>>
  >({});
  const [loadingDraftsKey, setLoadingDraftsKey] = React.useState<string | null>(null);
  const [copiedDraftId, setCopiedDraftId] = React.useState<string | null>(null);
  const [availableModels, setAvailableModels] = React.useState<string[]>([]);
  const [activeModel, setActiveModel] = React.useState('qwen3:4b-instruct');
  const [loadingAi, setLoadingAi] = React.useState(true);
  const [savingAi, setSavingAi] = React.useState(false);
  const [uploadingFile, setUploadingFile] = React.useState(false);
  const [lastSavedSnapshot, setLastSavedSnapshot] = React.useState<{
    prompt: string;
    enabled: boolean;
    files: LocalKnowledgeFile[];
  } | null>(null);
  const [undoVisible, setUndoVisible] = React.useState(false);
  const undoTimerRef = React.useRef<number | null>(null);
  const [activeDockedModal, setActiveDockedModal] = React.useState<
    'none' | 'brain' | 'antiban' | 'simulator' | 'human_queue' | 'docs' | 'connection'
  >('none');
  const dockedModalRef = React.useRef<HTMLDivElement | null>(null);
  const simImageInputRef = React.useRef<HTMLInputElement | null>(null);

  const toggleDockedModal = React.useCallback(
    (modalId: 'brain' | 'antiban' | 'simulator' | 'human_queue' | 'docs' | 'connection') => {
      setActiveDockedModal((prev) => (prev === modalId ? 'none' : modalId));
    },
    [],
  );

  React.useEffect(() => {
    if (activeDockedModal === 'none') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setActiveDockedModal('none');
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeDockedModal]);

  React.useEffect(() => {
    try {
      window.dispatchEvent(new CustomEvent('companygen:wpp-panel-state', { detail: { panelId: activeDockedModal } }));
    } catch {}
  }, [activeDockedModal]);

  React.useEffect(() => {
    const onWppOpenPanel = (ev: Event) => {
      const target = (ev as CustomEvent<{ panelId?: string }>)?.detail?.panelId;
      if (
        target === 'brain' ||
        target === 'antiban' ||
        target === 'simulator' ||
        target === 'human_queue' ||
        target === 'docs' ||
        target === 'connection'
      ) {
        toggleDockedModal(target);
      }
    };
    window.addEventListener('companygen:wpp-open-panel', onWppOpenPanel);
    return () => window.removeEventListener('companygen:wpp-open-panel', onWppOpenPanel);
  }, [toggleDockedModal]);

  React.useEffect(() => {
    const onOpenModal = (ev: Event) => {
      const target = (ev as CustomEvent<{ modalId?: string }>).detail?.modalId;
      if (
        target === 'brain' ||
        target === 'antiban' ||
        target === 'simulator' ||
        target === 'human_queue' ||
        target === 'docs' ||
        target === 'connection'
      ) {
        setActiveDockedModal(target);
      }
    };
    window.addEventListener('companygen:wpp-open-modal', onOpenModal);
    return () => {
      window.removeEventListener('companygen:wpp-open-modal', onOpenModal);
    };
  }, []);

  const [resumingPhone, setResumingPhone] = React.useState<string | null>(null);
  const [assumingKey, setAssumingKey] = React.useState<string | null>(null);
  const [simMessage, setSimMessage] = React.useState('');
  const [simSending, setSimSending] = React.useState(false);
  const [simLastQuery, setSimLastQuery] = React.useState('');
  const [simAudioTranscript, setSimAudioTranscript] = React.useState('');
  const [simAudioFallback, setSimAudioFallback] = React.useState('');
  const [simImageAttachment, setSimImageAttachment] = React.useState<{
    base64: string;
    mimeType: string;
    name: string;
  } | null>(null);
  const [simResult, setSimResult] = React.useState<{
    replyText: string;
    replyParts: string[];
    replyAudioBase64?: string;
    replyAudioMime?: string;
    mediaItems: Array<{
      url: string;
      productName?: string;
      variation?: string;
      priceLabel?: string;
      pixPriceLabel?: string;
      stockLabel?: string;
      caption?: string;
    }>;
    modelUsed: string;
    intent: string;
    suppressed: boolean;
    hallucinationBlocked?: boolean;
    securityBlocked?: boolean;
    isSimulationOrder?: boolean;
    antiBanDelaySec: string;
  } | null>(null);

  const toggleSoundMute = () => {
    setSoundMuted((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem('companygen:sound_muted', next ? '1' : '0');
      } catch {
        // Ignore storage quota errors.
      }
      return next;
    });
  };

  React.useEffect(() => {
    if (!whatsappFullscreen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setWhatsappFullscreen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [whatsappFullscreen]);

  React.useEffect(() => {
    if (!effectiveUserId) return;
    const syncCredits = async () => {
      try {
        const res = await authenticatedFetch('/api/credits/balance', { method: 'GET' }, effectiveUserId);
        const json = await res.json().catch(() => null);
        if (typeof json?.balance === 'number') setCreditBalance(json.balance);
      } catch {}
    };
    const onCreditsUpdated = (event: Event) => {
      const detail = (event as CustomEvent<{ balance?: number }>).detail;
      if (typeof detail?.balance === 'number') {
        setCreditBalance(detail.balance);
      } else {
        void syncCredits();
      }
    };
    const onFocus = () => {
      void syncCredits();
    };
    window.addEventListener('companygen:credits-updated', onCreditsUpdated);
    window.addEventListener('focus', onFocus);
    return () => {
      window.removeEventListener('companygen:credits-updated', onCreditsUpdated);
      window.removeEventListener('focus', onFocus);
    };
  }, [effectiveUserId]);

  const handleAutoRepairWhatsapp = async () => {
    if (repairingWhatsapp) return;
    setRepairingWhatsapp(true);
    try {
      const bridge = getDesktopBridge();
      if (bridge?.repairWhatsAppWebview) {
        const res = await bridge.repairWhatsAppWebview();
        if (res?.ok) {
          showToast({
            type: 'success',
            message: 'WhatsApp Web reparado e recarregado sem perder sua conexão.',
          });
        } else {
          showToast({
            type: 'error',
            message: res?.reason || 'Não foi possível reparar o WebView agora.',
          });
        }
      } else {
        await refreshStatus();
        showToast({
          type: 'success',
          message: 'Status do WhatsApp atualizado.',
        });
      }
    } finally {
      setRepairingWhatsapp(false);
    }
  };

  const handleRunLiveSofiaTest = async (
    overrideMessage?: string,
    overrideMode: 'simulator' | 'live_whatsapp' = 'simulator',
    bypassBusy = false,
    opts?: { inputWasAudio?: boolean },
  ) => {
    const clean = (overrideMessage ?? simMessage).trim() || (simImageAttachment ? 'O que é este produto e quanto custa?' : '');
    if ((!clean && !simImageAttachment) || (simSending && !bypassBusy)) return;
    setSimSending(true);
    setSimLastQuery(simImageAttachment ? `[Imagem: ${simImageAttachment.name}] ${clean}` : clean);
    if (!overrideMessage) setSimMessage('');
    const currentImage = simImageAttachment;
    if (!overrideMessage) setSimImageAttachment(null);
    try {
      const res = await authenticatedFetch(
        '/api/whatsapp/ai/simulate-or-reply',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            customerPhone: '5531995551122',
            customerName: 'Teste Painel',
            messageText: clean,
            imageBase64: currentImage?.base64 || '',
            imageMimeType: currentImage?.mimeType || '',
            inputWasAudio: Boolean(opts?.inputWasAudio),
            replyWithAudio: Boolean(opts?.inputWasAudio && replyAudioOnVoice),
            mode: overrideMode,
          }),
        },
        effectiveUserId,
      );
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) {
        showToast({ type: 'error', message: json?.error || 'Falha ao testar Atendente IA local.' });
        return;
      }
      const replyText = String(json.replyText || json.suggestedReplyText || '(Sem resposta — thread em pausa humana)');
      const rawParts = Array.isArray(json.replyParts) && json.replyParts.length > 0 ? json.replyParts : [replyText];
      const delayMs = Math.max(1200, Math.min(4800, Number(json.readDelayMs || 2400)));
      const parsedMedia: Array<{
        url: string;
        productName?: string;
        variation?: string;
        priceLabel?: string;
        pixPriceLabel?: string;
        stockLabel?: string;
        caption?: string;
      }> = [];
      if (Array.isArray(json.mediaItems) && json.mediaItems.length > 0) {
        for (const item of json.mediaItems) {
          if (item && typeof item === 'object' && item.url) {
            parsedMedia.push({
              url: String(item.url),
              productName: item.productName ? String(item.productName) : undefined,
              variation: item.variation ? String(item.variation) : undefined,
              priceLabel: item.priceLabel ? String(item.priceLabel) : undefined,
              pixPriceLabel: item.pixPriceLabel ? String(item.pixPriceLabel) : undefined,
              stockLabel: item.stockLabel ? String(item.stockLabel) : undefined,
              caption: item.caption ? String(item.caption) : undefined,
            });
          }
        }
      } else {
        const singleProduct = json.matchedProduct || json.productMatch;
        const singleUrl = json.mediaUrl || singleProduct?.imageUrl || singleProduct?.approvedAsset;
        if (singleUrl) {
          parsedMedia.push({
            url: String(singleUrl),
            productName: singleProduct?.name ? String(singleProduct.name) : undefined,
            priceLabel: singleProduct?.priceLabel ? String(singleProduct.priceLabel) : undefined,
            pixPriceLabel: singleProduct?.pixPriceLabel ? String(singleProduct.pixPriceLabel) : undefined,
            stockLabel: singleProduct?.stockLabel ? String(singleProduct.stockLabel) : undefined,
            caption: singleProduct?.caption ? String(singleProduct.caption) : undefined,
          });
        }
      }
      setSimResult({
        replyText,
        replyParts: rawParts.slice(0, 2).map((p: unknown) => String(p)),
        replyAudioBase64: typeof json.replyAudioBase64 === 'string' && json.replyAudioBase64 ? json.replyAudioBase64 : undefined,
        replyAudioMime: typeof json.replyAudioMime === 'string' && json.replyAudioMime ? json.replyAudioMime : 'audio/wav',
        mediaItems: parsedMedia.slice(0, 3),
        modelUsed: String(json.modelUsed || 'desconhecido'),
        intent: String(json.intent || 'GENERAL_QUESTION'),
        suppressed: Boolean(json.autoReplySuppressed),
        hallucinationBlocked: Boolean(json.hallucinationBlocked),
        securityBlocked: Boolean(json.securityBlocked),
        isSimulationOrder: Boolean(json.orderCreated?.isSimulation),
        antiBanDelaySec: (delayMs / 1000).toFixed(1).replace('.', ','),
      });
      void notificationState?.refresh?.(true);
    } catch (err) {
      showToast({
        type: 'error',
        message: err instanceof Error ? err.message : 'Erro ao testar resposta do Atendente IA.',
        durationMs: 4000,
      });
    } finally {
      setSimSending(false);
    }
  };

  const handleSimulateAudioNote = async (corrupted = false) => {
    if (simSending) return;
    setSimSending(true);
    try {
      // OggS valid header vs invalid corrupted bytes (>4MB or bad magic)
      const sampleBase64 = corrupted
        ? btoa('NOT_AN_AUDIO_FILE_INVALID_MAGIC_BYTES')
        : btoa('OggS\x00\x02simulated-audio-payload-tenis-runner-pro');
      const res = await authenticatedFetch(
        '/api/whatsapp/ai/transcribe-audio',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            audioBase64: sampleBase64,
            mimeType: 'audio/ogg',
            durationSec: 6,
            fallbackHintText: corrupted ? '' : 'Oi, queria ver o valor do primeiro produto no Pix',
          }),
        },
        effectiveUserId,
      );
      const json = await res.json().catch(() => null);
      if (json?.transcript) {
        setSimAudioFallback('');
        setSimAudioTranscript(String(json.transcript));
        await handleRunLiveSofiaTest(String(json.transcript), 'simulator', true, { inputWasAudio: true });
      } else if (!corrupted && json?.reason === 'stt_not_configured') {
        const demoTranscript = 'Oi, queria ver o valor do primeiro produto no Pix';
        setSimAudioFallback('');
        setSimAudioTranscript(`${demoTranscript} (áudio simulado)`);
        await handleRunLiveSofiaTest(demoTranscript, 'simulator', true, { inputWasAudio: true });
      } else {
        const msg = String(json?.message || json?.fallbackMessage || 'Não consegui ouvir o áudio com clareza — pode digitar em texto, por favor?');
        setSimAudioFallback(msg);
      }
    } finally {
      setSimSending(false);
    }
  };

  const humanQueueEntries = React.useMemo(() => {
    type QueueEntry = {
      key: string;
      customerName: string;
      customerPhone: string;
      customerJid: string;
      message: string;
      pausedAt: string;
      updatedAt: string;
      pausedBy?: string;
      assumedByHuman: boolean;
      eventId?: string;
    };
    const byKey = new Map<string, QueueEntry>();
    for (const pt of notificationState?.pausedThreadItems || []) {
      const k = String(pt.customerPhone || pt.customerJid || pt.chatKey).trim();
      if (!k) continue;
      byKey.set(k, {
        key: k,
        customerName: pt.customerName || pt.customerPhone || 'Cliente',
        customerPhone: pt.customerPhone || '',
        customerJid: pt.customerJid || '',
        message: pt.lastMessage || pt.reason || 'Solicitou atendimento humano.',
        pausedAt: pt.pausedAt || new Date().toISOString(),
        updatedAt: (pt as { updatedAt?: string }).updatedAt || pt.pausedAt || new Date().toISOString(),
        pausedBy: (pt as { pausedBy?: string }).pausedBy,
        assumedByHuman: Boolean(pt.assumedByHuman),
      });
    }
    const allNotifs = notificationState?.allNotifications || notificationState?.notifications || [];
    for (const n of allNotifs) {
      if (n.level !== 'HUMAN_ESCALATION' || n.resolved) continue;
      const k = String(n.customerPhone || n.customerJid || n.id).trim();
      if (!k) continue;
      const existing = byKey.get(k);
      if (existing) {
        if (!existing.eventId) existing.eventId = n.eventId || n.id;
        if (!existing.message && n.message) existing.message = n.message;
      } else {
        byKey.set(k, {
          key: k,
          customerName: n.customerName || n.customerPhone || 'Cliente',
          customerPhone: n.customerPhone || '',
          customerJid: n.customerJid || '',
          message: n.message || 'Aguardando atendimento humano.',
          pausedAt: n.createdAt || new Date().toISOString(),
          updatedAt: n.createdAt || new Date().toISOString(),
          assumedByHuman: Boolean(n.acknowledged),
          eventId: n.eventId || n.id,
        });
      }
    }
    return Array.from(byKey.values()).sort((a, b) => {
      if (a.pausedBy === 'manual_human_reply' && b.pausedBy !== 'manual_human_reply') return -1;
      if (b.pausedBy === 'manual_human_reply' && a.pausedBy !== 'manual_human_reply') return 1;
      return new Date(b.updatedAt || b.pausedAt).getTime() - new Date(a.updatedAt || a.pausedAt).getTime();
    });
  }, [
    notificationState?.allNotifications,
    notificationState?.notifications,
    notificationState?.pausedThreadItems,
  ]);

  const waitingHumanCount = humanQueueEntries.filter((e) => !e.assumedByHuman).length;

  const fileInputRef = React.useRef<HTMLInputElement>(null);
  const lastRequestRef = React.useRef(0);

  const draftStorageKey = `companygen:wpp_ai_draft:${effectiveUserId}`;

  const refreshStatus = React.useCallback(async () => {
    if (onRefresh) {
      try {
        await onRefresh();
        setConnectionError('');
      } catch (error) {
        setConnectionError(
          error instanceof Error ? error.message : 'Conexão temporariamente indisponível.',
        );
      } finally {
        setInitialLoading(false);
      }
      return;
    }

    const requestId = ++lastRequestRef.current;
    try {
      const res = await authenticatedFetch('/api/whatsapp/api/dados', undefined, effectiveUserId);
      const json = (await res.json().catch(() => ({}))) as WhatsappDadosResponse & {
        erro?: string;
        error?: string;
      };
      if (requestId !== lastRequestRef.current) return;
      if (!res.ok) {
        throw new Error(json.erro || json.error || 'Não foi possível verificar o status do WhatsApp.');
      }
      setLocalData(json);
      setConnectionError('');
      onStatusChange?.(json);
    } catch (error) {
      if (requestId === lastRequestRef.current) {
        setConnectionError(
          error instanceof Error ? error.message : 'Conexão temporariamente indisponível.',
        );
      }
    } finally {
      if (requestId === lastRequestRef.current) {
        setInitialLoading(false);
      }
    }
  }, [effectiveUserId, onRefresh, onStatusChange]);

  const loadAiContext = React.useCallback(async () => {
    setLoadingAi(true);
    try {
      const res = await authenticatedFetch('/api/whatsapp/ai/brain', { method: 'GET' }, effectiveUserId);
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) {
        setOllamaOnline(false);
        return;
      }
      const brain = json.brain || {};
      const draftPrompt = (() => {
        try {
          return window.sessionStorage.getItem(draftStorageKey) || '';
        } catch {
          return '';
        }
      })();
      setAiPrompt(String(brain.systemPrompt || draftPrompt || ''));
      setAiEnabled(brain.enabled !== false);
      setSafeTestMode(brain.safeTestMode === true);
      setReplyAudioOnVoice(brain.replyAudioOnVoice !== false);
      if (brain.antiBan && typeof brain.antiBan === 'object') {
        const ab = brain.antiBan as Record<string, unknown>;
        setAntiBanConfig({
          enabled: ab.enabled !== false,
          maxRepliesPer15s: Number(ab.maxRepliesPer15s) || 3,
          maxRepliesPerMinute: Number(ab.maxRepliesPerMinute) || 12,
          minReadDelayMs: Number(ab.minReadDelayMs) || 1500,
          maxReadDelayMs: Number(ab.maxReadDelayMs) || 4000,
          maxBubbles: Number(ab.maxBubbles) || 2,
        });
      }
      if (brain.autonomyMode === 'sugestao' || brain.autonomyMode === 'misto' || brain.autonomyMode === 'autonomo') {
        setAutonomyMode(brain.autonomyMode);
      }
      setAiFiles(Array.isArray(brain.ragDocuments) ? brain.ragDocuments : []);
      setOllamaOnline(Boolean(json.ollamaOnline));
      setCloudAiAvailable(json.cloudAiAvailable !== false);
      if (typeof json.creditBalance === 'number') setCreditBalance(json.creditBalance);
      setAvailableModels(Array.isArray(json.availableModels) ? json.availableModels : []);
      if (brain.modelName) setActiveModel(String(brain.modelName));
    } catch {
      setOllamaOnline(false);
    } finally {
      setLoadingAi(false);
    }
  }, [draftStorageKey, effectiveUserId]);

  React.useEffect(() => {
    const onCreditsUpdate = () => {
      void loadAiContext();
    };
    window.addEventListener('companygen:credits-updated', onCreditsUpdate);
    return () => window.removeEventListener('companygen:credits-updated', onCreditsUpdate);
  }, [loadAiContext]);

  React.useEffect(() => {
    if (!hasManagedWhatsapp) {
      void refreshStatus();
    } else {
      setInitialLoading(false);
    }
    void loadAiContext();
    return () => {
      lastRequestRef.current++;
    };
  }, [hasManagedWhatsapp, loadAiContext, refreshStatus]);

  React.useEffect(() => {
    try {
      window.sessionStorage.setItem(draftStorageKey, aiPrompt);
    } catch {}
  }, [aiPrompt, draftStorageKey]);

  React.useEffect(() => {
    return () => {
      if (undoTimerRef.current !== null) {
        window.clearTimeout(undoTimerRef.current);
      }
    };
  }, []);

  const runtimeStatus = React.useMemo<WhatsappRuntimeStatus | null>(() => {
    if (!data && !embeddedIdentity) return null;
    return {
      connected: Boolean(data?.conectado || embeddedIdentity?.connected),
      conectado: Boolean(data?.conectado || embeddedIdentity?.connected),
      qrPending: false,
      qrCode: null,
      status: data?.status,
      numeroBot: data?.numeroBot || embeddedIdentity?.phoneE164 || '',
      phoneE164: embeddedIdentity?.phoneE164 || data?.numeroBot || '',
    };
  }, [data, embeddedIdentity]);

  const phaseInfo = useConnectionPhaseInfo(profile, runtimeStatus);
  const desktopBridge = getDesktopBridge();
  const responderStatus = useWebviewWhatsappResponder({
    userId: effectiveUserId,
    enabled: aiEnabled,
    connected: Boolean(embeddedIdentity?.connected || (embeddedIdentity as { loggedIn?: boolean } | null | undefined)?.loggedIn),
    phoneE164: embeddedIdentity?.phoneE164 || data?.numeroBot || profile?.whatsapp?.phoneE164,
    onActivity: () => {
      void notificationState?.refresh?.(true);
    },
  });

  const handleBrowserIdentity = React.useCallback(
    (identity: { connected: boolean; phoneE164: string }) => {
      setEmbeddedIdentity(identity);
      onBrowserIdentity?.(identity);
    },
    [onBrowserIdentity],
  );

  const persistAiState = async (
    nextPrompt: string,
    nextEnabled: boolean,
    nextFiles: LocalKnowledgeFile[],
    successMsg: string,
    nextSafeTestMode: boolean = safeTestMode,
    nextAutonomyMode: 'sugestao' | 'misto' | 'autonomo' = autonomyMode,
    nextReplyAudioOnVoice: boolean = replyAudioOnVoice,
    nextAntiBan = antiBanConfig,
  ) => {
    if (savingAi) return;
    setLastSavedSnapshot({ prompt: aiPrompt, enabled: aiEnabled, files: aiFiles });
    setSavingAi(true);
    try {
      const modelToSave = availableModels.includes(activeModel)
        ? activeModel
        : availableModels[0] || activeModel;
      const res = await authenticatedFetch(
        '/api/whatsapp/ai/brain',
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            enabled: nextEnabled,
            autoReplyWhenConnected: true,
            modelName: modelToSave,
            systemPrompt: nextPrompt,
            ragDocuments: nextFiles,
            safeTestMode: nextSafeTestMode,
            autonomyMode: nextAutonomyMode,
            replyAudioOnVoice: nextReplyAudioOnVoice,
            antiBan: nextAntiBan,
            safeTestPhone: sanitizePhoneE164(embeddedIdentity?.phoneE164 || data?.numeroBot || profile?.whatsapp?.phoneE164 || ''),
          }),
        },
        effectiveUserId,
      );
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) {
        throw new Error(json?.error || 'Falha ao salvar instruções da IA.');
      }
      setAiPrompt(nextPrompt);
      setAiEnabled(nextEnabled);
      setSafeTestMode(nextSafeTestMode);
      setAutonomyMode(nextAutonomyMode);
      setReplyAudioOnVoice(nextReplyAudioOnVoice);
      setAntiBanConfig(nextAntiBan);
      setAiFiles(nextFiles);
      setUndoVisible(true);
      if (undoTimerRef.current !== null) {
        window.clearTimeout(undoTimerRef.current);
      }
      undoTimerRef.current = window.setTimeout(() => {
        setUndoVisible(false);
        undoTimerRef.current = null;
      }, 5000);
      showToast({
        type: 'success',
        message: successMsg,
        durationMs: 3500,
      });
    } catch (error) {
      showToast({
        type: 'error',
        message: error instanceof Error ? error.message : 'Erro ao salvar configuração da IA.',
        durationMs: 4000,
      });
    } finally {
      setSavingAi(false);
    }
  };

  const handleUploadKnowledgeFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0 || uploadingFile) return;
    setUploadingFile(true);
    try {
      const added: LocalKnowledgeFile[] = [];
      for (const file of Array.from(fileList)) {
        if (file.size > 5 * 1024 * 1024) {
          throw new Error(`Arquivo "${file.name}" excede 5MB.`);
        }
        const text = await file.text();
        const trimmed = text.replace(/\u0000/g, '').trim();
        if (!trimmed) {
          throw new Error(`Arquivo "${file.name}" está vazio ou em formato binário ilegível.`);
        }
        const docItem: LocalKnowledgeFile = {
          id: `doc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          title: file.name,
          content: trimmed.slice(0, 50000),
          category: 'Arquivo Local',
          updatedAt: new Date().toISOString(),
        };
        added.push(docItem);
        const saveRes = await authenticatedFetch(
          '/api/whatsapp/api/documentos/save',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ titulo: file.name, conteudo: trimmed.slice(0, 50000) }),
          },
          effectiveUserId,
        );
        if (!saveRes.ok) {
          const saveErr = await saveRes.json().catch(() => null);
          throw new Error(saveErr?.error || `Falha ao salvar documento "${file.name}" (${saveRes.status}).`);
        }
      }
      const nextFiles = [...aiFiles, ...added];
      await persistAiState(aiPrompt, aiEnabled, nextFiles, `${added.length} arquivo(s) adicionado(s) à IA`);
    } catch (error) {
      showToast({
        type: 'error',
        message: error instanceof Error ? error.message : 'Erro ao ler arquivo local.',
        durationMs: 4000,
      });
    } finally {
      setUploadingFile(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleRemoveFile = async (docId: string) => {
    const nextFiles = aiFiles.filter((d) => d.id !== docId);
    await persistAiState(aiPrompt, aiEnabled, nextFiles, 'Arquivo removido da IA');
  };

  const handlePasteKnowledgeSnippet = async (e: React.ClipboardEvent<HTMLDivElement>) => {
    const pastedFiles = e.clipboardData?.files;
    if (pastedFiles && pastedFiles.length > 0) {
      e.preventDefault();
      await handleUploadKnowledgeFiles(pastedFiles);
      return;
    }
    const text = e.clipboardData?.getData('text/plain')?.trim() || '';
    if (text.length >= 12) {
      e.preventDefault();
      const title = `Anotação Colada (${new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}).txt`;
      const docItem: LocalKnowledgeFile = {
        id: `doc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        title,
        content: text.slice(0, 50000),
        category: 'Trecho Colado',
        updatedAt: new Date().toISOString(),
      };
      await authenticatedFetch(
        '/api/whatsapp/api/documentos/save',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ titulo: title, conteudo: docItem.content }),
        },
        effectiveUserId,
      ).catch(() => null);
      await persistAiState(aiPrompt, aiEnabled, [...aiFiles, docItem], 'Trecho salvo na Biblioteca da Loja!');
    }
  };

  const handleLoadCopilotDrafts = async (entry: {
    key: string;
    customerName: string;
    message: string;
  }) => {
    if (loadingDraftsKey === entry.key) return;
    setLoadingDraftsKey(entry.key);
    try {
      const res = await authenticatedFetch(
        '/api/whatsapp/ai/human-drafts',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            customerName: entry.customerName,
            lastMessage: entry.message,
          }),
        },
        effectiveUserId,
      );
      const json = await res.json().catch(() => null);
      if (res.ok && json?.ok && Array.isArray(json.drafts)) {
        setCopilotDraftsByKey((prev) => ({ ...prev, [entry.key]: json.drafts }));
      }
    } finally {
      setLoadingDraftsKey(null);
    }
  };

  const handleCopyCopilotDraft = async (draft: { id: string; text: string }) => {
    try {
      await navigator.clipboard?.writeText(draft.text);
      setCopiedDraftId(draft.id);
      setTimeout(() => setCopiedDraftId((cur) => (cur === draft.id ? null : cur)), 2000);
      showToast({ type: 'success', message: 'Sugestão do Co-Piloto copiada!', durationMs: 2200 });
    } catch {
      showToast({ type: 'success', message: draft.text, durationMs: 4000 });
    }
  };

  React.useEffect(() => {
    if (activeDockedModal !== 'human_queue' || humanQueueEntries.length === 0) return;
    const first = humanQueueEntries[0];
    if (!first || copilotDraftsByKey[first.key] || loadingDraftsKey === first.key) return;
    void handleLoadCopilotDrafts(first);
  }, [activeDockedModal, humanQueueEntries, copilotDraftsByKey, loadingDraftsKey]);

  const handleUndo = async () => {
    if (!lastSavedSnapshot) return;
    if (undoTimerRef.current !== null) {
      window.clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }
    setUndoVisible(false);
    await persistAiState(
      lastSavedSnapshot.prompt,
      lastSavedSnapshot.enabled,
      lastSavedSnapshot.files,
      'Alteração desfeita',
    );
  };

  const handleAssumeHuman = async (entry: {
    key: string;
    customerPhone: string;
    customerJid: string;
    eventId?: string;
  }) => {
    if (assumingKey) return;
    setAssumingKey(entry.key);
    try {
      const res = await authenticatedFetch(
        '/api/whatsapp/events/ack',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'assume_human',
            eventId: entry.eventId,
            customerPhone: entry.customerPhone,
            customerJid: entry.customerJid,
          }),
        },
        effectiveUserId,
      );
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) {
        throw new Error(json?.error || 'Não foi possível assumir este atendimento.');
      }
      showToast({
        type: 'success',
        message: 'Atendimento assumido. A IA segue pausada até você devolvê-lo.',
        durationMs: 3200,
      });
      void notificationState?.refresh?.(true);
    } catch (err) {
      showToast({
        type: 'error',
        message: err instanceof Error ? err.message : 'Erro ao assumir atendimento.',
        durationMs: 3500,
      });
    } finally {
      setAssumingKey(null);
    }
  };

  const handleResumeAi = async (phone: string, jid?: string, eventId?: string) => {
    if (resumingPhone) return;
    const lockKey = phone || jid || 'thread';
    setResumingPhone(lockKey);
    try {
      const res = await authenticatedFetch(
        '/api/whatsapp/ai/notifications/action',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'resume_ai',
            eventId,
            customerPhone: phone,
            customerJid: jid,
          }),
        },
        effectiveUserId,
      );
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) {
        throw new Error(json?.error || 'Não foi possível reativar a IA neste chat.');
      }
      showToast({
        type: 'success',
        message: 'Cliente devolvido para a IA! Ela responderá as próximas mensagens.',
        durationMs: 3500,
      });
      void notificationState?.refresh?.(true);
    } catch (err) {
      showToast({
        type: 'error',
        message: err instanceof Error ? err.message : 'Falha ao reativar IA.',
        durationMs: 4000,
      });
    } finally {
      setResumingPhone(null);
    }
  };

  const handleSelectSimImage = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      if (!result || commaIdx < 0) return;
      const base64 = result.slice(commaIdx + 1);
      setSimImageAttachment({
        base64,
        mimeType: file.type || 'image/jpeg',
        name: file.name,
      });
    };
    reader.readAsDataURL(file);
  };

  const formattedPhone = formatPhoneDisplay(
    embeddedIdentity?.phoneE164 || data?.numeroBot || profile?.whatsapp?.phoneE164 || '',
  );
  const isLive = phaseInfo.isLiveReady || Boolean(data?.conectado);
  const promptLen = aiPrompt.length;
  const concisenessStatus =
    promptLen <= 500 ? 'Concisa' : promptLen <= 900 ? 'Detalhada' : 'Extensa';
  const catalogQuickSkus = (profile?.catalog?.products || [])
    .filter((p) => p && p.active !== false)
    .slice(0, 4);

  const navItems: Array<{
    id: 'brain' | 'antiban' | 'simulator' | 'human_queue' | 'docs' | 'connection';
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    toneClass?: string;
    hasBadgeDot?: boolean;
  }> = [
    {
      id: 'connection',
      label: isLive ? 'Online' : 'Conectar',
      icon: isLive ? Wifi : WifiOff,
      toneClass: isLive ? 'text-[#059669] dark:text-[#10B981]' : 'text-[#09090B] dark:text-slate-300',
    },
    {
      id: 'human_queue',
      label: 'Fila Humana & Co-Piloto',
      icon: Users,
      hasBadgeDot: waitingHumanCount > 0,
      toneClass: waitingHumanCount > 0 ? 'text-[#E11D48] dark:text-[#FF2E54]' : 'text-[#09090B] dark:text-white',
    },
    {
      id: 'docs',
      label: 'Biblioteca da Loja',
      icon: FolderClosed,
      toneClass: 'text-[#09090B] dark:text-white',
    },
    {
      id: 'simulator',
      label: 'Testar Atendimento (Texto, Áudio e Imagem)',
      icon: Smartphone,
      toneClass: 'text-[#1D4ED8] dark:text-blue-400',
    },
  ];

  const modalTitleMap: Record<Exclude<typeof activeDockedModal, 'none'>, string> = {
    brain: 'Atendente & Voz',
    antiban: 'Ritmo de Envio',
    simulator: 'Testar Atendimento',
    human_queue: 'Fila Humana & Co-Piloto',
    docs: 'Biblioteca da Loja',
    connection: 'Conexão & Status',
  };

  return (
    <div className="relative flex h-full min-h-0 flex-col bg-[#F8FAFC] dark:bg-[#18181B] text-[#0F172A] dark:text-white">
      {/* Banner Ambar Global condicional — aparece APENAS quando safeTestMode=true */}
      {safeTestMode && (
        <div
          data-testid="wpp-safe-test-amber-banner"
          className="flex min-h-[40px] flex-wrap items-center justify-between gap-2 border-b border-amber-500/30 bg-amber-500/12 dark:bg-amber-500/15 pl-[88px] pr-4 py-1.5 text-xs font-medium text-amber-900 dark:text-amber-200 sm:pr-6"
        >
          <span className="flex items-center gap-2 min-w-0">
            <ShieldCheck className="size-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
            <span className="truncate">
              Modo Teste Seguro ativo: o Atendente IA responde somente você neste aparelho
            </span>
          </span>
          <button
            type="button"
            data-testid="wpp-turn-off-safe-mode-btn"
            disabled={savingAi}
            onClick={() =>
              void persistAiState(
                aiPrompt,
                aiEnabled,
                aiFiles,
                'Modo Teste Seguro desativado (clientes reais liberados).',
                false,
              )
            }
            className="inline-flex min-h-[28px] shrink-0 items-center rounded-lg border border-amber-600/40 bg-white/80 dark:bg-[#222226] px-2.5 text-[11px] font-bold text-amber-900 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-[#2A2A2F] transition"
          >
            Desligar agora
          </button>
        </div>
      )}

      {/* Backdrop invisível para fechar o modal ao clicar fora */}
      {activeDockedModal !== 'none' && (
        <div
          aria-hidden="true"
          data-testid="wpp-docked-modal-backdrop"
          onClick={() => setActiveDockedModal('none')}
          className="fixed inset-0 z-40 bg-transparent"
        />
      )}

      {/* Modal ancorado à navbar central (sem depender da barra lateral oculta) */}
      <AnimatePresence mode="wait">
        {activeDockedModal !== 'none' && (
          <m.div
            key={activeDockedModal}
            ref={dockedModalRef}
            role="dialog"
            aria-label={modalTitleMap[activeDockedModal]}
            data-testid={`wpp-docked-modal-${activeDockedModal}`}
            initial={{ opacity: 0, y: -8, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.97 }}
            transition={{ duration: 0.12, ease: [0.16, 1, 0.3, 1] }}
            className={`fixed left-1/2 top-[116px] z-50 flex max-h-[calc(100dvh-136px)] ${
              'w-[min(560px,calc(100vw-24px))]'
            } -translate-x-1/2 flex-col overflow-hidden rounded-[22px] border border-[#CBD5E1] bg-white text-[#09090B] shadow-[0_18px_46px_rgba(15,23,42,0.18)] dark:border-white/15 dark:bg-[#18181B] dark:text-white`}
          >
            {/* Header do Modal Docked (sem fundo nos ícones, texto forte no tema claro) */}
            <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[#E2E8F0] px-4 py-3 dark:border-white/10">
              <div className="flex min-w-0 items-center gap-2.5">
                {(() => {
                  const activeItem = navItems.find((n) => n.id === activeDockedModal);
                  const HeaderIcon = activeItem?.icon || Bot;
                  return <HeaderIcon className="size-4 shrink-0 text-[#1D4ED8] dark:text-[#10B981]" aria-hidden="true" />;
                })()}
                <h2 className="truncate text-sm font-extrabold text-[#09090B] dark:text-white">{modalTitleMap[activeDockedModal]}</h2>
              </div>
              <button
                type="button"
                data-testid="wpp-docked-modal-close"
                aria-label="Fechar painel"
                onClick={() => setActiveDockedModal('none')}
                className="inline-flex size-8 items-center justify-center bg-transparent text-[#09090B] hover:text-[#2563EB] dark:text-slate-300 dark:hover:text-white"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto p-4 space-y-4">
              {/* MODAL 1: CÉREBRO IA & VOZ */}
              {activeDockedModal === 'brain' && (
                <div className="space-y-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                      Status do Atendente Automático
                    </span>
                    <button
                      type="button"
                      role="switch"
                      data-testid="wpp-ai-enabled-toggle"
                      aria-checked={aiEnabled}
                      disabled={savingAi}
                      onClick={() =>
                        void persistAiState(
                          aiPrompt,
                          !aiEnabled,
                          aiFiles,
                          !aiEnabled ? 'Atendimento IA ligado!' : 'Atendimento IA pausado!',
                        )
                      }
                      className={`inline-flex min-h-[34px] items-center gap-2 rounded-full border px-3 text-xs font-bold transition ${
                        aiEnabled
                          ? 'border-emerald-300 text-[#10B981] dark:border-emerald-500/40'
                          : 'border-slate-300 text-slate-600 dark:border-white/20 dark:text-slate-300'
                      }`}
                    >
                      <span className={`size-2 rounded-full ${aiEnabled ? 'bg-[#10B981]' : 'bg-slate-400'}`} />
                      <span>{aiEnabled ? 'IA Ligada' : 'IA Pausada'}</span>
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/80 p-3 dark:border-white/10">
                    <div className="min-w-0">
                      <p className="text-xs font-bold">Responder áudios em Voz (TTS)</p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-300">
                        Quando cliente enviar áudio PTT, responder em texto + mensagem de voz.
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      data-testid="wpp-voice-reply-toggle"
                      aria-checked={replyAudioOnVoice}
                      onClick={() =>
                        void persistAiState(
                          aiPrompt,
                          aiEnabled,
                          aiFiles,
                          !replyAudioOnVoice ? 'Respostas em áudio ativadas!' : 'Respostas em áudio desativadas.',
                          safeTestMode,
                          autonomyMode,
                          !replyAudioOnVoice,
                        )
                      }
                      className={`inline-flex min-h-[32px] shrink-0 items-center gap-1.5 rounded-full border px-3 text-[11px] font-bold transition ${
                        replyAudioOnVoice
                          ? 'border-[#10B981]/50 text-[#10B981]'
                          : 'border-slate-300 text-slate-500 dark:border-white/20 dark:text-slate-300'
                      }`}
                    >
                      <Mic className="size-3.5" aria-hidden="true" />
                      <span>{replyAudioOnVoice ? 'Ativo' : 'Somente Texto'}</span>
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/80 p-3 dark:border-white/10">
                    <div>
                      <p className="text-xs font-bold">Modo Teste Seguro</p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-300">
                        Responde apenas mensagens vindas do seu próprio número.
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      data-testid="wpp-safe-test-mode-toggle"
                      aria-checked={safeTestMode}
                      onClick={() =>
                        void persistAiState(
                          aiPrompt,
                          aiEnabled,
                          aiFiles,
                          !safeTestMode
                            ? 'Modo Teste Seguro ligado!'
                            : 'Modo Teste Seguro desligado.',
                          !safeTestMode,
                        )
                      }
                      className={`inline-flex min-h-[32px] items-center gap-1.5 rounded-full border px-3 text-[11px] font-bold transition ${
                        safeTestMode
                          ? 'border-amber-400 text-amber-600 dark:text-amber-300'
                          : 'border-slate-300 text-slate-500 dark:border-white/20 dark:text-slate-300'
                      }`}
                    >
                      <span>{safeTestMode ? 'Somente Você' : 'Público Geral'}</span>
                    </button>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label htmlFor="wpp-ai-single-prompt" className="text-xs font-bold">
                        Instruções da Loja
                      </label>
                      <span className="cg-tabular text-[11px] text-slate-500 dark:text-slate-300">
                        {promptLen}/900 · {concisenessStatus}
                      </span>
                    </div>
                    <textarea
                      id="wpp-ai-single-prompt"
                      data-testid="wpp-ai-single-prompt"
                      rows={4}
                      value={aiPrompt}
                      onChange={(e) => setAiPrompt(e.target.value)}
                      placeholder="Ex: Responda direto, ofereça 5% no Pix e confirme entrega na região."
                      className="w-full resize-y rounded-xl border border-slate-300 bg-white/90 p-3 text-xs text-[#0F172A] focus:border-[#10B981] focus:outline-none dark:border-white/15 dark:bg-[#18181B] dark:text-white"
                    />
                  </div>

                  <div className="grid grid-cols-3 gap-1.5">
                    {([
                      { id: 'sugestao', title: 'Sugestão' },
                      { id: 'misto', title: 'Misto' },
                      { id: 'autonomo', title: 'Autônomo' },
                    ] as const).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        data-testid={`wpp-autonomy-${opt.id}`}
                        onClick={() =>
                          void persistAiState(
                            aiPrompt,
                            aiEnabled,
                            aiFiles,
                            `Modo ${opt.title} ativado.`,
                            safeTestMode,
                            opt.id,
                          )
                        }
                        className={`rounded-xl border px-2 py-2 text-xs font-bold transition ${
                          autonomyMode === opt.id
                            ? 'border-[#2563EB] text-[#2563EB] dark:border-[#10B981] dark:text-[#10B981]'
                            : 'border-slate-200 text-slate-600 dark:border-white/15 dark:text-slate-300'
                        }`}
                      >
                        {opt.title}
                      </button>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    {availableModels.length > 0 && (
                      <select
                        aria-label="Modelo IA local"
                        value={activeModel}
                        onChange={(e) => setActiveModel(e.target.value)}
                        className="min-h-[38px] max-w-[190px] rounded-xl border border-slate-300 bg-white px-2.5 text-xs font-medium dark:border-white/15 dark:bg-[#18181B] dark:text-white"
                      >
                        {availableModels.map((m) => (
                          <option key={m} value={m}>
                            {m}
                          </option>
                        ))}
                      </select>
                    )}
                    <div className="flex items-center gap-2 ml-auto">
                      {undoVisible && lastSavedSnapshot && (
                        <button
                          type="button"
                          onClick={() => void handleUndo()}
                          className="inline-flex min-h-[38px] items-center gap-1 text-xs font-semibold text-amber-600 dark:text-amber-300"
                        >
                          <Undo2 className="size-3.5" />
                          Desfazer
                        </button>
                      )}
                      <ActionButton
                        variant="primary"
                        size={44}
                        data-testid="save-wpp-ai-instructions"
                        isLoading={savingAi}
                        loadingText="Salvando..."
                        leftIcon={<Save className="size-3.5" />}
                        onClick={() =>
                          void persistAiState(aiPrompt, aiEnabled, aiFiles, 'Configurações de IA e Voz salvas!')
                        }
                      >
                        Salvar
                      </ActionButton>
                    </div>
                  </div>
                </div>
              )}

              {/* MODAL 2: PROTEÇÃO ANTI-BAN */}
              {activeDockedModal === 'antiban' && (
                <div className="space-y-3.5" data-testid="wpp-antiban-panel">
                  <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-200/80 p-3 dark:border-white/10">
                    <div>
                      <p className="text-xs font-bold">Escudo Anti-Ban Ativo</p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-300">
                        Controla cadência, janela anti-rajada e tempo humano de leitura/digitação.
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      data-testid="wpp-antiban-enabled-toggle"
                      aria-checked={antiBanConfig.enabled}
                      onClick={() =>
                        setAntiBanConfig((prev) => ({ ...prev, enabled: !prev.enabled }))
                      }
                      className={`inline-flex min-h-[32px] items-center gap-1.5 rounded-full border px-3 text-[11px] font-bold ${
                        antiBanConfig.enabled
                          ? 'border-[#10B981]/50 text-[#10B981]'
                          : 'border-amber-400 text-amber-500'
                      }`}
                    >
                      <span>{antiBanConfig.enabled ? 'Ativado' : 'Desativado'}</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-3 text-xs">
                    <label className="space-y-1">
                      <span className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                        Máx. envios / 15s
                      </span>
                      <input
                        type="number"
                        min={1}
                        max={8}
                        data-testid="wpp-antiban-max15s"
                        value={antiBanConfig.maxRepliesPer15s}
                        onChange={(e) =>
                          setAntiBanConfig((p) => ({
                            ...p,
                            maxRepliesPer15s: Math.max(1, Math.min(8, Number(e.target.value) || 3)),
                          }))
                        }
                        className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold dark:border-white/15 dark:bg-[#18181B] dark:text-white"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                        Máx. envios / min
                      </span>
                      <input
                        type="number"
                        min={3}
                        max={25}
                        data-testid="wpp-antiban-max60s"
                        value={antiBanConfig.maxRepliesPerMinute}
                        onChange={(e) =>
                          setAntiBanConfig((p) => ({
                            ...p,
                            maxRepliesPerMinute: Math.max(3, Math.min(25, Number(e.target.value) || 12)),
                          }))
                        }
                        className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold dark:border-white/15 dark:bg-[#18181B] dark:text-white"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                        Atraso mínimo (ms)
                      </span>
                      <input
                        type="number"
                        min={500}
                        max={6000}
                        step={250}
                        value={antiBanConfig.minReadDelayMs}
                        onChange={(e) =>
                          setAntiBanConfig((p) => ({
                            ...p,
                            minReadDelayMs: Math.max(500, Math.min(6000, Number(e.target.value) || 1500)),
                          }))
                        }
                        className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold dark:border-white/15 dark:bg-[#18181B] dark:text-white"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                        Máx. balões/turno
                      </span>
                      <input
                        type="number"
                        min={1}
                        max={3}
                        value={antiBanConfig.maxBubbles}
                        onChange={(e) =>
                          setAntiBanConfig((p) => ({
                            ...p,
                            maxBubbles: Math.max(1, Math.min(3, Number(e.target.value) || 2)),
                          }))
                        }
                        className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold dark:border-white/15 dark:bg-[#18181B] dark:text-white"
                      />
                    </label>
                  </div>

                  <div
                    data-testid="wpp-antiban-preqr-checks"
                    className="space-y-1.5 rounded-xl border border-slate-200/80 p-3 text-[11px] dark:border-white/10"
                  >
                    <p className="flex items-center gap-2 font-semibold text-[#10B981]">
                      <CheckCircle2 className="size-3.5 shrink-0" />
                      <span>Rate-limit por contato ({antiBanConfig.maxRepliesPer15s}/15s · {antiBanConfig.maxRepliesPerMinute}/min)</span>
                    </p>
                    <p className="flex items-center gap-2 font-semibold text-[#10B981]">
                      <CheckCircle2 className="size-3.5 shrink-0" />
                      <span>Pausa humana automática ao detectar resposta manual</span>
                    </p>
                    <p className="flex items-center gap-2 font-semibold text-[#10B981]">
                      <CheckCircle2 className="size-3.5 shrink-0" />
                      <span>Respostas objetivas ativas</span>
                    </p>
                  </div>

                  <div className="flex justify-end">
                    <ActionButton
                      variant="primary"
                      size={44}
                      data-testid="wpp-antiban-save-btn"
                      isLoading={savingAi}
                      onClick={() =>
                        void persistAiState(
                          aiPrompt,
                          aiEnabled,
                          aiFiles,
                          'Parâmetros Anti-Ban atualizados!',
                          safeTestMode,
                          autonomyMode,
                          replyAudioOnVoice,
                          antiBanConfig,
                        )
                      }
                    >
                      Salvar Anti-Ban
                    </ActionButton>
                  </div>
                </div>
              )}

              {/* MODAL 3: SIMULADOR MULTIMODAL (TEXTO, ÁUDIO TTS E IMAGEM VISION) */}
              {activeDockedModal === 'simulator' && (
                <div data-testid="wpp-sofia-live-tester" className="space-y-3">
                  <input
                    ref={simImageInputRef}
                    type="file"
                    accept="image/*"
                    data-testid="wpp-sim-image-input"
                    className="hidden"
                    onChange={handleSelectSimImage}
                  />

                  <div className="flex flex-wrap gap-1.5">
                    {catalogQuickSkus.slice(0, 2).map((prod) => (
                      <button
                        key={prod.id}
                        type="button"
                        data-testid={`wpp-sim-sku-${prod.id}`}
                        disabled={simSending}
                        onClick={() => void handleRunLiveSofiaTest(`Quero 1 ${prod.name}`, 'simulator')}
                        className="inline-flex min-h-[30px] items-center rounded-full border border-slate-200 px-2.5 text-[11px] font-semibold hover:border-[#2563EB] dark:border-white/15"
                      >
                        <span className="truncate max-w-[140px]">Quero 1 {prod.name}</span>
                      </button>
                    ))}
                    <button
                      type="button"
                      data-testid="wpp-sim-audio-btn"
                      disabled={simSending}
                      onClick={() => void handleSimulateAudioNote(false)}
                      className="inline-flex min-h-[30px] items-center gap-1 rounded-full border border-emerald-300 px-2.5 text-[11px] font-semibold text-[#10B981] dark:border-emerald-500/40"
                    >
                      <Mic className="size-3" />
                      <span>Testar Áudio (PTT + Voz)</span>
                    </button>
                    <button
                      type="button"
                      data-testid="wpp-sim-image-btn"
                      disabled={simSending}
                      onClick={() => simImageInputRef.current?.click()}
                      className="inline-flex min-h-[30px] items-center gap-1 rounded-full border border-blue-300 px-2.5 text-[11px] font-semibold text-[#2563EB] dark:border-blue-500/40 dark:text-blue-400"
                    >
                      <ImagePlus className="size-3" />
                      <span>Enviar Foto</span>
                    </button>
                  </div>

                  {simImageAttachment && (
                    <div className="flex items-center justify-between gap-2 rounded-xl border border-blue-300/60 px-3 py-1.5 text-[11px]">
                      <span className="truncate font-semibold text-[#2563EB] dark:text-blue-300">
                        Foto anexada: {simImageAttachment.name}
                      </span>
                      <button
                        type="button"
                        onClick={() => setSimImageAttachment(null)}
                        className="text-slate-400 hover:text-red-500"
                      >
                        <X className="size-3.5" />
                      </button>
                    </div>
                  )}

                  <div className="flex gap-2">
                    <input
                      type="text"
                      data-testid="wpp-sofia-test-input"
                      value={simMessage}
                      onChange={(e) => setSimMessage(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') void handleRunLiveSofiaTest(undefined, 'simulator');
                      }}
                      placeholder="Pergunte como cliente (ou anexe foto)..."
                      className="min-h-[40px] min-w-0 flex-1 rounded-xl border border-slate-300 bg-white/90 px-3 text-xs text-[#0F172A] focus:outline-none dark:border-white/15 dark:bg-[#18181B] dark:text-white"
                    />
                    <ActionButton
                      variant="primary"
                      size={44}
                      data-testid="wpp-sofia-test-send"
                      isLoading={simSending}
                      loadingText="..."
                      onClick={() => void handleRunLiveSofiaTest(undefined, 'simulator')}
                    >
                      Simular
                    </ActionButton>
                  </div>

                  {simAudioTranscript && (
                    <div data-testid="wpp-sim-audio-transcript" className="rounded-xl border border-blue-200 px-3 py-2 text-xs dark:border-blue-500/30">
                      <strong>Áudio transcrito:</strong> "{simAudioTranscript}"
                    </div>
                  )}

                  {simAudioFallback && (
                    <div data-testid="wpp-sim-audio-fallback" role="alert" className="rounded-xl border border-amber-300 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
                      {simAudioFallback}
                    </div>
                  )}

                  {simResult && (
                    <div
                      data-testid="wpp-sofia-test-output"
                      className="space-y-2.5 rounded-2xl border border-emerald-300/60 p-3 text-xs dark:border-emerald-500/30"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="cg-tabular inline-flex items-center gap-1.5 font-semibold text-[#10B981]">
                          <span className="size-2 rounded-full bg-[#10B981]" />
                          {simResult.antiBanDelaySec}s Anti-Ban · {simResult.modelUsed}
                        </span>
                        {simLastQuery && (
                          <button
                            type="button"
                            data-testid="wpp-sim-retest-btn"
                            onClick={() => void handleRunLiveSofiaTest(simLastQuery, 'simulator')}
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 hover:text-[#2563EB]"
                          >
                            <RotateCcw className="size-3" />
                            Re-testar
                          </button>
                        )}
                      </div>

                      {simResult.replyParts.map((bubble, bIdx) => (
                        <div
                          key={`bubble-${bIdx}`}
                          className="rounded-xl border border-slate-200 bg-white/90 px-3 py-2 text-xs leading-relaxed text-[#0F172A] dark:border-white/15 dark:bg-[#18181B] dark:text-white"
                        >
                          {bubble}
                        </div>
                      ))}

                      {simResult.replyAudioBase64 && (
                        <div data-testid="wpp-sim-reply-audio-wrap" className="pt-1">
                          <p className="mb-1 text-[11px] font-semibold text-[#10B981]">Resposta em Voz gerada:</p>
                          <audio
                            controls
                            data-testid="wpp-sim-reply-audio"
                            src={`data:${simResult.replyAudioMime || 'audio/wav'};base64,${simResult.replyAudioBase64}`}
                            className="h-9 w-full"
                          />
                        </div>
                      )}

                      {simResult.mediaItems.map((media, mIdx) => (
                        <div key={`media-${mIdx}`} className="flex items-center gap-2.5 rounded-xl border border-slate-200 p-2 dark:border-white/15">
                          <img src={media.url} alt={media.productName || 'Produto'} className="size-12 rounded-lg object-cover" />
                          <div className="min-w-0">
                            {media.productName && <p className="truncate font-bold">{media.productName}</p>}
                            {media.priceLabel && <p className="text-[11px] text-[#10B981] font-semibold">{media.priceLabel}</p>}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* MODAL 5: FILA HUMANA & CO-PILOTO */}
              {activeDockedModal === 'human_queue' && (
                <div data-testid="wpp-human-queue-drawer" className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-500 dark:text-slate-300">
                      {waitingHumanCount} cliente(s) aguardando
                    </span>
                    <button
                      type="button"
                      onClick={() => void notificationState?.refresh?.(true)}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[#2563EB] dark:text-blue-400"
                    >
                      <RefreshCw className="size-3" />
                      Atualizar
                    </button>
                  </div>

                  {humanQueueEntries.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-slate-300 p-4 text-center text-xs text-slate-500 dark:border-white/15 dark:text-slate-300">
                      <CheckCircle2 className="mx-auto mb-1.5 size-5 text-[#10B981]" />
                      Nenhum cliente na Fila Humana agora.
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {humanQueueEntries.map((entry) => {
                        const lockKey = entry.customerPhone || entry.customerJid || entry.key;
                        const copilotDrafts = copilotDraftsByKey[entry.key] || [];
                        return (
                          <div
                            key={entry.key}
                            data-testid={`human-queue-card-${entry.key}`}
                            className="space-y-2 rounded-xl border border-slate-200 p-3 dark:border-white/15"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div>
                                <p className="text-xs font-bold">{entry.customerName}</p>
                                {entry.customerPhone && (
                                  <p className="cg-tabular text-[11px] text-slate-500 dark:text-slate-300">
                                    {entry.customerPhone}
                                  </p>
                                )}
                              </div>
                              <span className="text-[10px] font-bold text-[#FF2E54]">
                                {!entry.assumedByHuman ? 'Aguardando' : 'Em atendimento'}
                              </span>
                            </div>

                            <p className="text-[11px] text-slate-600 dark:text-slate-300">
                              "{entry.message.slice(0, 90)}"
                            </p>

                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                onClick={() => void handleLoadCopilotDrafts(entry)}
                                className="text-[11px] font-semibold text-[#2563EB] dark:text-blue-400 hover:underline"
                              >
                                {loadingDraftsKey === entry.key ? 'Gerando...' : 'Sugestões Co-Piloto'}
                              </button>
                              {!entry.assumedByHuman && (
                                <button
                                  type="button"
                                  disabled={assumingKey === entry.key}
                                  onClick={() => void handleAssumeHuman(entry)}
                                  className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-600 dark:text-amber-300"
                                >
                                  <UserCheck className="size-3" />
                                  Assumir
                                </button>
                              )}
                              <button
                                type="button"
                                disabled={resumingPhone === lockKey}
                                onClick={() => void handleResumeAi(entry.customerPhone, entry.customerJid, entry.eventId)}
                                className="inline-flex items-center gap-1 text-[11px] font-bold text-[#10B981]"
                              >
                                <Bot className="size-3" />
                                Devolver IA
                              </button>
                            </div>

                            {copilotDrafts.length > 0 && (
                              <div className="space-y-1 pt-1">
                                {copilotDrafts.map((d) => (
                                  <button
                                    key={d.id}
                                    type="button"
                                    onClick={() => void handleCopyCopilotDraft(d)}
                                    className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-left text-[11px] dark:border-white/15"
                                  >
                                    <span className="font-bold text-[#2563EB]">{d.label}: </span>
                                    <span>{copiedDraftId === d.id ? 'Copiado!' : d.text}</span>
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* MODAL 6: BIBLIOTECA DA LOJA */}
              {activeDockedModal === 'docs' && (
                <div
                  data-testid="wpp-library-dropzone"
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragOverLibrary(true);
                  }}
                  onDragLeave={() => setDragOverLibrary(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragOverLibrary(false);
                    if (e.dataTransfer?.files?.length) void handleUploadKnowledgeFiles(e.dataTransfer.files);
                  }}
                  onPaste={(e) => void handlePasteKnowledgeSnippet(e)}
                  tabIndex={0}
                  className={`space-y-3 rounded-xl border p-3 ${
                    dragOverLibrary ? 'border-[#2563EB]' : 'border-slate-200 dark:border-white/15'
                  }`}
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    accept=".txt,.md,.csv,.json,.log"
                    className="sr-only"
                    onChange={(e) => void handleUploadKnowledgeFiles(e.target.files)}
                  />
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold">{aiFiles.length} documento(s)</span>
                    <button
                      type="button"
                      data-testid="upload-wpp-ai-file-btn"
                      onClick={() => fileInputRef.current?.click()}
                      disabled={uploadingFile}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563EB] px-3 py-1.5 text-[11px] font-bold text-white"
                    >
                      <Paperclip className="size-3.5" />
                      <span>{uploadingFile ? 'Enviando...' : '+ Subir Arquivo'}</span>
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <button type="button" onClick={() => setActiveDockedModal('brain')} className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-[11px] font-semibold dark:border-white/15">Regras da Sofia</button>
                    <button type="button" onClick={() => setActiveDockedModal('antiban')} className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-[11px] font-semibold dark:border-white/15">Proteção anti-ban</button>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-300">
                    Arraste arquivos (.txt, .md, .csv) ou cole com Ctrl+V.
                  </p>
                  <ul className="space-y-1.5">
                    {aiFiles.map((f) => (
                      <li key={f.id} className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 px-2.5 py-2 text-xs dark:border-white/15">
                        <span className="flex min-w-0 items-center gap-2 truncate">
                          <FileText className="size-3.5 shrink-0 text-[#2563EB]" />
                          <span className="truncate">{f.title}</span>
                        </span>
                        <button
                          type="button"
                          onClick={() => void handleRemoveFile(f.id)}
                          aria-label={`Remover ${f.title}`}
                          className="text-slate-400 hover:text-red-500"
                        >
                          <Trash2 className="size-3.5" />
                        </button>
                      </li>
                    ))}
                  </ul>
                  <LibraryPanel owner={effectiveUserId} />
                </div>
              )}

              {/* MODAL 7: CONEXÃO, SOM & STATUS */}
              {activeDockedModal === 'connection' && (
                <div className="space-y-3" data-testid="wpp-connection-status-modal">
                  <div className="rounded-xl border border-slate-200 p-3 text-xs dark:border-white/15 space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-bold">Estado da Sessão</span>
                      <span
                        data-testid="wpp-ai-connection-pill"
                        className={`font-bold ${isLive ? 'text-[#10B981]' : 'text-amber-500'}`}
                      >
                        {isLive ? 'WhatsApp Conectado' : 'Aguardando QR Code'}
                      </span>
                    </div>
                    {formattedPhone && (
                      <p className="cg-tabular text-[11px] text-slate-500 dark:text-slate-300">
                        Número: {formattedPhone}
                      </p>
                    )}
                    <p className="text-[11px] text-slate-500 dark:text-slate-300">
                      Atendimento automático: {ollamaOnline || cloudAiAvailable ? 'Ativo' : 'Offline'}
                      {creditBalance !== null ? ` · Saldo: ${creditBalance} cr` : ''}
                      {responderStatus.active ? ` · Ativo (${responderStatus.repliedCount} env.)` : ''}
                    </p>
                  </div>

                  <div className="flex flex-col gap-2">
                    <button
                      type="button"
                      data-testid="wpp-sound-mute-toggle"
                      onClick={toggleSoundMute}
                      className="flex min-h-[38px] items-center justify-between rounded-xl border border-slate-200 px-3 text-xs font-semibold dark:border-white/15"
                    >
                      <span className="flex items-center gap-2">
                        {soundMuted ? <VolumeX className="size-4 text-slate-400" /> : <Volume2 className="size-4 text-[#2563EB]" />}
                        <span>Alertas Sonoros</span>
                      </span>
                      <span>{soundMuted ? 'Mudo' : 'Ativo'}</span>
                    </button>

                    <button
                      type="button"
                      data-testid="wpp-auto-repair-btn"
                      disabled={repairingWhatsapp}
                      onClick={() => void handleAutoRepairWhatsapp()}
                      className="flex min-h-[38px] items-center gap-2 rounded-xl border border-slate-200 px-3 text-xs font-semibold dark:border-white/15"
                    >
                      <Wrench className={`size-4 ${repairingWhatsapp ? 'animate-spin' : ''}`} />
                      <span>{repairingWhatsapp ? 'Reparando...' : 'Reparar WhatsApp Web'}</span>
                    </button>

                    <button
                      type="button"
                      data-testid="wpp-fullscreen-toggle-btn"
                      onClick={() => setWhatsappFullscreen((prev) => !prev)}
                      className="flex min-h-[38px] items-center gap-2 rounded-xl border border-slate-200 px-3 text-xs font-semibold dark:border-white/15"
                    >
                      {whatsappFullscreen ? <Minimize2 className="size-4" /> : <Maximize2 className="size-4" />}
                      <span>{whatsappFullscreen ? 'Sair da Tela Cheia' : 'Expandir Tela Cheia'}</span>
                    </button>

                    <button
                      type="button"
                      data-testid="recheck-wpp-ai-connection"
                      disabled={loadingAi}
                      onClick={() => void loadAiContext()}
                      className="flex min-h-[38px] items-center gap-2 rounded-xl border border-slate-200 px-3 text-xs font-semibold dark:border-white/15"
                    >
                      <RefreshCw className={`size-4 ${loadingAi ? 'animate-spin' : ''}`} />
                      <span>Atualizar Status & IA</span>
                    </button>

                    {isLive && (
                      <ActionButton
                        variant="secondary"
                        size={44}
                        leftIcon={<Unplug className="size-4" aria-hidden="true" />}
                        onClick={() => {
                          setActiveDockedModal('none');
                          setDisconnectModalOpen(true);
                        }}
                      >
                        Desconectar WhatsApp
                      </ActionButton>
                    )}
                  </div>
                </div>
              )}
            </div>
          </m.div>
        )}
      </AnimatePresence>

      {connectionError && (
        <div className="ml-[88px] mr-4 mt-3 rounded-xl border border-red-200 dark:border-red-500/30 bg-red-50 dark:bg-red-500/15 px-4 py-2.5 text-xs font-medium text-red-700 dark:text-red-300 sm:mr-6">
          {connectionError}
        </div>
      )}

      {/* Workspace Principal Limpo (sem barra de topo, com respiro à esquerda para a pílula vertical) */}
      <div
        className={
          whatsappFullscreen
            ? 'fixed inset-0 z-40 flex min-w-0 flex-col overflow-hidden bg-white dark:bg-[#18181B] pl-[88px]'
            : 'flex flex-1 min-h-0 min-w-0 flex-col pl-[88px] pr-3 pb-3 pt-2 sm:pr-6 sm:pb-5'
        }
      >
        <div
          data-testid="wpp-real-preview-frame"
          className="flex-1 min-h-[600px] overflow-hidden rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#222226]"
        >
          {initialLoading && !data && !desktopBridge?.isDesktop ? (
            <div className="p-5">
              <SkeletonBlock width="100%" height="560px" rounded="xl" />
            </div>
          ) : (
            <RealWhatsAppWeb
              userId={effectiveUserId}
              connected={isLive}
              onOpenConnection={() => void refreshStatus()}
              onIdentity={handleBrowserIdentity}
            />
          )}
        </div>
      </div>

      <DisconnectConfirmModal
        open={disconnectModalOpen}
        onOpenChange={setDisconnectModalOpen}
        owner={effectiveUserId}
        phoneLabel={formattedPhone}
        onDisconnected={() => {
          setEmbeddedIdentity(null);
          void refreshStatus();
        }}
      />
    </div>
  );
}
