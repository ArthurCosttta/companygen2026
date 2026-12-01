import * as React from 'react';
import {
  ArrowLeft,
  Coins,
  Download,
  Eye,
  Loader2,
  Monitor,
  Moon,
  RefreshCw,
  Send,
  Smartphone,
  Sparkles,
  Sun,
  Wand2,
} from 'lucide-react';
import { useToast } from '@/components/ui';
import { cn } from '@/lib/utils';
import type { BusinessProfile } from '@/schemas/profile.schema';
import type { ProfileSnapshot } from '@/services/profile-service';
import { useCgStorefrontCompiler } from '@/hooks/useCgStorefrontCompiler';
import { authenticatedFetch } from '@/services/supabase-client';
import { validateAndOptimizeImageFile } from '@/utils/imageOptimize';
import { toggleDocumentTheme, useDocumentDarkMode } from '@/utils/themeLogos';
import { buildFaithfulStorefrontZip } from './storefront-zip-builder';

export interface Cg1StorefrontEditorViewProps {
  profile: BusinessProfile;
  ownerId?: string;
  creditBalance?: number;
  onProfileUpdated?: (snap: ProfileSnapshot) => void;
  onBackToDashboard?: () => void;
  onOpenPreviewScreen?: () => void;
  onOpenCheckout?: () => void;
}

export function Cg1StorefrontEditorView({
  profile,
  ownerId,
  creditBalance,
  onBackToDashboard,
  onOpenPreviewScreen,
  onOpenCheckout,
}: Cg1StorefrontEditorViewProps) {
  const { showToast } = useToast();
  const isDark = useDocumentDarkMode();
  const {
    stateDoc,
    compiling,
    generatingSlot,
    error,
    refreshState,
    compileNow,
    generateSlot,
    uploadSlot,
    applyDelta,
  } = useCgStorefrontCompiler(true, ownerId);

  const iframeRef = React.useRef<HTMLIFrameElement | null>(null);
  const slotFileInputRef = React.useRef<HTMLInputElement | null>(null);
  const pendingSlotRef = React.useRef<string>('');

  const [viewport, setViewport] = React.useState<'desktop' | 'mobile'>('desktop');
  const [activeRoute, setActiveRoute] = React.useState('home');
  const [aiBarOpen, setAiBarOpen] = React.useState(false);
  const [aiPrompt, setAiPrompt] = React.useState('');
  const [applyingAi, setApplyingAi] = React.useState(false);
  const [exportingZip, setExportingZip] = React.useState(false);
  const [refreshingWhatsapp, setRefreshingWhatsapp] = React.useState(false);

  const brandName = profile.business?.name?.trim() || 'Minha Loja';

  const editorHtml = React.useMemo(() => {
    const raw = stateDoc?.htmlEditor || stateDoc?.htmlPublic || '';
    if (!raw || typeof window === 'undefined') return raw;
    try {
      return raw.replace(/(src=["'])(\/api\/store-molde\/)/gi, `$1${window.location.origin}$2`);
    } catch {
      return raw;
    }
  }, [stateDoc?.htmlEditor, stateDoc?.htmlPublic]);
  const extraPages = stateDoc?.extraPages || {};
  const displayedHtml = activeRoute in extraPages ? extraPages[activeRoute] : editorHtml;

  React.useEffect(() => {
    if (!editorHtml) return;
    const onMessage = (ev: MessageEvent) => {
      if (
        typeof window !== 'undefined' &&
        ev.origin &&
        ev.origin !== 'null' &&
        ev.origin !== window.location.origin
      ) {
        return;
      }
      const d = ev?.data;
      if (!d || typeof d !== 'object') return;
      if (d.type === 'cg:route-changed' && typeof d.routeId === 'string') {
        setActiveRoute(d.routeId || 'home');
      } else if (d.type === 'cg:slot-action' && typeof d.slotId === 'string') {
        if (d.action === 'upload') {
          pendingSlotRef.current = d.slotId;
          slotFileInputRef.current?.click();
        } else if (d.action === 'generate') {
          void generateSlot(d.slotId).then((res) => {
            if (res) {
              showToast({ type: 'success', message: 'Imagem gerada e aplicada ao espaço!' });
            }
          });
        }
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [editorHtml, generateSlot, showToast]);

  const pages = React.useMemo(() => {
    const list = [{ slug: 'home', title: 'Principal' }];
    const seen = new Set(['home']);
    for (const pg of stateDoc?.pages || []) {
      const slug = String(pg?.slug || pg?.id || '').trim();
      if (!slug || seen.has(slug)) continue;
      seen.add(slug);
      list.push({ slug, title: String(pg?.title || slug) });
    }
    for (const filename of Object.keys(stateDoc?.extraPages || {})) {
      if (seen.has(filename)) continue;
      seen.add(filename);
      list.push({ slug: filename, title: filename.replace(/\.html$/i, '').replace(/-/g, ' ') });
    }
    return list;
  }, [stateDoc?.pages, stateDoc?.extraPages]);

  const handleSelectPage = (slug: string) => {
    setActiveRoute(slug);
    if (!(slug in extraPages)) iframeRef.current?.contentWindow?.postMessage({ type: 'cg:navigate-route', routeId: slug }, '*');
  };

  const handleApplyAiPrompt = async (ev: React.FormEvent) => {
    ev.preventDefault();
    const clean = aiPrompt.trim();
    if (!clean || applyingAi || !stateDoc) return;
    setApplyingAi(true);
    try {
      await applyDelta({
        schemaVersion: 'cg/1.0',
        storeId: stateDoc.storeId,
        baseRevision: stateDoc.baseRevision,
        pageId: activeRoute === 'home' ? 'home' : activeRoute,
        sectionId: 'home_hero',
        status: 'ready',
        question: null,
        ops: [{ op: 'set_text', target: 'hero_title_home', text: clean }],
      });
      setAiPrompt('');
      setAiBarOpen(false);
      showToast({ type: 'success', message: 'Ajuste aplicado diretamente na vitrine!' });
    } catch (err) {
      showToast({
        type: 'error',
        message: err instanceof Error ? err.message : 'Não foi possível aplicar ajuste na vitrine.',
      });
    } finally {
      setApplyingAi(false);
    }
  };

  const handleDownloadZip = async () => {
    if (exportingZip) return;
    setExportingZip(true);
    try {
      const res = await buildFaithfulStorefrontZip({ profile, owner: ownerId, stateDoc });
      if (!res?.blob || res.blob.size === 0) {
        throw new Error('O pacote .ZIP gerado veio vazio. Tente novamente.');
      }
      const url = URL.createObjectURL(res.blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = res.filename || 'vitrine-loja.zip';
      a.rel = 'noopener';
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 60000);
      showToast({
        type: res.draft ? 'amber' : 'success',
        message: res.draft
          ? `Rascunho baixado (${res.filename}). ${profile.publishedStore?.published ? 'Atualize' : 'Publique'} a vitrine antes de hospedar esta cópia.`
          : `Vitrine exportada (${res.filename} · ${res.fileCount} arquivos)!`,
      });
    } catch (err) {
      showToast({
        type: 'error',
        message: err instanceof Error ? err.message : 'Erro ao exportar .ZIP.',
      });
    } finally {
      setExportingZip(false);
    }
  };

  const handleDownloadWhatsappPack = () => {
    if (!stateDoc?.whatsappPack || stateDoc.staleWhatsapp) return;
    const url = URL.createObjectURL(new Blob([JSON.stringify(stateDoc.whatsappPack, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'whatsapp-pack.json';
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 60000);
  };

  const handleRefreshWhatsappPack = async () => {
    if (refreshingWhatsapp) return;
    setRefreshingWhatsapp(true);
    try {
      const response = await authenticatedFetch('/api/pipeline/whatsapp-pack', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}',
      }, ownerId);
      const data = await response.json().catch(() => null);
      if (!response.ok || !data?.ok) throw new Error(data?.error || 'Não foi possível atualizar o Pack WhatsApp.');
      await refreshState();
      showToast({ type: 'success', message: 'Pack WhatsApp atualizado a partir da vitrine e do catálogo atuais.' });
    } catch (error) {
      showToast({ type: 'error', message: error instanceof Error ? error.message : 'Falha ao atualizar Pack WhatsApp.' });
    } finally {
      setRefreshingWhatsapp(false);
    }
  };

  const formattedCredits =
    typeof creditBalance === 'number'
      ? Number.isInteger(creditBalance)
        ? String(creditBalance)
        : creditBalance.toFixed(1).replace('.', ',')
      : '0';

  return (
    <div
      data-testid="cg1-visual-editor"
      className="flex min-h-dvh w-full flex-col bg-[#F8FAFC] text-[#09090B] dark:bg-[#09090B] dark:text-white"
    >
      <input
        ref={slotFileInputRef}
        type="file"
        data-testid="cg1-editor-slot-file-input"
        accept="image/png,image/jpeg,image/webp,image/gif"
        className="sr-only"
        onChange={async (ev) => {
          const file = ev.target.files?.[0];
          const slotId = pendingSlotRef.current;
          ev.target.value = '';
          if (!file || !slotId) return;
          try {
            const optimized = await validateAndOptimizeImageFile(file, {
              maxDimension: 1200,
              quality: 0.85,
            });
            const res = await uploadSlot(slotId, optimized.dataUrl);
            if (res) {
              showToast({ type: 'success', message: 'Foto salva e aplicada na vitrine!' });
            } else {
              showToast({ type: 'error', message: 'Não foi possível salvar essa imagem agora.' });
            }
          } catch (err) {
            showToast({
              type: 'error',
              message: err instanceof Error ? err.message : 'Formato de imagem inválido.',
            });
          }
        }}
      />

      {/* Barra Central Flutuante Unificada (mesma estética limpa do app) */}
      <div className="sticky top-0 z-40 mx-auto flex w-full max-w-[1360px] flex-col items-center px-3 pt-3 pb-2">
        <nav
          data-testid="cg1-editor-top-pill"
          aria-label="Controles do editor da vitrine"
          className="flex max-w-full flex-wrap items-center justify-center gap-1 rounded-full border border-[#CBD5E1] bg-white p-1.5 shadow-[0_10px_30px_rgba(15,23,42,0.10)] dark:border-white/15 dark:bg-[#18181B]"
        >
          {onBackToDashboard ? (
            <>
              <button
                type="button"
                data-testid="cg1-editor-back-btn"
                onClick={onBackToDashboard}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-[12px] font-bold text-[#09090B] transition-colors hover:bg-[#F1F5F9] hover:text-[#2563EB] dark:text-white dark:hover:bg-white/10"
              >
                <ArrowLeft className="size-3.5" aria-hidden="true" />
                <span>Minha Loja</span>
              </button>
              <span className="h-4 w-px shrink-0 bg-[#E2E8F0] dark:bg-white/15" aria-hidden="true" />
            </>
          ) : null}

          {pages.length > 1 ? (
            <div className="flex items-center gap-1 px-1">
              {pages.map((pg) => (
                <button
                  key={pg.slug}
                  type="button"
                  onClick={() => handleSelectPage(pg.slug)}
                  className={cn(
                    'rounded-full px-2.5 py-1 text-[11.5px] font-bold transition-colors',
                    activeRoute === pg.slug
                      ? 'bg-[#09090B] text-white dark:bg-white dark:text-[#09090B]'
                      : 'text-[#475569] hover:bg-[#F1F5F9] dark:text-slate-300 dark:hover:bg-white/10',
                  )}
                >
                  {pg.title}
                </button>
              ))}
              <span className="mx-0.5 h-4 w-px shrink-0 bg-[#E2E8F0] dark:bg-white/15" aria-hidden="true" />
            </div>
          ) : null}

          {stateDoc?.whatsappPack && !stateDoc.staleWhatsapp ? (
            <button type="button" onClick={handleDownloadWhatsappPack} className="rounded-full px-2.5 py-1 text-[11.5px] font-bold text-[#1D4ED8] hover:bg-[#EFF6FF]">
              Pack WhatsApp
            </button>
          ) : null}
          {stateDoc?.staleWhatsapp ? (
            <button type="button" disabled={refreshingWhatsapp || stateDoc.staleCatalog} onClick={() => void handleRefreshWhatsappPack()} className="rounded-full bg-amber-100 px-2.5 py-1 text-[11px] font-bold text-amber-900 disabled:opacity-50">
              {refreshingWhatsapp ? 'Atualizando WhatsApp...' : 'Atualizar só WhatsApp'}
            </button>
          ) : null}
          {stateDoc?.htmlPublic && stateDoc?.rendererMode !== 'editorial_html_v18' ? (
            <span className="rounded-full bg-amber-50 px-2.5 py-1 text-[10px] font-semibold text-amber-800">
              Vitrine anterior
            </span>
          ) : null}
          {stateDoc?.staleCatalog ? (
            <span className="rounded-full bg-amber-100 px-2.5 py-1 text-[11px] font-bold text-amber-900">
              Dados da loja alterados · regenere para atualizar a vitrine
            </span>
          ) : null}

          <button
            type="button"
            data-testid="cg1-editor-ai-toggle"
            onClick={() => setAiBarOpen((v) => !v)}
            className={cn(
              'inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-[12px] font-bold transition-colors',
              aiBarOpen
                ? 'bg-[#2563EB] text-white'
                : 'text-[#2563EB] hover:bg-[#EFF6FF] dark:text-blue-400 dark:hover:bg-white/10',
            )}
          >
            <Wand2 className="size-3.5" aria-hidden="true" />
            <span>Editar Título</span>
          </button>

          <button
            type="button"
            data-testid="cg1-editor-recompile-btn"
            disabled={compiling}
            onClick={() => {
              void compileNow(false).then((res) => {
                if (res) {
                  showToast({ type: 'success', message: 'Vitrine e WhatsApp atualizados.' });
                }
              });
            }}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-[12px] font-bold text-[#09090B] transition-colors hover:bg-[#F1F5F9] disabled:opacity-60 dark:text-white dark:hover:bg-white/10"
          >
            {compiling ? (
              <Loader2 className="size-3.5 animate-spin text-[#2563EB]" aria-hidden="true" />
            ) : (
              <RefreshCw className="size-3.5 text-[#2563EB]" aria-hidden="true" />
            )}
            <span>{compiling ? 'Gerando...' : 'Regerar com IA'}</span>
          </button>

          <div className="inline-flex items-center rounded-full bg-[#F1F5F9] p-0.5 dark:bg-white/10">
            <button
              type="button"
              data-testid="cg1-editor-viewport-desktop"
              onClick={() => setViewport('desktop')}
              className={cn(
                'inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold transition',
                viewport === 'desktop'
                  ? 'bg-white text-[#09090B] shadow-2xs dark:bg-[#09090B] dark:text-white'
                  : 'text-[#64748B] dark:text-slate-300',
              )}
            >
              <Monitor className="size-3" aria-hidden="true" />
              <span className="hidden sm:inline">Desktop</span>
            </button>
            <button
              type="button"
              data-testid="cg1-editor-viewport-mobile"
              onClick={() => setViewport('mobile')}
              className={cn(
                'inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold transition',
                viewport === 'mobile'
                  ? 'bg-white text-[#09090B] shadow-2xs dark:bg-[#09090B] dark:text-white'
                  : 'text-[#64748B] dark:text-slate-300',
              )}
            >
              <Smartphone className="size-3" aria-hidden="true" />
              <span>390px</span>
            </button>
          </div>

          <button
            type="button"
            data-testid="cg1-editor-zip-btn"
            disabled={exportingZip}
            onClick={() => void handleDownloadZip()}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-[12px] font-bold text-[#09090B] transition-colors hover:bg-[#F1F5F9] disabled:opacity-60 dark:text-white dark:hover:bg-white/10"
          >
            {exportingZip ? (
              <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Download className="size-3.5" aria-hidden="true" />
            )}
            <span>Baixar .ZIP</span>
          </button>

          {onOpenPreviewScreen ? (
            <button
              type="button"
              data-testid="cg1-editor-preview-btn"
              onClick={onOpenPreviewScreen}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-[#09090B] px-3.5 py-1.5 text-[12px] font-bold text-white transition-colors hover:bg-[#18181B] dark:bg-white dark:text-[#09090B]"
            >
              <Eye className="size-3.5" aria-hidden="true" />
              <span>Ver Vitrine</span>
            </button>
          ) : null}

          {typeof creditBalance === 'number' ? (
            <button
              type="button"
              onClick={onOpenCheckout}
              className="inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1.5 text-[12px] font-semibold tabular-nums text-[#09090B] hover:bg-[#F1F5F9] dark:text-white dark:hover:bg-white/10"
            >
              <Coins className="size-3.5 text-[#2563EB] dark:text-emerald-400" aria-hidden="true" />
              <span>{formattedCredits} cr</span>
            </button>
          ) : null}

          <button
            type="button"
            onClick={() => toggleDocumentTheme()}
            aria-label={isDark ? 'Tema Claro' : 'Tema Escuro'}
            className="inline-flex size-8 shrink-0 items-center justify-center rounded-full text-[#09090B] hover:bg-[#F1F5F9] dark:text-white dark:hover:bg-white/10"
          >
            {isDark ? <Sun className="size-3.5" aria-hidden="true" /> : <Moon className="size-3.5" aria-hidden="true" />}
          </button>
        </nav>

        {aiBarOpen ? (
          <form
            onSubmit={handleApplyAiPrompt}
            className="mt-2 flex w-[min(560px,calc(100vw-24px))] items-center gap-2 rounded-full border border-[#CBD5E1] bg-white p-1.5 shadow-lg dark:border-white/15 dark:bg-[#18181B]"
          >
            <Sparkles className="ml-2.5 size-4 shrink-0 text-[#2563EB]" aria-hidden="true" />
            <input
              type="text"
              data-testid="cg1-editor-headline-input"
              value={aiPrompt}
              onChange={(e) => setAiPrompt(e.target.value)}
              placeholder="Digite o novo título principal da capa..."
              className="flex-1 bg-transparent px-2 text-xs font-medium text-[#09090B] outline-none placeholder:text-slate-400 dark:text-white"
            />
            <button
              type="submit"
              disabled={applyingAi || !aiPrompt.trim()}
              className="inline-flex items-center gap-1 rounded-full bg-[#2563EB] px-3.5 py-1.5 text-xs font-bold text-white hover:bg-[#1D4ED8] disabled:opacity-50"
            >
              <Send className="size-3" aria-hidden="true" />
              <span>{applyingAi ? 'Salvando...' : 'Aplicar'}</span>
            </button>
          </form>
        ) : null}
      </div>

      {generatingSlot ? (
        <div className="mx-auto mb-2 rounded-full bg-blue-50 px-3.5 py-1 text-xs font-bold text-[#2563EB] dark:bg-blue-950/60 dark:text-blue-300">
          Atualizando imagem do espaço ({generatingSlot})...
        </div>
      ) : null}

      {error ? (
        <div className="mx-auto mb-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2 text-xs font-semibold text-rose-700">
          {error}
        </div>
      ) : null}

      {/* Palco 100% Motor CG1 GLM V4 */}
      <main className="flex flex-1 justify-center px-2 pb-6 sm:px-4">
        {displayedHtml ? (
          <iframe
            ref={iframeRef}
            data-testid="cg1-compiled-iframe"
            title={`Editor Vitrine ${brandName}`}
            srcDoc={displayedHtml}
            sandbox="allow-scripts allow-popups allow-forms allow-modals"
            className={cn(
              'min-h-[calc(100dvh-90px)] rounded-2xl border border-[#E2E8F0] bg-white shadow-sm transition-all',
              viewport === 'mobile' ? 'w-[390px] border-4 border-[#09090B]' : 'w-full',
            )}
          />
        ) : (
          <div className="flex min-h-[60vh] w-full flex-col items-center justify-center gap-3">
            <Loader2 className="size-7 animate-spin text-[#2563EB]" aria-hidden="true" />
            <p className="text-sm font-semibold text-[#475569] dark:text-slate-300">
              Carregando editor visual GLM V4...
            </p>
          </div>
        )}
      </main>
    </div>
  );
}
