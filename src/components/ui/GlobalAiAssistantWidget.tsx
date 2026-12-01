import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  ChevronRight,
  Layers,
  LifeBuoy,
  Loader2,
  Paperclip,
  Play,
  Send,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { authenticatedFetch } from '@/services/supabase-client';
import { toggleDocumentTheme } from '@/utils/themeLogos';
import { useToast } from './ToastProvider';
import { GLOBAL_AI_ACTION_CATALOG } from '../../../shared/global-ai-actions.mjs';

export interface GlobalAiAssistantWidgetProps {
  userId?: string;
  activeTab: string;
  isOnboarding?: boolean;
  storeName?: string;
  publicStoreUrl?: string;
  creditBalance: number;
  onOpenSupport: () => void;
  onOpenPreview?: () => void;
  onNavigateTab: (tab: 'store' | 'whatsapp' | 'settings' | 'admin') => void;
  onRefreshData?: () => void;
}

interface GlobalChatMessage {
  role: 'assistant' | 'user';
  text: string;
  costNote?: string;
  steps?: string[];
  attachmentName?: string;
}

type ActionCategoryFilter = 'all' | 'catalogo' | 'vitrine' | 'whatsapp' | 'sistema';

const CATEGORY_LABELS: ReadonlyArray<{ id: ActionCategoryFilter; label: string }> = [
  { id: 'all', label: 'Tudo' },
  { id: 'catalogo', label: 'Catálogo' },
  { id: 'vitrine', label: 'Vitrine' },
  { id: 'whatsapp', label: 'WhatsApp' },
  { id: 'sistema', label: 'App & Tema' },
];

const CONTEXTUAL_CHIPS: Record<string, string[]> = {
  onboarding: [
    'Preencher meu onboarding para loja de eletrônicos com 4 produtos reais',
    'Fazer diagnóstico completo da minha loja, fotos, Pix e WhatsApp',
    'Alternar tema entre claro e escuro agora',
  ],
  store: [
    'Fazer diagnóstico completo da minha loja, fotos, Pix e WhatsApp',
    'Abrir a prévia da minha vitrine agora',
    'Baixar minha vitrine em arquivo .ZIP agora',
  ],
  whatsapp: [
    'Abrir o Simulador Multimodal no WhatsApp',
    'Ativar resposta em áudio (TTS) e deixar o atendente mais direto no WhatsApp',
    'Gerar e ativar as 30 mensagens do WhatsApp da minha vitrine',
  ],
  settings: [
    'Configurar proteção anti-ban com 3 envios por 15s e máximo de 2 balões',
    'Alternar tema entre claro e escuro agora',
    'Copiar o link público da minha vitrine',
  ],
};

export function GlobalAiAssistantWidget({
  userId,
  activeTab,
  isOnboarding = false,
  storeName,
  publicStoreUrl,
  creditBalance,
  onOpenSupport,
  onOpenPreview,
  onNavigateTab,
  onRefreshData,
}: GlobalAiAssistantWidgetProps) {
  const { showToast } = useToast();
  const storageKey = `cg_global_ai_msgs_${userId || 'anon'}`;
  const [open, setOpen] = useState(false);
  const [catalogOpen, setCatalogOpen] = useState(false);
  const [catalogFilter, setCatalogFilter] = useState<ActionCategoryFilter>('all');
  const [dockSide, setDockSide] = useState<'left' | 'right'>('left');
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [attachedFile, setAttachedFile] = useState<{ name: string; textSnippet: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const [messages, setMessages] = useState<GlobalChatMessage[]>(() => {
    if (typeof window === 'undefined') return [];
    try {
      const raw = window.localStorage.getItem(storageKey);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.slice(-12) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(messages.slice(-12)));
    } catch {
      // Ignore storage quota restrictions
    }
  }, [messages, storageKey]);

  // Ctrl+J toggle global em qualquer tela
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'j') {
        e.preventDefault();
        setOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const greetingText = `IA Unificada ativa em todas as telas${storeName ? ` (${storeName})` : ''}. Navegação, scripts na tela, tema e diagnóstico custam 0 cr; alterações no catálogo ou WhatsApp custam 0,5 cr. Saldo: ${creditBalance.toLocaleString('pt-BR', { maximumFractionDigits: 2 })} cr.`;

  const chipKey = isOnboarding ? 'onboarding' : activeTab;
  const chips = useMemo(() => CONTEXTUAL_CHIPS[chipKey] || CONTEXTUAL_CHIPS.store, [chipKey]);
  const filteredActions = useMemo(
    () =>
      catalogFilter === 'all'
        ? GLOBAL_AI_ACTION_CATALOG
        : GLOBAL_AI_ACTION_CATALOG.filter((a) => a.category === catalogFilter),
    [catalogFilter],
  );

  const handleAttachFile = async (file: File | null | undefined) => {
    if (!file) return;
    try {
      const isTextLike = /\.(csv|txt|json|md|tsv|xml|html)$/i.test(file.name) || file.type.startsWith('text/');
      const snippet = isTextLike
        ? (await file.text()).slice(0, 1200)
        : `Arquivo ${file.name} (${Math.round(file.size / 1024)} KB, tipo ${file.type || 'binário'})`;
      setAttachedFile({ name: file.name, textSnippet: snippet });
    } catch {
      setAttachedFile({ name: file.name, textSnippet: `Arquivo ${file.name}` });
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const executeClientScriptEvents = (events: Array<Record<string, unknown>>) => {
    for (const ev of events) {
      const type = String(ev?.type || '');
      if (type === 'onboarding-fill' && ev.payload) {
        window.dispatchEvent(new CustomEvent('companygen:onboarding-fill', { detail: ev.payload }));
      } else if (type === 'navigate-tab' && ev.tab) {
        const target = String(ev.tab);
        if (target === 'store' || target === 'whatsapp' || target === 'settings' || target === 'admin') {
          onNavigateTab(target);
        }
      } else if (type === 'open-preview') {
        onOpenPreview?.();
      } else if (type === 'toggle-theme') {
        const themeArg = String(ev.theme || 'toggle');
        toggleDocumentTheme(themeArg === 'dark' ? true : themeArg === 'light' ? false : undefined);
      } else if (type === 'open-whatsapp-tool') {
        onNavigateTab('whatsapp');
        const modalId = String(ev.modalId || 'simulator');
        window.setTimeout(() => {
          window.dispatchEvent(new CustomEvent('companygen:wpp-open-modal', { detail: { modalId } }));
        }, 120);
      } else if (type === 'copy-store-link') {
        const urlToCopy =
          publicStoreUrl ||
          (typeof window !== 'undefined' ? `${window.location.origin}/?view=store&u=${encodeURIComponent(userId || '')}` : '');
        if (urlToCopy && navigator.clipboard?.writeText) {
          void navigator.clipboard.writeText(urlToCopy).catch(() => {});
        }
        showToast({ type: 'success', message: 'Link público da vitrine copiado!' });
      } else if (type === 'trigger-zip-download') {
        onNavigateTab('store');
        window.setTimeout(() => {
          window.dispatchEvent(new CustomEvent('companygen:download-zip'));
        }, 140);
      } else if (type === 'open-support') {
        setOpen(false);
        onOpenSupport();
      } else if (type === 'refresh-profile') {
        onRefreshData?.();
      }
    }
  };

  const handleAsk = async (raw: string) => {
    const q = raw.trim();
    if ((!q && !attachedFile) || busy) return;
    if (/^(?:abrir\s+)?(?:chamado|suporte)$/i.test(q)) {
      setOpen(false);
      onOpenSupport();
      return;
    }

    const currentAttachment = attachedFile;
    setMessages((prev) => [
      ...prev.slice(-11),
      { role: 'user', text: q || `Analisar arquivo: ${currentAttachment?.name}`, attachmentName: currentAttachment?.name },
    ]);
    setInput('');
    setAttachedFile(null);
    setCatalogOpen(false);
    setBusy(true);
    try {
      const res = await authenticatedFetch(
        '/api/ai/global-command',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            prompt: q || `Analisar anexo ${currentAttachment?.name}`,
            activeTab: chipKey,
            ...(currentAttachment ? { attachments: [currentAttachment] } : {}),
          }),
        },
        userId,
      );
      const data = await res.json().catch(() => null);
      if (typeof data?.balanceAfter === 'number') {
        try {
          window.dispatchEvent(
            new CustomEvent('companygen:credits-updated', { detail: { balance: data.balanceAfter } }),
          );
        } catch {}
      }
      if (!res.ok || !data?.ok) {
        throw new Error(String(data?.message || data?.error || 'A IA não conseguiu executar agora.'));
      }

      const events = Array.isArray(data.clientEvents) ? (data.clientEvents as Array<Record<string, unknown>>) : [];
      executeClientScriptEvents(events);

      const costLabel =
        Number(data.debited || 0) > 0
          ? `-${data.debited} cr${typeof data.balanceAfter === 'number' ? ` · Saldo: ${data.balanceAfter} cr` : ''}`
          : '0 cr (grátis)';
      const steps = Array.isArray(data.stepsExecuted) ? (data.stepsExecuted as string[]) : undefined;
      setMessages((prev) => [
        ...prev.slice(-11),
        {
          role: 'assistant',
          text: String(data.assistantMessage || 'Ação concluída!'),
          costNote: costLabel,
          ...(steps && steps.length > 0 ? { steps } : {}),
        },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev.slice(-11),
        {
          role: 'assistant',
          text: err instanceof Error ? err.message : 'Erro ao executar comando (0 cr cobrados).',
          costNote: '0 cr',
        },
      ]);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className={cn(
        'fixed z-40 md:bottom-5',
        isOnboarding ? 'top-16 right-3 md:top-auto' : 'bottom-20',
        isOnboarding
          ? dockSide === 'right' ? 'md:right-5' : 'md:right-auto md:left-5'
          : dockSide === 'right' ? 'right-3 md:right-5' : 'left-3 md:left-5',
      )}
    >
      {open ? (
        <div
          data-testid="global-ai-assistant-panel"
          className="mb-3 flex w-[360px] max-w-[calc(100vw-24px)] flex-col overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white text-[#09090B] shadow-lg sm:w-[420px] dark:border-white/15 dark:bg-[#222226] dark:text-white"
        >
          <div className="flex items-center justify-between border-b border-[#E2E8F0] bg-white px-3.5 py-2.5 dark:border-white/10 dark:bg-[#222226]">
            <div className="flex items-center gap-2">
              <Sparkles className="size-4 text-[#09090B] dark:text-emerald-400" aria-hidden="true" />
              <span className="text-xs font-extrabold tracking-tight">IA Global · Ctrl+J</span>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                data-testid="global-ai-catalog-toggle"
                onClick={() => setCatalogOpen((v) => !v)}
                className={cn(
                  'inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[10.5px] font-bold transition',
                  catalogOpen
                    ? 'border-[#2563EB] bg-[#2563EB] text-white'
                    : 'border-[#E2E8F0] bg-[#F8FAFC] text-[#09090B] hover:border-[#09090B]/30 dark:border-white/15 dark:bg-[#2A2A2F] dark:text-white',
                )}
              >
                <Layers className="size-3" aria-hidden="true" />
                <span>Leque ({GLOBAL_AI_ACTION_CATALOG.length})</span>
              </button>
              <span className="rounded-md border border-[#E2E8F0] bg-[#F8FAFC] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#475569] dark:border-white/15 dark:bg-[#2A2A2F] dark:text-slate-200">
                {creditBalance.toLocaleString('pt-BR', { maximumFractionDigits: 2 })} cr
              </span>
              <button
                type="button"
                data-testid="global-ai-flip-side-btn"
                title="Mudar IA de lado na tela"
                onClick={() => setDockSide((s) => (s === 'left' ? 'right' : 'left'))}
                className="rounded-lg p-1 text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#09090B] dark:text-slate-300 dark:hover:bg-white/10"
              >
                <ArrowLeftRight className="size-3.5" />
              </button>
              {messages.length > 0 ? (
                <button
                  type="button"
                  title="Limpar histórico da conversa"
                  onClick={() => setMessages([])}
                  className="rounded-lg p-1 text-[#64748B] hover:bg-[#F1F5F9] hover:text-red-600 dark:text-slate-300 dark:hover:bg-white/10"
                >
                  <Trash2 className="size-3.5" />
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Minimizar IA Global"
                className="rounded-lg p-1 text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#09090B] dark:text-slate-300 dark:hover:bg-white/10"
              >
                <X className="size-4" />
              </button>
            </div>
          </div>

          {catalogOpen ? (
            <div data-testid="global-ai-action-catalog" className="flex flex-col border-b border-[#E2E8F0] bg-[#F8FAFC] dark:border-white/10 dark:bg-[#18181B]">
              <div className="flex items-center gap-1 overflow-x-auto border-b border-[#E2E8F0] px-3 py-2 dark:border-white/10">
                {CATEGORY_LABELS.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    data-testid={`global-ai-cat-${cat.id}`}
                    onClick={() => setCatalogFilter(cat.id)}
                    className={cn(
                      'shrink-0 rounded-full px-2.5 py-1 text-[10.5px] font-bold transition',
                      catalogFilter === cat.id
                        ? 'bg-[#09090B] text-white dark:bg-white dark:text-[#09090B]'
                        : 'bg-white text-[#475569] hover:text-[#09090B] dark:bg-[#222226] dark:text-slate-300 dark:hover:text-white',
                    )}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>
              <div className="max-h-72 space-y-2 overflow-y-auto p-3 text-xs">
                {filteredActions.map((act) => (
                  <div
                    key={act.id}
                    data-testid={`global-ai-action-${act.id}`}
                    className="rounded-xl border border-[#E2E8F0] bg-white p-2.5 dark:border-white/10 dark:bg-[#222226]"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-[11.5px] font-bold">{act.label}</p>
                        <p className="mt-0.5 text-[10.5px] text-[#64748B] dark:text-slate-300">{act.description}</p>
                      </div>
                      <span className="shrink-0 rounded-md border border-[#E2E8F0] px-1.5 py-0.5 font-mono text-[9.5px] font-bold text-[#10B981] dark:border-white/15">
                        {act.costLabel}
                      </span>
                    </div>
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-1.5 border-t border-slate-100 pt-1.5 dark:border-white/10">
                      <span className="truncate font-mono text-[9.5px] text-[#2563EB] dark:text-blue-400">
                        {act.scriptLabel}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setInput(act.promptTemplate);
                            setCatalogOpen(false);
                            window.setTimeout(() => inputRef.current?.focus(), 40);
                          }}
                          className="inline-flex items-center gap-0.5 rounded-lg border border-[#E2E8F0] px-2 py-1 text-[10px] font-semibold hover:bg-[#F1F5F9] dark:border-white/15 dark:hover:bg-white/10"
                        >
                          <ChevronRight className="size-3" />
                          <span>Usar prompt</span>
                        </button>
                        {act.costLabel === '0 cr' && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleAsk(act.promptTemplate)}
                            className="inline-flex items-center gap-1 rounded-lg bg-[#09090B] px-2 py-1 text-[10px] font-bold text-white hover:bg-[#18181B] dark:bg-white dark:text-[#09090B]"
                          >
                            <Play className="size-2.5" />
                            <span>Executar</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="max-h-64 space-y-2.5 overflow-y-auto bg-[#F8FAFC] p-3 text-xs dark:bg-[#18181B]">
              <div className="mr-4 rounded-xl border border-[#E2E8F0] bg-white px-3 py-2.5 leading-relaxed dark:border-white/10 dark:bg-[#222226]">
                <p>{greetingText}</p>
              </div>
              {messages.map((m, idx) => (
                <div
                  key={idx}
                  className={cn(
                    'rounded-xl px-3 py-2.5 leading-relaxed',
                    m.role === 'user'
                      ? 'ml-6 bg-[#09090B] text-white dark:bg-[#2A2A2F]'
                      : 'mr-4 border border-[#E2E8F0] bg-white text-[#09090B] dark:border-white/10 dark:bg-[#222226] dark:text-white',
                  )}
                >
                  {m.attachmentName ? (
                    <span className="mb-1 inline-flex items-center gap-1 rounded bg-white/15 px-1.5 py-0.5 text-[10px]">
                      <Paperclip className="size-2.5" />
                      {m.attachmentName}
                    </span>
                  ) : null}
                  <p>{m.text}</p>
                  {m.steps && m.steps.length > 0 ? (
                    <ul className="mt-1.5 space-y-0.5 border-t border-slate-100 pt-1 text-[10.5px] text-emerald-700 dark:border-white/10 dark:text-emerald-400">
                      {m.steps.map((st, sIdx) => (
                        <li key={sIdx}>✓ {st}</li>
                      ))}
                    </ul>
                  ) : null}
                  {m.costNote ? (
                    <span className="mt-1 inline-block text-[10px] font-semibold text-[#64748B] dark:text-slate-300">
                      {m.costNote}
                    </span>
                  ) : null}
                </div>
              ))}
              {busy ? (
                <div
                  data-testid="global-ai-running-log"
                  className="mr-4 flex items-center gap-2 rounded-xl border border-[#E2E8F0] bg-white px-3 py-2 text-xs text-[#64748B] dark:border-white/10 dark:bg-[#222226] dark:text-slate-300"
                >
                  <Loader2 className="size-3.5 animate-spin text-[#09090B] dark:text-white" />
                  <span>Executando script no app ({chipKey})...</span>
                </div>
              ) : null}
            </div>
          )}

          <div className="flex flex-wrap gap-1.5 border-t border-[#E2E8F0] bg-white px-3 py-2 dark:border-white/10 dark:bg-[#222226]">
            {chips.map((chip) => (
              <button
                key={chip}
                type="button"
                disabled={busy}
                onClick={() => void handleAsk(chip)}
                className="rounded-full border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-1 text-[10.5px] font-medium text-[#475569] hover:border-[#09090B]/30 hover:text-[#09090B] dark:border-white/15 dark:bg-[#2A2A2F] dark:text-slate-200 dark:hover:text-white"
              >
                {chip}
              </button>
            ))}
          </div>

          {attachedFile ? (
            <div className="flex items-center justify-between border-t border-[#E2E8F0] bg-[#EFF6FF] px-3 py-1.5 text-[11px] font-semibold text-[#1D4ED8] dark:border-white/10 dark:bg-[#2A2A2F] dark:text-blue-300">
              <span className="truncate">Anexo: {attachedFile.name}</span>
              <button type="button" onClick={() => setAttachedFile(null)} className="ml-2 text-xs font-bold">
                Remover
              </button>
            </div>
          ) : null}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleAsk(input);
            }}
            className="flex items-center gap-1.5 border-t border-[#E2E8F0] bg-white p-2.5 dark:border-white/10 dark:bg-[#222226]"
          >
            <input
              ref={fileInputRef}
              type="file"
              className="hidden"
              onChange={(e) => void handleAttachFile(e.target.files?.[0])}
            />
            <button
              type="button"
              data-testid="global-ai-attach-btn"
              title="Anexar planilha ou arquivo para a IA ler"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl border border-[#E2E8F0] text-[#475569] hover:bg-[#F8FAFC] hover:text-[#09090B] dark:border-white/15 dark:text-slate-300 dark:hover:bg-white/10"
            >
              <Paperclip className="size-3.5" />
            </button>
            <input
              ref={inputRef}
              type="text"
              data-testid="global-ai-input"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Peça qualquer ação ou script..."
              className="min-w-0 flex-1 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-xs text-[#09090B] placeholder:text-[#94A3B8] focus:border-[#09090B] focus:bg-white focus:outline-none dark:border-white/15 dark:bg-[#18181B] dark:text-white dark:placeholder:text-slate-400"
            />
            <button
              type="submit"
              disabled={busy}
              aria-label="Executar comando na IA Global"
              className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl bg-[#09090B] text-white hover:bg-[#18181B] disabled:opacity-50 dark:border dark:border-white/20 dark:bg-[#2A2A2F]"
            >
              <Send className="size-3.5" />
            </button>
            <button
              type="button"
              title="Abrir suporte humano"
              onClick={() => {
                setOpen(false);
                onOpenSupport();
              }}
              className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl border border-[#E2E8F0] text-[#475569] hover:bg-[#F8FAFC] hover:text-[#09090B] dark:border-white/15 dark:text-slate-300 dark:hover:bg-white/10"
            >
              <LifeBuoy className="size-3.5" />
            </button>
          </form>
        </div>
      ) : null}

      <button
        type="button"
        data-testid="global-ai-assistant-btn"
        aria-label="Abrir IA Global"
        onClick={() => setOpen((v) => !v)}
        className="inline-flex min-h-[38px] items-center gap-2 rounded-full border border-[#09090B] bg-[#09090B]/95 px-3 py-2 text-xs font-semibold text-white shadow-xs backdrop-blur-xs transition hover:bg-[#18181B] sm:min-h-[42px] sm:px-4 dark:border-white/20 dark:bg-[#222226]"
      >
        <Sparkles className="size-3.5" aria-hidden="true" />
        <span className="hidden sm:inline">IA Global</span>
      </button>
    </div>
  );
}
