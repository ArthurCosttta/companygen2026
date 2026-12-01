import * as React from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Coins,
  Layers,
  LayoutGrid,
  Loader2,
  Plus,
  ShoppingBag,
  Sparkles,
  Store,
  Trash2,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  CountUpNumber,
  DrawInCheck,
} from './OnboardingMotionPrimitives';

export interface PreBuildRecommendedPage {
  slug: string;
  title: string;
  description: string;
  campaignTheme?: string;
  creditsCost: number;
  priceCents?: number | null;
  selected?: boolean;
  isCustom?: boolean;
}

export interface Cg1ProposalPresentationProp {
  confirmedFacts?: string[];
  missingInformation?: string[];
  brandDNA?: {
    surface?: string;
    accent?: string;
    ink?: string;
    material?: string;
    physicalMetaphor?: string;
  };
  presentation?: {
    understanding?: string[];
    mainExperience?: string | { title: string; body: string; why: string };
    sections?: Array<{ title: string; description: string; benefit: string }>;
    recommendations?: Array<{ title: string; description?: string; why?: string; howItWorks?: string; benefit?: string }>;
    visual?: string | { summary: string; paletteNotes?: string };
    extras?: Array<{ pageId: string; title: string; description: string; why: string; priceCents?: number | null }>;
    approvalActions?: string[] | { approveLabel?: string; extrasLabel?: string; adjustLabel?: string };
  };
}

export interface PreBuildCartSummaryProps {
  businessName: string;
  detectedNiche: string;
  priceRange: string;
  totalActiveSkus: number;
  missingPhotosCount?: number;
  topGroups?: Array<{ name: string; count: number }>;
  topAnchorName?: string;
  whatsappDisplay?: string;
  closingChannel?: 'whatsapp' | 'balcao' | 'site';
  gridColumns?: '2' | '3';
  flagshipProduct?: string;
  businessGoal?: string;
  recommendedSections: Array<{ id: string; title: string; role: string }>;
  cartPages: PreBuildRecommendedPage[];
  includeAiArtPack: boolean;
  onTogglePage: (slug: string) => void;
  onAddCustomPage: (title: string) => void;
  onRemoveCustomPage: (slug: string) => void;
  onBack: () => void;
  onConfirmBuild: () => void;
  submitting?: boolean;
  creditBalance?: number;
  cg1Proposal?: Cg1ProposalPresentationProp | null;
  onRequestAdjustments?: (notes: string) => void;
  adjustingProposal?: boolean;
}

function formatExtraBrlLabel(creditsCost: number, priceCents?: number | null): string {
  const safeCredits = Math.max(1, Number(creditsCost || 3));
  const safeCents =
    typeof priceCents === 'number' && Number.isFinite(priceCents) && priceCents > 0
      ? priceCents
      : safeCredits * 40;
  return `R$ ${(safeCents / 100).toFixed(2).replace('.', ',')}`;
}

export function PreBuildPagesCartStep({
  businessName,
  detectedNiche,
  priceRange,
  totalActiveSkus,
  missingPhotosCount = 0,
  topGroups = [],
  topAnchorName,
  whatsappDisplay,
  closingChannel = 'whatsapp',
  gridColumns = '2',
  flagshipProduct,
  cartPages,
  includeAiArtPack,
  onTogglePage,
  onAddCustomPage,
  onRemoveCustomPage,
  onBack,
  onConfirmBuild,
  submitting = false,
  creditBalance,
  cg1Proposal = null,
  onRequestAdjustments,
  adjustingProposal = false,
}: PreBuildCartSummaryProps) {
  const [customTitle, setCustomTitle] = React.useState('');
  const [showAdjustBox, setShowAdjustBox] = React.useState(false);
  const [adjustNotes, setAdjustNotes] = React.useState('');

  const selectedExtras = cartPages.filter((p) => p.selected);
  const extrasCost = selectedExtras.reduce((sum, p) => sum + Number(p.creditsCost || 0), 0);
  const baseCost = 10;
  const artPackCost = includeAiArtPack ? 5 : 0;
  const totalCost = baseCost + extrasCost + artPackCost;

  const anchorLabel = topAnchorName || flagshipProduct || 'item líder de saída';
  const groupsCount = Math.max(1, topGroups.length);
  const safePhotosGap =
    missingPhotosCount > 0 && totalActiveSkus > 0
      ? `${totalActiveSkus} itens, ${missingPhotosCount} sem foto (subir Top 5 primeiro).`
      : `${totalActiveSkus} itens em ${groupsCount} grupo(s) prontos.`;
  const channelLabel =
    closingChannel === 'balcao'
      ? 'Balcão e WhatsApp'
      : closingChannel === 'site'
        ? 'Site e WhatsApp'
        : 'WhatsApp';

  const handleAddCustom = () => {
    const clean = customTitle.trim();
    if (clean.length < 2) return;
    onAddCustomPage(clean.slice(0, 48));
    setCustomTitle('');
  };

  // Etapa 5 agrupada em 3 blocos MECE: Capa, Vitrine (grade+ofertas) e Fechamento (checkout+rodapé)
  const groupedSections = [
    {
      id: 'capa',
      title: '1. Capa',
      sentence: `${anchorLabel} na abertura de ${businessName}.`,
      icon: <Store className="size-4" strokeWidth={2} aria-hidden="true" />,
    },
    {
      id: 'vitrine',
      title: '2. Vitrine',
      sentence: `${totalActiveSkus} itens em ${gridColumns} col. e ofertas.`,
      icon: <LayoutGrid className="size-4" strokeWidth={2} aria-hidden="true" />,
    },
    {
      id: 'fechamento',
      title: '3. Fechamento',
      sentence: `Sacola + Pix em ${whatsappDisplay || channelLabel}.`,
      icon: <ShoppingBag className="size-4" strokeWidth={2} aria-hidden="true" />,
    },
  ];

  return (
    <section
      data-testid="pre-build-pages-cart-step"
      className="grid grid-cols-1 gap-4 md:grid-cols-4"
    >
      {/* BLOCO 1 (Apoio 1): Sumário Executivo McKinsey (Situação + Diagnóstico + Recomendação) */}
      <div
        data-testid="cg1-proposal-block-1"
        className="flex flex-col justify-between gap-3 rounded-[24px] border border-zinc-200 bg-white p-5 md:col-span-2 dark:border-white/10 dark:bg-[#222226]"
      >
        <div className="space-y-2.5 text-xs leading-relaxed text-zinc-600 dark:text-zinc-300">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#2563EB] dark:text-blue-400">
              <Sparkles className="size-3.5" strokeWidth={2} aria-hidden="true" />
              <span>Sumário Executivo</span>
            </span>
          </div>

          <p>
            <strong className="text-[#09090B] dark:text-white">Situação:</strong>{' '}
            {businessName} · {detectedNiche}, {totalActiveSkus} itens ({priceRange}).
          </p>
          <p>
            <strong className="text-[#09090B] dark:text-white">Diagnóstico:</strong>{' '}
            {safePhotosGap}
          </p>
          <p>
            <strong className="text-[#09090B] dark:text-white">Recomendação:</strong>{' '}
            Publicar 3 blocos em {gridColumns} col. no {channelLabel}.
          </p>
        </div>

        {/* 3 Grupos Estruturais (Capa, Vitrine, Fechamento) */}
        <div className="grid gap-2 border-t border-zinc-100 pt-3 dark:border-white/10" data-testid="cg1-proposal-block-3">
          {groupedSections.map((grp) => (
            <div
              key={grp.id}
              className="flex items-start gap-2.5 rounded-xl border border-zinc-200/80 bg-zinc-50 px-3 py-2 dark:border-white/10 dark:bg-[#18181B]"
            >
              <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg bg-[#2563EB]/10 text-[#2563EB] dark:bg-blue-950/60 dark:text-blue-400">
                {grp.icon}
              </span>
              <div className="min-w-0">
                <p className="text-xs font-extrabold text-[#09090B] dark:text-white">{grp.title}</p>
                <p className="text-[11px] text-zinc-600 dark:text-zinc-400">{grp.sentence}</p>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* BLOCO 2 (Apoio 2): Carrinho de Telas Extras + Artes IA */}
      <div className="flex flex-col justify-between gap-3 rounded-[24px] border border-zinc-200 bg-white p-5 md:col-span-2 dark:border-white/10 dark:bg-[#222226]">
        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xs font-bold uppercase tracking-wider text-[#09090B] dark:text-white">
              Telas Extras
            </h2>
            <span className="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">
              {selectedExtras.length} marcada(s)
            </span>
          </div>

          <div className="space-y-2">
            {cartPages.slice(0, 3).map((pg) => {
              const active = Boolean(pg.selected);
              const extraBrl = formatExtraBrlLabel(pg.creditsCost, pg.priceCents);
              return (
                <div
                  key={pg.slug}
                  data-testid={`prebuild-cart-page-${pg.slug}`}
                  className={cn(
                    'flex items-center justify-between gap-2.5 rounded-xl border p-2.5 transition-colors',
                    active
                      ? 'border-[#2563EB] bg-[#EFF6FF]/60 dark:border-blue-500 dark:bg-blue-950/20'
                      : 'border-zinc-200 bg-white dark:border-white/10 dark:bg-[#1B1B1F]',
                  )}
                >
                  <button
                    type="button"
                    onClick={() => onTogglePage(pg.slug)}
                    className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                  >
                    <span
                      className={cn(
                        'flex size-6 shrink-0 items-center justify-center rounded-lg border transition-colors',
                        active
                          ? 'border-[#2563EB] bg-[#2563EB] text-white'
                          : 'border-zinc-300 bg-zinc-50 text-transparent dark:border-white/20 dark:bg-[#222226]',
                      )}
                    >
                      <Check className="size-3.5" strokeWidth={2} aria-hidden="true" />
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-xs font-bold text-[#09090B] dark:text-white">{pg.title}</p>
                      <p className="truncate text-[11px] text-zinc-500 dark:text-zinc-400">{pg.description}</p>
                    </div>
                  </button>

                  <div className="flex shrink-0 items-center gap-1.5">
                    <span className="cg-tabular rounded-full border border-zinc-200 bg-zinc-50 px-2 py-0.5 text-[10.5px] font-bold text-[#09090B] dark:border-white/15 dark:bg-[#27272C] dark:text-white">
                      +{pg.creditsCost} cr · {extraBrl}
                    </span>
                    {pg.isCustom ? (
                      <button
                        type="button"
                        onClick={() => onRemoveCustomPage(pg.slug)}
                        aria-label={`Remover ${pg.title}`}
                        className="rounded-md p-1 text-zinc-400 hover:text-red-500"
                      >
                        <Trash2 className="size-3.5" strokeWidth={2} />
                      </button>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="flex gap-2">
            <input
              type="text"
              value={customTitle}
              maxLength={48}
              onChange={(e) => setCustomTitle(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleAddCustom();
                }
              }}
              placeholder="Outra tela (ex: Kits ou Entrega)"
              className="h-10 min-w-0 flex-1 rounded-xl border border-zinc-200 bg-white px-3 text-xs text-[#09090B] focus:border-[#2563EB] focus:outline-none dark:border-white/15 dark:bg-[#141417] dark:text-white"
            />
            <button
              type="button"
              onClick={handleAddCustom}
              disabled={customTitle.trim().length < 2}
              className="inline-flex h-10 shrink-0 items-center gap-1 rounded-xl border border-zinc-200 bg-zinc-50 px-3 text-xs font-bold text-[#09090B] hover:bg-zinc-100 disabled:opacity-40 dark:border-white/15 dark:bg-[#27272C] dark:text-white"
            >
              <Plus className="size-3.5" strokeWidth={2} aria-hidden="true" />
              <span>Incluir</span>
            </button>
          </div>
        </div>

        <label className="flex items-center justify-between gap-2 rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-2 opacity-60 dark:border-white/10 dark:bg-[#18181B]">
          <span className="flex items-center gap-2 text-xs font-semibold text-[#09090B] dark:text-white">
            <input
              type="checkbox"
              checked={false}
              disabled
              className="size-4 accent-[#2563EB]"
            />
            <span>Artes de capa IA indisponíveis</span>
          </span>
          <span className="cg-tabular rounded-full border border-zinc-200 bg-white px-2 py-0.5 text-[10.5px] font-bold text-[#09090B] dark:border-white/15 dark:bg-[#27272C] dark:text-white">
            {includeAiArtPack ? '+5 cr' : '0 cr'}
          </span>
        </label>
      </div>

      {/* BLOCO 3 (HERÓI): Total em Créditos + Botão Construir */}
      <div className="flex flex-col justify-between gap-4 rounded-[26px] border-2 border-[#2563EB] bg-[#EFF6FF]/60 p-6 md:col-span-4 dark:border-blue-500/70 dark:bg-blue-950/20">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#2563EB] dark:text-blue-400">
              <Layers className="size-4" strokeWidth={2} aria-hidden="true" />
              <span>Resumo de Criação</span>
            </span>
            <p className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
              1 Tela Principal ({baseCost} cr)
              {selectedExtras.length > 0 ? ` + ${selectedExtras.length} extra(s) (+${extrasCost} cr)` : ''}
              {includeAiArtPack ? ' + Artes IA (+5 cr)' : ''}
            </p>
            {typeof creditBalance === 'number' ? (
              <p className="inline-flex items-center gap-1 text-xs font-medium text-zinc-500 dark:text-zinc-400">
                <Coins className="size-3.5 text-[#2563EB]" strokeWidth={2} aria-hidden="true" />
                <span>Saldo: {creditBalance} cr</span>
              </p>
            ) : null}
          </div>

          <div className="text-right">
            <div
              className="flex items-baseline justify-end gap-1.5 text-3xl font-extrabold text-[#09090B] dark:text-white sm:text-4xl"
              data-testid="prebuild-total-credits"
            >
              <span className="text-sm font-bold text-zinc-500">Total:</span>
              <CountUpNumber value={totalCost} suffix=" cr" />
            </div>
            <p className="text-[11px] font-bold text-[#2563EB] dark:text-blue-400">
              0 cr se falhar
            </p>
          </div>
        </div>

        {onRequestAdjustments && cg1Proposal ? (
          <div>
            {!showAdjustBox ? (
              <button
                type="button"
                data-testid="prebuild-adjust-proposal-btn"
                onClick={() => setShowAdjustBox(true)}
                className="text-xs font-semibold text-zinc-600 underline-offset-2 hover:text-[#09090B] hover:underline dark:text-zinc-400 dark:hover:text-white"
              >
                Ajustar recomendação antes de construir
              </button>
            ) : (
              <div className="space-y-2 rounded-xl border border-zinc-200 bg-white p-3 dark:border-white/15 dark:bg-[#1B1B1F]">
                <textarea
                  rows={2}
                  data-testid="prebuild-adjust-notes-input"
                  value={adjustNotes}
                  onChange={(e) => setAdjustNotes(e.target.value)}
                  placeholder="Descreva o ajuste desejado..."
                  className="w-full rounded-lg border border-zinc-200 bg-white px-2.5 py-2 text-xs text-[#09090B] focus:border-[#2563EB] focus:outline-none dark:border-white/15 dark:bg-[#141417] dark:text-white"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowAdjustBox(false)}
                    className="rounded-lg border border-zinc-200 px-3 py-1.5 text-xs font-semibold text-zinc-600 dark:border-white/15 dark:text-zinc-300"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    disabled={adjustingProposal || adjustNotes.trim().length < 3}
                    data-testid="prebuild-submit-adjust-btn"
                    onClick={() => {
                      onRequestAdjustments(adjustNotes.trim());
                      setShowAdjustBox(false);
                    }}
                    className="cg-brand-blue rounded-lg bg-[#2563EB] px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
                  >
                    {adjustingProposal ? 'Recalculando...' : 'Atualizar'}
                  </button>
                </div>
              </div>
            )}
          </div>
        ) : null}

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            disabled={submitting}
            className="inline-flex h-12 items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-4 text-xs font-bold text-[#09090B] hover:bg-zinc-50 disabled:opacity-50 dark:border-white/15 dark:bg-[#222226] dark:text-white"
          >
            <ArrowLeft className="size-4" strokeWidth={2} aria-hidden="true" />
            <span>Voltar</span>
          </button>

          <button
            type="button"
            data-testid="prebuild-confirm-build-btn"
            disabled={submitting}
            onClick={onConfirmBuild}
            className="cg-brand-blue inline-flex h-12 flex-1 items-center justify-center gap-2 rounded-xl bg-[#2563EB] text-sm font-bold text-white transition hover:bg-[#1D4ED8] disabled:opacity-60"
          >
            {submitting ? (
              <>
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                <span>Construindo loja...</span>
              </>
            ) : (
              <>
                <DrawInCheck active className="size-4 text-white" />
                <span>Construir Minha Loja ({totalCost} cr)</span>
                <ArrowRight className="size-4" strokeWidth={2} aria-hidden="true" />
              </>
            )}
          </button>
        </div>
      </div>
    </section>
  );
}
