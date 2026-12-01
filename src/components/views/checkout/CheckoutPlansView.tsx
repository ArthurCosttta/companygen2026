import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Sparkles,
  CheckCircle2,
  ExternalLink,
  ArrowLeft,
  ShieldCheck,
  Zap,
  BarChart3,
  ReceiptText,
  X,
} from 'lucide-react';
import { ActionButton } from '@/components/ui/ActionButton';
import { BentoGrid, BentoTile, useBentoPulseChain } from '@/components/ui/BentoGrid';
import { useToast } from '@/components/ui/ToastProvider';
import { authenticatedFetch } from '@/services/supabase-client';
import { getBrandHorizontalLogo, useDocumentDarkMode } from '@/utils/themeLogos';
import { RedeemCreditCodeCard } from '@/components/views/settings/RedeemCreditCodeCard';
import { LegalDocumentsModal, type LegalTabId } from '@/components/legal/LegalDocumentsModal';
import type { CreditPlan } from '@/schemas/checkout.schema';
export type { CreditPlan };

export interface CreditLedgerEntry {
  id: string;
  delta: number;
  balance_after: number;
  operation_type: string;
  reference_id?: string | null;
  metadata?: Record<string, unknown> | null;
  created_at: string;
}

export interface PaymentOrder {
  id: string;
  orderRef: string;
  plan_id: string;
  plan_name: string;
  amount_cents: number;
  credits: number;
  payment_method: string;
  status: 'pending' | 'paid' | 'failed';
  pix_copy_paste: string;
  pix_qr_code: string;
  sandbox: boolean;
}

export interface CheckoutPlansViewProps {
  userId?: string;
  initialSubTab?: 'plans' | 'ledger';
  onBackToApp?: () => void;
}

const OP_LABELS: Record<string, { label: string; category: 'credit' | 'debit' | 'refund' }> = {
  purchase_kiwify: { label: 'Compra Kiwify aprovada', category: 'credit' },
  welcome_invite: { label: 'Código de convite resgatado', category: 'credit' },
  recharge_code: { label: 'Código especial de recarga resgatado', category: 'credit' },
  redeem_code: { label: 'Código de acesso resgatado', category: 'credit' },
  order_refunded: { label: 'Estorno / Reembolso Kiwify', category: 'refund' },
  failure_refund: { label: 'Estorno automático de falha', category: 'credit' },
  generate_storefront: { label: 'Geração de Vitrine com IA', category: 'debit' },
  debit_generate_full_storefront: { label: 'Geração de Vitrine com IA', category: 'debit' },
  edit_storefront: { label: 'Edição / Nova página na Vitrine', category: 'debit' },
  debit_create_subpage: { label: 'Edição / Nova página na Vitrine', category: 'debit' },
  debit_edit_block: { label: 'Ajuste cirúrgico na Vitrine', category: 'debit' },
  generate_image: { label: 'Geração / Busca de Imagem IA', category: 'debit' },
  debit_generate_image_schnell: { label: 'Geração de Imagem Produto IA', category: 'debit' },
  debit_generate_hero_dev: { label: 'Geração de Capa Hero IA', category: 'debit' },
  whatsapp_reply_consumed: { label: 'Atendimento WhatsApp (Sofia IA)', category: 'debit' },
  debit_glm_whatsapp: { label: 'Atendimento WhatsApp (Sofia IA)', category: 'debit' },
};

function sanitizePlanPriceLabel(raw: string): string {
  return String(raw || '').replace(/\/mês/gi, '').trim();
}

export function CheckoutPlansView({ userId, initialSubTab = 'plans', onBackToApp }: CheckoutPlansViewProps) {
  const { showToast } = useToast();
  const isDark = useDocumentDarkMode();
  const [activeSubTab, setActiveSubTab] = useState<'plans' | 'ledger'>(initialSubTab);
  const [plans, setPlans] = useState<CreditPlan[]>([]);
  const [selectedPlanId, setSelectedPlanId] = useState<string>('plan_100_brl');
  const [currentBalance, setCurrentBalance] = useState<number>(0);
  const [ledgerEntries, setLedgerEntries] = useState<CreditLedgerEntry[]>([]);
  const [awaitingKiwifyPlan, setAwaitingKiwifyPlan] = useState<string | null>(null);
  const [confirmedCreditsDelta, setConfirmedCreditsDelta] = useState<number | null>(null);
  const [selectedOperationType, setSelectedOperationType] = useState<string | null>(null);
  const [hoveredEntry, setHoveredEntry] = useState<CreditLedgerEntry | null>(null);
  const [hoveredPlanTile, setHoveredPlanTile] = useState<string | null>(null);
  const [legalOpen, setLegalOpen] = useState(false);
  const [legalTab, setLegalTab] = useState<LegalTabId>('withdrawal');
  const { pulsingId: planPulsingId, triggerChain: triggerPlanChain } = useBentoPulseChain();
  const pollingIntervalRef = useRef<number | null>(null);
  const baselineBalanceRef = useRef<number>(0);

  useEffect(() => {
    return () => {
      if (pollingIntervalRef.current !== null) {
        window.clearInterval(pollingIntervalRef.current);
        pollingIntervalRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    let active = true;

    async function loadData() {
      const [plansResult, balanceResult] = await Promise.allSettled([
        fetch('/api/checkout/plans'),
        userId ? authenticatedFetch('/api/credits/balance', {}, userId) : Promise.resolve(null),
      ]);

      let loadedPlans: CreditPlan[] | null = null;
      if (plansResult.status === 'fulfilled' && plansResult.value.ok) {
        const plansJson = await plansResult.value.json().catch(() => null);
        if (plansJson?.plans && Array.isArray(plansJson.plans)) {
          loadedPlans = plansJson.plans as CreditPlan[];
        }
      }

      if (active) {
        if (loadedPlans) {
          setPlans([...loadedPlans].sort((a, b) => a.priceCents - b.priceCents));
        } else {
          // Fallback para planos locais se offline
          setPlans(
            [
              {
                id: 'plan_100_brl',
                slug: 'plan_100_brl',
                name: 'Plano Profissional IA',
                credits: 250,
                priceCents: 10000,
                priceFormatted: 'R$ 100,00',
                pricePerCredit: 'R$ 0,40',
                savingsPercent: '20%',
                popular: true,
                kiwifyUrl: 'https://pay.kiwify.com.br/0USJqo5',
                description: '250 créditos (200 + 50 bônus): até 2.500 respostas da Sofia ou vitrine IA + 20 fotos + 2.260 msgs.',
              },
              {
                id: 'plan_micro_10',
                slug: 'plan_micro_10',
                name: 'Recarga Entrada',
                credits: 20,
                priceCents: 990,
                priceFormatted: 'R$ 9,90',
                pricePerCredit: 'R$ 0,50',
                savingsPercent: null,
                popular: false,
                kiwifyUrl: 'https://pay.kiwify.com.br/7fBDYu4',
                description: '20 créditos: até 200 respostas da Sofia ou 1 vitrine IA + 4 fotos + 120 msgs no WhatsApp.',
              },
              {
                id: 'plan_growth_25',
                slug: 'plan_growth_25',
                name: 'Recarga Crescimento',
                credits: 55,
                priceCents: 2490,
                priceFormatted: 'R$ 24,90',
                pricePerCredit: 'R$ 0,45',
                savingsPercent: '10%',
                popular: false,
                kiwifyUrl: 'https://pay.kiwify.com.br/O0ueDhe',
                description: '55 créditos (50 + 5 bônus): até 550 respostas da Sofia ou 2 vitrines + 10 fotos + 370 msgs.',
              },
            ].sort((a, b) => a.priceCents - b.priceCents),
          );
        }

        if (balanceResult.status === 'fulfilled' && balanceResult.value?.ok) {
          const balanceJson = await balanceResult.value.json().catch(() => null);
          if (balanceJson?.balance !== undefined) {
            setCurrentBalance(Number(balanceJson.balance) || 0);
          }
          const rawHistory = balanceJson?.history || balanceJson?.entries;
          if (Array.isArray(rawHistory)) {
            setLedgerEntries(rawHistory as CreditLedgerEntry[]);
          }
        }
      }
    }

    void loadData();
    return () => {
      active = false;
    };
  }, [userId]);

  const selectedPlan = plans.find((p) => p.id === selectedPlanId) || plans[0];
  const projectedBalance = selectedPlan ? currentBalance + selectedPlan.credits : currentBalance;
  const [animatedProjectedBalance, setAnimatedProjectedBalance] = useState<number>(projectedBalance);
  const prevProjectedRef = useRef<number>(projectedBalance);

  useEffect(() => {
    const startVal = prevProjectedRef.current;
    const endVal = projectedBalance;
    if (startVal === endVal) {
      setAnimatedProjectedBalance(endVal);
      return;
    }
    const startMs = performance.now();
    const durationMs = 260;
    let rafId = 0;
    const tick = (nowMs: number) => {
      const t = Math.min(1, (nowMs - startMs) / durationMs);
      const eased = 1 - (1 - t) * (1 - t);
      setAnimatedProjectedBalance(Math.round(startVal + (endVal - startVal) * eased));
      if (t < 1) {
        rafId = window.requestAnimationFrame(tick);
      } else {
        prevProjectedRef.current = endVal;
      }
    };
    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
      prevProjectedRef.current = endVal;
    };
  }, [projectedBalance]);

  const resolveKiwifyUrl = (plan?: CreditPlan): string => {
    if (plan?.kiwifyUrl) return plan.kiwifyUrl;
    if (plan?.id === 'plan_micro_10') return 'https://pay.kiwify.com.br/7fBDYu4';
    if (plan?.id === 'plan_growth_25') return 'https://pay.kiwify.com.br/O0ueDhe';
    return 'https://pay.kiwify.com.br/0USJqo5';
  };

  const startPostCheckoutPolling = () => {
    if (!userId) return;
    if (pollingIntervalRef.current !== null) {
      window.clearInterval(pollingIntervalRef.current);
    }
    baselineBalanceRef.current = currentBalance;
    let ticks = 0;
    pollingIntervalRef.current = window.setInterval(async () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      ticks += 1;
      if (ticks > 36) {
        if (pollingIntervalRef.current !== null) {
          window.clearInterval(pollingIntervalRef.current);
          pollingIntervalRef.current = null;
        }
        setAwaitingKiwifyPlan(null);
        return;
      }
      try {
        const res = await authenticatedFetch('/api/credits/balance', {}, userId);
        if (res.ok) {
          const json = await res.json().catch(() => null);
          const nextBal = Number(json?.balance);
          const rawHistory = json?.history || json?.entries;
          if (Array.isArray(rawHistory)) {
            setLedgerEntries(rawHistory as CreditLedgerEntry[]);
          }
          if (Number.isFinite(nextBal) && nextBal > baselineBalanceRef.current) {
            const delta = nextBal - baselineBalanceRef.current;
            setCurrentBalance(nextBal);
            setAwaitingKiwifyPlan(null);
            setConfirmedCreditsDelta(delta);
            if (pollingIntervalRef.current !== null) {
              window.clearInterval(pollingIntervalRef.current);
              pollingIntervalRef.current = null;
            }
            window.dispatchEvent(new CustomEvent('companygen:credit-balance-updated', { detail: { balance: nextBal } }));
            window.dispatchEvent(new CustomEvent('companygen:credits-updated', { detail: { balance: nextBal } }));
            showToast({
              type: 'success',
              message: `+${delta.toLocaleString('pt-BR')} créditos confirmados na sua conta!`,
              durationMs: 4500,
            });
          }
        }
      } catch {}
    }, 5000);
  };

  const handleOpenKiwifyCheckout = (plan?: CreditPlan) => {
    const targetPlan = plan || selectedPlan;
    const targetUrl = resolveKiwifyUrl(targetPlan);
    window.open(targetUrl, '_blank', 'noopener,noreferrer');
    setConfirmedCreditsDelta(null);
    setAwaitingKiwifyPlan(targetPlan?.name || 'pacote selecionado');
    startPostCheckoutPolling();
    showToast({
      type: 'success',
      message: `Checkout Kiwify aberto para ${targetPlan?.name || 'o plano selecionado'}.`,
      durationMs: 3500,
    });
  };

  const telemetry = useMemo(() => {
    const byOp = new Map<string, { opType: string; label: string; total: number; count: number }>();
    let totalSpent = 0;
    let totalLoaded = 0;
    for (const entry of ledgerEntries) {
      const delta = Number(entry.delta || 0);
      if (delta > 0) {
        totalLoaded += delta;
      } else if (delta < 0 && entry.operation_type !== 'order_refunded') {
        const abs = Math.abs(delta);
        totalSpent += abs;
        const meta = OP_LABELS[entry.operation_type] || { label: entry.operation_type || 'Outro uso', category: 'debit' };
        const prev = byOp.get(entry.operation_type) || {
          opType: entry.operation_type,
          label: meta.label,
          total: 0,
          count: 0,
        };
        prev.total += abs;
        prev.count += 1;
        byOp.set(entry.operation_type, prev);
      }
    }
    const bars = Array.from(byOp.values()).sort((a, b) => b.total - a.total);
    const maxBar = Math.max(1, ...bars.map((b) => b.total));
    const filteredLedger = selectedOperationType
      ? ledgerEntries.filter((e) => e.operation_type === selectedOperationType)
      : ledgerEntries;
    const paymentHistory = ledgerEntries.filter((e) =>
      ['purchase_kiwify', 'order_refunded', 'welcome_invite', 'redeem_code', 'failure_refund'].includes(e.operation_type) ||
      Number(e.delta || 0) > 0,
    );
    return { totalSpent, totalLoaded, bars, maxBar, filteredLedger, paymentHistory };
  }, [ledgerEntries, selectedOperationType]);

  return (
    <div
      className={`min-h-screen w-full font-sans px-5 py-6 sm:px-8 transition-colors ${
        isDark
          ? 'bg-[#090D16] text-slate-100'
          : 'bg-[#F8FAFC] text-[#09090B]'
      }`}
    >
      <div className="mx-auto max-w-[1360px]">
        {/* Barra Superior Editorial Minimalista */}
        <header
          className={`flex flex-col gap-4 pb-5 border-b md:flex-row md:items-end md:justify-between ${
            isDark ? 'border-slate-800' : 'border-[#E2E8F0]'
          }`}
        >
          <div className="flex min-w-0 flex-col items-start gap-3 sm:flex-row sm:items-center sm:gap-4">
            <button
              onClick={() => {
                if (onBackToApp) {
                  onBackToApp();
                } else {
                  const url = new URL(window.location.href);
                  url.pathname = '/';
                  url.searchParams.delete('route');
                  window.location.href = url.toString();
                }
              }}
              className={`inline-flex shrink-0 whitespace-nowrap items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-semibold transition ${
                isDark
                  ? 'border-slate-700 bg-slate-800/80 text-slate-300 hover:bg-slate-700 hover:text-white'
                  : 'border-[#E2E8F0] bg-white text-[#09090B] hover:bg-[#F1F5F9]'
              }`}
            >
              <ArrowLeft className="size-3.5 shrink-0" />
              Voltar ao Aplicativo
            </button>
            <div>
              <div className="mb-1 flex flex-wrap items-center gap-3">
                <img
                  src={getBrandHorizontalLogo(isDark)}
                  alt="CompanyGen"
                  data-testid="checkout-brand-logo"
                  className="h-6 w-auto object-contain bg-transparent"
                />
                <span
                  className={`text-[11px] font-semibold tracking-wider uppercase ${
                    isDark ? 'text-slate-400' : 'text-[#64748B]'
                  }`}
                >
                  Créditos, pagamentos & consumo
                </span>
              </div>
              <h1
                className={`font-serif text-[34px] font-extrabold leading-[0.95] tracking-[-0.03em] sm:text-[44px] ${
                  isDark ? 'text-white' : 'text-[#09090B]'
                }`}
              >
                Planos
              </h1>
            </div>
          </div>

          {/* Saldo Atual */}
          <div
            className={`flex shrink-0 items-center gap-3 self-start rounded-[14px] border px-4 py-2.5 md:self-auto ${
              isDark
                ? 'border-[#1E293B] bg-[#111726]'
                : 'border-[#E2E8F0] bg-white'
            }`}
          >
            <Zap className={`size-4 ${isDark ? 'text-[#38BDF8]' : 'text-[#2563EB]'}`} />
            <div>
              <span
                className={`text-[10px] font-semibold block uppercase ${
                  isDark ? 'text-slate-400' : 'text-[#64748B]'
                }`}
              >
                Saldo Atual
              </span>
              <span
                className={`cg-tabular text-lg font-bold ${
                  isDark ? 'text-white' : 'text-[#09090B]'
                }`}
                data-testid="checkout-current-balance"
              >
                {currentBalance.toLocaleString('pt-BR')} créditos
              </span>
            </div>
          </div>
        </header>

        {/* Sub-abas: Recarregar vs. Extrato & Gráfico de Consumo */}
        <div className="mt-6 flex flex-wrap gap-2">
          <button
            type="button"
            data-testid="checkout-tab-plans"
            onClick={() => setActiveSubTab('plans')}
            className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl px-4 text-xs font-bold transition ${
              activeSubTab === 'plans'
                ? 'bg-[#2563EB] text-white shadow-lg shadow-blue-600/20'
                : isDark
                  ? 'border border-slate-800 bg-[#111726] text-slate-300 hover:bg-slate-800'
                  : 'border border-[var(--cg-border)] bg-[var(--cg-surface)] text-[var(--cg-text-secondary)] hover:bg-[var(--cg-hover)]'
            }`}
          >
            <Sparkles className="size-4" />
            Recarregar Créditos
          </button>
          <button
            type="button"
            data-testid="checkout-tab-ledger"
            onClick={() => setActiveSubTab('ledger')}
            className={`cg-tabular inline-flex min-h-[44px] items-center gap-2 rounded-xl px-4 text-xs font-bold transition ${
              activeSubTab === 'ledger'
                ? 'bg-[#2563EB] text-white shadow-lg shadow-blue-600/20'
                : isDark
                  ? 'border border-slate-800 bg-[#111726] text-slate-300 hover:bg-slate-800'
                  : 'border border-[var(--cg-border)] bg-[var(--cg-surface)] text-[var(--cg-text-secondary)] hover:bg-[var(--cg-hover)]'
            }`}
          >
            <BarChart3 className="size-4" />
            Extrato & Consumo ({ledgerEntries.length})
          </button>
        </div>

        {activeSubTab === 'ledger' ? (
          <div className="mt-6 grid gap-6 lg:grid-cols-2" data-testid="checkout-ledger-panel">
            {/* Gráfico de Consumo de Créditos/Tokens */}
            <section
              className={`rounded-3xl border p-6 space-y-4 ${
                isDark
                  ? 'border-slate-800 bg-[#111726]'
                  : 'border-[var(--cg-border)] bg-[var(--cg-surface)] shadow-sm'
              }`}
            >
              <div data-testid="credits-telemetry-panel" className="flex items-center justify-between gap-2">
                <div>
                  <h2
                    className={`text-sm font-bold flex items-center gap-2 ${
                      isDark ? 'text-white' : 'text-[var(--cg-text)]'
                    }`}
                  >
                    <BarChart3 className="size-4 text-[#38BDF8]" />
                    Gráfico de Consumo de Créditos
                  </h2>
                  <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-[var(--cg-text-muted)]'}`}>
                    Onde seus créditos foram investidos até agora.
                  </p>
                </div>
                <span
                  className={`cg-tabular rounded-full px-3 py-1 text-xs font-bold ${
                    isDark
                      ? 'bg-slate-800 text-slate-200'
                      : 'bg-[var(--cg-surface-subtle)] text-[var(--cg-text)]'
                  }`}
                >
                  Total gasto: {telemetry.totalSpent.toLocaleString('pt-BR')} cr
                </span>
              </div>

              {telemetry.bars.length === 0 ? (
                <div
                  className={`rounded-2xl border border-dashed p-6 text-center text-xs space-y-3 ${
                    isDark
                      ? 'border-slate-700 bg-slate-900/50 text-slate-400'
                      : 'border-[var(--cg-border-strong)] bg-[var(--cg-surface-elevated)] text-[var(--cg-text-muted)]'
                  }`}
                >
                  <img
                    src="/brand/illustrations/illustration-opportunity-consultoria-financeira.png"
                    alt="Consumo financeiro"
                    className="mx-auto h-24 rounded-xl bg-white p-2 object-contain"
                  />
                  <p>Nenhum consumo registrado ainda nesta conta. Ao gerar vitrines, imagens ou responder no WhatsApp, o gráfico aparecerá aqui.</p>
                </div>
              ) : (
                <div
                  className="space-y-2.5 pt-2"
                  style={{
                    backgroundImage:
                      'repeating-linear-gradient(to bottom, transparent 0, transparent 42px, rgba(100,116,139,0.12) 42px, rgba(100,116,139,0.12) 43px)',
                  }}
                >
                  {telemetry.bars.map((bar) => {
                    const pct = Math.max(6, Math.round((bar.total / telemetry.maxBar) * 100));
                    const isPressed = selectedOperationType === bar.opType;
                    return (
                      <button
                        key={bar.opType}
                        type="button"
                        role="button"
                        aria-pressed={isPressed}
                        data-testid={`checkout-chart-bar-${bar.opType}`}
                        onClick={() =>
                          setSelectedOperationType((cur) => (cur === bar.opType ? null : bar.opType))
                        }
                        className={`w-full rounded-xl border p-2.5 text-left space-y-1.5 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] ${
                          isPressed
                            ? 'border-[#2563EB] bg-blue-500/10 ring-1 ring-[#2563EB]/30'
                            : isDark
                              ? 'border-transparent hover:bg-slate-800/60'
                              : 'border-transparent hover:bg-slate-100/80'
                        }`}
                      >
                        <div className="flex items-center justify-between text-xs gap-2">
                          <span className={`font-semibold truncate ${isDark ? 'text-slate-200' : 'text-[var(--cg-text)]'}`}>
                            {bar.label}
                          </span>
                          <span className="cg-tabular shrink-0 font-mono text-[#38BDF8]">
                            -{bar.total.toLocaleString('pt-BR')} cr ({bar.count}x)
                          </span>
                        </div>
                        <div className={`h-2.5 w-full overflow-hidden rounded-full ${isDark ? 'bg-slate-800' : 'bg-slate-200'}`}>
                          <div
                            className={`h-full rounded-full transition-colors ${
                              isPressed
                                ? 'bg-[#09090B] dark:bg-[#2563EB]'
                                : 'bg-[#2563EB]'
                            }`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Histórico de Pagamentos, Recargas & Movimentações */}
            <section
              className={`rounded-3xl border p-6 space-y-4 ${
                isDark
                  ? 'border-slate-800 bg-[#111726]'
                  : 'border-[var(--cg-border)] bg-[var(--cg-surface)] shadow-sm'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2
                    className={`text-sm font-bold flex items-center gap-2 ${
                      isDark ? 'text-white' : 'text-[var(--cg-text)]'
                    }`}
                  >
                    <ReceiptText className="size-4 text-emerald-500" />
                    Histórico de Pagamentos & Movimentações
                  </h2>
                  <p className={`text-xs ${isDark ? 'text-slate-300' : 'text-[var(--cg-text-muted)]'}`}>
                    Clique em qualquer barra ao lado para filtrar ou passe o mouse/foque para detalhes.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {selectedOperationType && (
                    <button
                      type="button"
                      data-testid="checkout-clear-ledger-filter"
                      onClick={() => setSelectedOperationType(null)}
                      className="inline-flex min-h-[30px] items-center gap-1 rounded-full border border-[#2563EB]/40 bg-blue-500/10 px-2.5 text-xs font-bold text-[#2563EB] dark:text-[#38BDF8] hover:bg-blue-500/20"
                    >
                      <X className="size-3" />
                      Limpar filtro
                    </button>
                  )}
                  <span className="cg-tabular rounded-full bg-emerald-500/15 px-3 py-1 text-xs font-bold text-emerald-600 dark:text-emerald-300">
                    Recargas: +{telemetry.totalLoaded.toLocaleString('pt-BR')} cr
                  </span>
                </div>
              </div>

              {/* Tooltip Camada 2 ao focar / passar mouse em item do extrato */}
              {hoveredEntry && (
                <div
                  data-testid="checkout-ledger-tooltip"
                  role="status"
                  className="cg-tabular rounded-xl border border-blue-200 dark:border-blue-500/40 bg-blue-50/80 dark:bg-blue-500/10 px-3.5 py-2 text-xs text-[#0F172A] dark:text-blue-100 flex flex-wrap items-center justify-between gap-2"
                >
                  <span>
                    <strong>{(OP_LABELS[hoveredEntry.operation_type] || { label: hoveredEntry.operation_type }).label}</strong> ·{' '}
                    {new Date(hoveredEntry.created_at).toLocaleString('pt-BR')}
                  </span>
                  <span className="font-mono font-bold">
                    {Number(hoveredEntry.delta) >= 0 ? `+${hoveredEntry.delta}` : hoveredEntry.delta} cr ·{' '}
                    {Number(hoveredEntry.balance_after) - Number(hoveredEntry.delta)} → {hoveredEntry.balance_after} cr
                  </span>
                </div>
              )}

              {telemetry.filteredLedger.length === 0 ? (
                <div
                  className={`rounded-2xl border border-dashed p-6 text-center text-xs ${
                    isDark
                      ? 'border-slate-700 bg-slate-900/50 text-slate-300'
                      : 'border-[var(--cg-border-strong)] bg-[var(--cg-surface-elevated)] text-[var(--cg-text-muted)]'
                  }`}
                >
                  Nenhuma movimentação registrada para este filtro.
                </div>
              ) : (
                <ul className="max-h-[420px] space-y-2 overflow-y-auto pr-1">
                  {telemetry.filteredLedger.slice(0, 40).map((entry) => {
                    const meta = OP_LABELS[entry.operation_type] || {
                      label: entry.operation_type || 'Movimentação',
                      category: entry.delta >= 0 ? 'credit' : 'debit',
                    };
                    const isPositive = Number(entry.delta || 0) >= 0;
                    const isRefund = entry.operation_type === 'order_refunded';
                    return (
                      <li
                        key={entry.id}
                        tabIndex={0}
                        data-testid={`checkout-ledger-row-${entry.operation_type}`}
                        onMouseEnter={() => setHoveredEntry(entry)}
                        onFocus={() => setHoveredEntry(entry)}
                        className={`flex items-center justify-between gap-3 rounded-2xl border px-3.5 py-2.5 text-xs outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] ${
                          isDark
                            ? 'border-slate-800 bg-slate-900/60'
                            : 'border-[var(--cg-border)] bg-[var(--cg-surface-elevated)]'
                        }`}
                      >
                        <div className="min-w-0">
                          <p className={`truncate font-semibold ${isDark ? 'text-white' : 'text-[var(--cg-text)]'}`}>
                            {meta.label}
                          </p>
                          <p className={`text-[11px] ${isDark ? 'text-slate-400' : 'text-[var(--cg-text-muted)]'}`}>
                            {new Date(entry.created_at).toLocaleString('pt-BR')} · Saldo após:{' '}
                            <strong className={`cg-tabular ${isDark ? 'text-slate-200' : 'text-[var(--cg-text)]'}`}>
                              {Number(entry.balance_after || 0).toLocaleString('pt-BR')} cr
                            </strong>
                          </p>
                        </div>
                        <span
                          className={`cg-tabular shrink-0 rounded-full px-2.5 py-1 font-mono font-bold ${
                            isRefund
                              ? 'bg-rose-500/20 text-rose-500 dark:text-rose-300'
                              : isPositive
                                ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                                : isDark
                                  ? 'bg-slate-800 text-slate-300'
                                  : 'bg-slate-200 text-slate-700'
                          }`}
                        >
                          {isPositive ? `+${entry.delta}` : entry.delta} cr
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </div>
        ) : (
        /* BentoGrid Avançado de Planos: 4 cols desktop, 1 col mobile (Hero no topo), gap 16px, raio 24px, padding 24px, 6 tiles */
        <div className="mt-6 space-y-4">
          <BentoGrid data-testid="checkout-bento-grid" ariaLabel="Planos e recarga em BentoGrid">
            {/* TILE 1 — HERO 2x2: Seletor interativo de plano + Checkout direto */}
            <BentoTile
              id="hero-plan"
              variant="hero"
              data-testid="checkout-hero-tile"
              isHovered={hoveredPlanTile === 'hero-plan'}
              hasAnyHovered={hoveredPlanTile !== null}
              isPulsing={planPulsingId === 'hero-plan'}
              onHoverChange={setHoveredPlanTile}
            >
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Zap className="size-5 text-[#2563EB] dark:text-[#38BDF8]" aria-hidden="true" />
                    <span className="text-xs font-extrabold uppercase tracking-wider text-[#09090B] dark:text-slate-200">
                      Escolha & Ative seu Pacote
                    </span>
                  </div>
                  {selectedPlan?.savingsPercent ? (
                    <span className="rounded-full border border-emerald-300 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-extrabold text-emerald-800 dark:border-emerald-500/40 dark:bg-emerald-500/20 dark:text-emerald-300">
                      Economia de {selectedPlan.savingsPercent}
                    </span>
                  ) : null}
                </div>

                {/* Troca de plano direto dentro do Hero (a célula É a feature) */}
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Selecionar pacote de créditos">
                  {plans.map((plan) => {
                    const active = selectedPlan?.id === plan.id;
                    const cleanPrice = sanitizePlanPriceLabel(plan.priceFormatted);
                    return (
                      <button
                        key={plan.id}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        data-testid={`checkout-plan-card-${plan.id}`}
                        onClick={() => {
                          setSelectedPlanId(plan.id);
                          triggerPlanChain(['hero-plan', 'projected', 'wpp-cap', 'vitrine-cap']);
                        }}
                        className={`flex flex-col items-start justify-between rounded-2xl border p-3 text-left transition-all duration-200 ${
                          active
                            ? 'border-[#09090B] bg-[#09090B] text-white dark:border-white dark:bg-white dark:text-[#09090B]'
                            : 'border-[#CBD5E1] bg-white text-[#09090B] hover:border-[#09090B]/50 dark:border-white/15 dark:bg-[#18181B] dark:text-white'
                        }`}
                      >
                        <div className="flex w-full items-center justify-between gap-1">
                          <span className="text-[11px] font-extrabold truncate">{plan.name}</span>
                          {plan.popular ? (
                            <span className={`text-[9px] font-black uppercase ${active ? 'text-emerald-300 dark:text-emerald-700' : 'text-[#2563EB]'}`}>
                              Top
                            </span>
                          ) : null}
                        </div>
                        <span className="cg-tabular mt-1.5 text-lg font-black">{cleanPrice}</span>
                        <span className={`cg-tabular text-[11px] font-bold ${active ? 'text-slate-200 dark:text-slate-700' : 'text-[#334155] dark:text-slate-300'}`}>
                          +{plan.credits.toLocaleString('pt-BR')} cr · {plan.pricePerCredit}/cr
                        </span>
                      </button>
                    );
                  })}
                </div>

                {selectedPlan ? (
                  <div className="flex flex-wrap items-end justify-between gap-4 border-t border-[#E2E8F0] pt-4 dark:border-white/10">
                    <div>
                      <span className="block text-[11px] font-bold uppercase tracking-wider text-[#334155] dark:text-slate-300">
                        Total único selecionado
                      </span>
                      <span className="cg-tabular text-4xl font-black tracking-tight text-[#09090B] dark:text-white">
                        {sanitizePlanPriceLabel(selectedPlan.priceFormatted)}
                      </span>
                    </div>
                    <div className="text-right">
                      <span className="block text-[11px] font-bold text-[#334155] dark:text-slate-300">
                        Créditos liberados na hora
                      </span>
                      <span className="cg-tabular text-2xl font-black text-[#2563EB] dark:text-[#38BDF8]">
                        +{selectedPlan.credits.toLocaleString('pt-BR')} cr
                      </span>
                    </div>
                  </div>
                ) : null}
              </div>

              <div className="mt-4 space-y-2.5">
                {awaitingKiwifyPlan ? (
                  <div
                    data-testid="kiwify-awaiting-confirmation"
                    className="rounded-xl border border-amber-400 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-900 dark:bg-amber-500/15 dark:text-amber-200"
                  >
                    Aguardando pagamento da Kiwify para {awaitingKiwifyPlan}...
                  </div>
                ) : null}
                {confirmedCreditsDelta !== null ? (
                  <div
                    data-testid="kiwify-credits-confirmed"
                    className="rounded-xl border border-emerald-400 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-900 dark:bg-emerald-500/15 dark:text-emerald-200"
                  >
                    +{confirmedCreditsDelta.toLocaleString('pt-BR')} créditos confirmados!
                  </div>
                ) : null}
                <ActionButton
                  variant="success"
                  size={48}
                  data-testid="kiwify-checkout-primary-btn"
                  leftIcon={<ExternalLink className="size-4" />}
                  onClick={() => handleOpenKiwifyCheckout(selectedPlan)}
                  className="w-full rounded-2xl bg-[#10B981] font-black tracking-wide text-white hover:bg-[#059669]"
                >
                  PAGAR {sanitizePlanPriceLabel(selectedPlan?.priceFormatted || '').toUpperCase()} NA KIWIFY
                </ActionButton>
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-slate-600 dark:text-slate-300">
                  <span>Compra avulsa sem assinatura oculta · Arrependimento em até 7 dias (CDC Art. 49)</span>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      data-testid="checkout-open-withdrawal-btn"
                      onClick={() => {
                        setLegalTab('withdrawal');
                        setLegalOpen(true);
                      }}
                      className="font-bold text-[#2563EB] underline hover:text-[#1D4ED8] dark:text-[#38BDF8]"
                    >
                      Reembolso 7 dias
                    </button>
                    <button
                      type="button"
                      data-testid="checkout-open-privacy-btn"
                      onClick={() => {
                        setLegalTab('privacy');
                        setLegalOpen(true);
                      }}
                      className="font-bold text-[#2563EB] underline hover:text-[#1D4ED8] dark:text-[#38BDF8]"
                    >
                      Privacidade &amp; Termos
                    </button>
                  </div>
                </div>
              </div>
            </BentoTile>

            {/* TILE 2 — WIDE 2x1: Saldo Atual -> Saldo Projetado */}
            <BentoTile
              id="projected"
              variant="wide"
              data-testid="checkout-projected-tile"
              isHovered={hoveredPlanTile === 'projected'}
              hasAnyHovered={hoveredPlanTile !== null}
              isPulsing={planPulsingId === 'projected'}
              onHoverChange={setHoveredPlanTile}
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#334155] dark:text-slate-300">
                    Saldo Após Recarga
                  </span>
                  <div className="mt-1 flex items-baseline gap-2">
                    <span
                      data-testid="checkout-projected-balance"
                      className="cg-tabular text-3xl font-black text-[#09090B] dark:text-white"
                    >
                      {animatedProjectedBalance.toLocaleString('pt-BR')} cr
                    </span>
                    <span className="cg-tabular text-xs font-extrabold text-[#10B981]">
                      (+{(selectedPlan?.credits || 0).toLocaleString('pt-BR')} cr)
                    </span>
                  </div>
                </div>
                <BarChart3 className="size-5 shrink-0 text-[#2563EB] dark:text-[#38BDF8]" aria-hidden="true" />
              </div>

              <div className="mt-4 space-y-1.5">
                <div className="flex h-3 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-white/10">
                  <div
                    className="h-full bg-[#09090B] transition-all duration-300 dark:bg-slate-400"
                    style={{
                      width: `${Math.min(100, Math.round((currentBalance / Math.max(1, projectedBalance)) * 100))}%`,
                    }}
                  />
                  <div
                    className="h-full bg-[#10B981] transition-all duration-300"
                    style={{
                      width: `${Math.min(100, Math.round(((selectedPlan?.credits || 0) / Math.max(1, projectedBalance)) * 100))}%`,
                    }}
                  />
                </div>
                <p className="cg-tabular text-[11px] font-bold text-[#334155] dark:text-slate-300">
                  Atual ({currentBalance.toLocaleString('pt-BR')} cr) + Pacote selecionado
                </p>
              </div>
            </BentoTile>

            {/* TILE 3 — STANDARD 1x1: Capacidade WhatsApp */}
            <BentoTile
              id="wpp-cap"
              variant="standard"
              data-testid="checkout-wpp-capacity-tile"
              isHovered={hoveredPlanTile === 'wpp-cap'}
              hasAnyHovered={hoveredPlanTile !== null}
              isPulsing={planPulsingId === 'wpp-cap'}
              onHoverChange={setHoveredPlanTile}
            >
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#334155] dark:text-slate-300">
                  WhatsApp IA
                </span>
                <Sparkles className="size-4 text-[#10B981]" aria-hidden="true" />
              </div>
              <div className="my-2">
                <span className="cg-tabular block text-3xl font-black text-[#09090B] dark:text-white">
                  {((selectedPlan?.credits || 0) * 10).toLocaleString('pt-BR')}
                </span>
                <span className="text-xs font-bold text-[#334155] dark:text-slate-300">atendimentos reais</span>
              </div>
              <svg viewBox="0 0 120 24" className="h-6 w-full" aria-hidden="true">
                <path
                  d="M2 18 C 22 6, 40 20, 62 10 C 82 2, 100 16, 118 6"
                  fill="none"
                  stroke="#10B981"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                />
              </svg>
            </BentoTile>

            {/* TILE 4 — STANDARD 1x1: Capacidade Vitrines */}
            <BentoTile
              id="vitrine-cap"
              variant="standard"
              data-testid="checkout-vitrine-capacity-tile"
              isHovered={hoveredPlanTile === 'vitrine-cap'}
              hasAnyHovered={hoveredPlanTile !== null}
              isPulsing={planPulsingId === 'vitrine-cap'}
              onHoverChange={setHoveredPlanTile}
            >
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#334155] dark:text-slate-300">
                  Vitrines & Telas
                </span>
                <CheckCircle2 className="size-4 text-[#2563EB]" aria-hidden="true" />
              </div>
              <div className="my-2">
                <span className="cg-tabular block text-3xl font-black text-[#09090B] dark:text-white">
                  {Math.max(1, Math.floor((selectedPlan?.credits || 0) / 8)).toLocaleString('pt-BR')}
                </span>
                <span className="text-xs font-bold text-[#334155] dark:text-slate-300">páginas / designs IA</span>
              </div>
              <div className="flex items-end gap-1.5 h-6" aria-hidden="true">
                {[35, 55, 72, 92, 100].map((h, i) => (
                  <span
                    key={i}
                    className="flex-1 rounded-sm bg-[#2563EB]/80 dark:bg-[#38BDF8]"
                    style={{ height: `${h}%` }}
                  />
                ))}
              </div>
            </BentoTile>

            {/* TILE 5 — WIDE 2x1: Resgate de Código de Convite / Recarga */}
            <BentoTile
              id="redeem-code"
              variant="wide"
              data-testid="checkout-redeem-tile"
              isHovered={hoveredPlanTile === 'redeem-code'}
              hasAnyHovered={hoveredPlanTile !== null}
              isPulsing={planPulsingId === 'redeem-code'}
              onHoverChange={setHoveredPlanTile}
            >
              {userId ? (
                <RedeemCreditCodeCard
                  userId={userId}
                  compact
                  onRedeemed={({ newBalance }) => {
                    setCurrentBalance(newBalance);
                    triggerPlanChain(['redeem-code', 'projected']);
                  }}
                />
              ) : (
                <p className="text-xs font-bold">Entre na conta para resgatar códigos.</p>
              )}
            </BentoTile>

            {/* TILE 6 — WIDE 2x1: Garantia Sem Validade + Acesso Direto ao Extrato */}
            <BentoTile
              id="guarantee"
              variant="wide"
              interactive
              data-testid="checkout-guarantee-tile"
              isHovered={hoveredPlanTile === 'guarantee'}
              hasAnyHovered={hoveredPlanTile !== null}
              isPulsing={planPulsingId === 'guarantee'}
              onHoverChange={setHoveredPlanTile}
              onClick={() => setActiveSubTab('ledger')}
            >
              <div className="flex items-center justify-between gap-3">
                <div>
                  <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#334155] dark:text-slate-300">
                    Sem Validade · Risco Zero
                  </span>
                  <div className="mt-1 flex items-baseline gap-2">
                    <span className="cg-tabular text-3xl font-black text-[#09090B] dark:text-white">0 cr</span>
                    <span className="text-xs font-bold text-[#334155] dark:text-slate-300">
                      em falhas ou estorno automático
                    </span>
                  </div>
                </div>
                <ShieldCheck className="size-6 shrink-0 text-[#10B981]" aria-hidden="true" />
              </div>

              <div className="mt-3 flex items-center justify-between gap-2 border-t border-[#E2E8F0] pt-3 dark:border-white/10">
                <span className="text-xs font-bold text-[#09090B] dark:text-white">
                  Créditos sem vencimento mensal
                </span>
                <span className="inline-flex items-center gap-1 text-xs font-extrabold text-[#2563EB] dark:text-[#38BDF8]">
                  Ver Extrato ({ledgerEntries.length}) →
                </span>
              </div>
            </BentoTile>
          </BentoGrid>
        </div>
        )}
      </div>
      <LegalDocumentsModal open={legalOpen} initialTab={legalTab} onOpenChange={setLegalOpen} />
    </div>
  );
}
