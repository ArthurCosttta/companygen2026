import * as React from 'react';
import { m } from 'motion/react';
import { AlertCircle, ArrowLeft, Check, CreditCard, Loader2, RefreshCw } from 'lucide-react';
import { ActionButton } from '@/components/ui';
import { AsymptoticProgressBar } from '@/components/ui/AsymptoticProgressBar';
import { cn } from '@/lib/utils';
import {
  formatCurrencyBRL,
  type BusinessProfile,
  type CatalogProduct,
} from '@/schemas/profile.schema';
import { loadBusinessProfile, type ProfileSnapshot } from '@/services/profile-service';
import { authenticatedFetch } from '@/services/supabase-client';
import type { IgnitionSubmissionPayload } from './OnboardingIgnitionView';

export type StoreMoldeJobStage =
  | 'reading_catalog'
  | 'designing_experience'
  | 'generating_images'
  | 'hydrating_blueprint'
  | 'publishing'
  | 'completed'
  | 'error';

export interface GenerateFullStorefrontResponse {
  ok?: boolean;
  status?: number;
  error?: string;
  creditsCharged?: number;
  balanceAfter?: number;
  generatedBy?: string;
}

export interface OnboardingSynthesisStageProps {
  ownerId: string;
  clientJobId: string;
  initialProfile: BusinessProfile;
  seedProducts: CatalogProduct[];
  synthesisOptions: IgnitionSubmissionPayload;
  onCompleted: (snap: ProfileSnapshot, result: GenerateFullStorefrontResponse) => void;
  onBackToIgnition: () => void;
  onOpenCheckout: () => void;
}

const ORDERED_STAGES: Array<{ stage: Exclude<StoreMoldeJobStage, 'error'>; label: string }> = [
  { stage: 'reading_catalog', label: 'Lendo catálogo e dados da loja' },
  { stage: 'designing_experience', label: 'Enviando contexto confirmado à inteligência' },
  { stage: 'generating_images', label: 'Gerando vitrine, telas e Pack WhatsApp' },
  { stage: 'hydrating_blueprint', label: 'Validando o pacote completo' },
  { stage: 'publishing', label: 'Publicando página e vinculando canais' },
  { stage: 'completed', label: 'Página no ar' },
];

const STAGE_BASE_PROGRESS: Record<StoreMoldeJobStage, number> = {
  reading_catalog: 14,
  designing_experience: 42,
  generating_images: 68,
  hydrating_blueprint: 82,
  publishing: 92,
  completed: 100,
  error: 0,
};

function stageIndexOf(stage: StoreMoldeJobStage): number {
  const idx = ORDERED_STAGES.findIndex((s) => s.stage === stage);
  return idx >= 0 ? idx : 0;
}

export function OnboardingSynthesisStage({
  ownerId,
  clientJobId,
  initialProfile,
  seedProducts,
  synthesisOptions,
  onCompleted,
  onBackToIgnition,
  onOpenCheckout,
}: OnboardingSynthesisStageProps) {
  const [activeJobId, setActiveJobId] = React.useState(clientJobId);
  const [serverStatus, setServerStatus] = React.useState('not_received');
  const [usageSummary, setUsageSummary] = React.useState<{ promptTokens: number; completionTokens: number;
    cacheHitTokens: number; cacheMissTokens: number; estimatedCostUsd: number | null } | null>(null);
  const [completedArtifacts, setCompletedArtifacts] = React.useState<string[]>([]);
  const [currentStage, setCurrentStage] = React.useState<StoreMoldeJobStage>('reading_catalog');
  const [serverFloorPct, setServerFloorPct] = React.useState<number>(8);
  const [microSteps, setMicroSteps] = React.useState<Array<{ stage?: string; text: string; at?: string }>>([]);
  const [errorState, setErrorState] = React.useState<{
    kind: 'credits' | 'error';
    status?: number;
    message: string;
  } | null>(null);
  const [replayOnly, setReplayOnly] = React.useState(false);
  const [retryNonce, setRetryNonce] = React.useState(0);
  const displayProducts = seedProducts.slice(0, 6);

  const startedJobRef = React.useRef<string>('');
  const completedRef = React.useRef<boolean>(false);
  const requestAbortRef = React.useRef<AbortController | null>(null);

  React.useEffect(() => {
    if (!activeJobId || errorState || currentStage === 'completed') return;
    let stopped = false;
    let inFlight = false;
    let reachedServer = false;
    const startedAt = Date.now();
    const check = async () => {
      if (stopped || inFlight) return;
      inFlight = true;
      try {
        const response = await authenticatedFetch(`/api/pipeline/build-status?clientJobId=${encodeURIComponent(activeJobId)}`, undefined, ownerId);
        const data = await response.json() as { status?: string; responseChars?: number; elapsedMs?: number;
          charsPerSecond?: number; code?: string; message?: string; usageSummary?: typeof usageSummary;
          finishReason?: string | null; completedArtifacts?: string[] };
        if (stopped) return;
        if (data.status) setServerStatus(data.status);
        if (data.usageSummary) setUsageSummary(data.usageSummary);
        if (Array.isArray(data.completedArtifacts) && data.completedArtifacts.length > 0) {
          setCompletedArtifacts(data.completedArtifacts);
        }
        if (data.status === 'failed') {
          setCurrentStage('error');
          setErrorState({ kind: 'error', message: data.message || `A geração falhou (${data.code || 'erro desconhecido'}). Seus dados foram preservados.` });
          return;
        }
        if (data.status === 'provider_request_started') setCurrentStage('designing_experience');
        if (data.status === 'provider_streaming') setCurrentStage('generating_images');
        if (data.status === 'validated_draft') setCurrentStage('hydrating_blueprint');
        if (data.status && data.status !== 'not_received') reachedServer = true;
        if (data.status === 'not_received' && Date.now() - startedAt > 20_000) {
          requestAbortRef.current?.abort();
          setCurrentStage('error');
          setErrorState({ kind: 'error', message: 'A requisição não chegou à geração no servidor em 20 segundos. Verifique a sessão e tente novamente.' });
          return;
        }
        const statusText: Record<string, string> = {
          received: 'Requisição recebida pelo servidor', checking_credits: 'Verificando créditos',
          validating_input: 'Conferindo catálogo e respostas antes da geração',
          provider_request_started: 'Aguardando a primeira resposta da inteligência',
          provider_streaming: `Gerando o pacote (${data.responseChars || 0} caracteres em ${Math.round((data.elapsedMs || 0) / 60_000)} min; ${data.charsPerSecond || 0} caracteres/s)`,
          validated_draft: 'Pacote validado; preparando publicação',
        };
        if (data.status && statusText[data.status]) setMicroSteps([{ text: statusText[data.status], at: new Date().toISOString() }]);
      } catch { /* A requisição principal mostrará o erro; a sondagem pode falhar transitoriamente. */ }
      finally { inFlight = false; }
    };
    const timer = window.setInterval(() => { void check(); }, 5_000);
    const watchdog = window.setTimeout(() => {
      if (stopped || reachedServer) return;
      requestAbortRef.current?.abort();
      setCurrentStage('error');
      setErrorState({ kind: 'error', message: 'A geração não foi recebida pelo servidor. Confira sua sessão e tente novamente; nenhum crédito foi cobrado.' });
    }, 25_000);
    return () => { stopped = true; window.clearInterval(timer); window.clearTimeout(watchdog); };
  }, [activeJobId, errorState, ownerId]);

  React.useEffect(() => {
    setActiveJobId(clientJobId);
    completedRef.current = false;
    setErrorState(null);
    setCurrentStage('reading_catalog');
    setServerStatus('not_received');
    setUsageSummary(null);
    setServerFloorPct(8);
  }, [clientJobId]);

  const synthesisProgressActive = !errorState && currentStage !== 'completed';
  const synthesisBasePct = Math.max(serverFloorPct, STAGE_BASE_PROGRESS[currentStage] ?? 14);
  const synthesisCeilingPct = currentStage === 'publishing' ? 96
    : serverStatus === 'validated_draft' ? 90
      : serverStatus === 'provider_streaming' ? 82
        : serverStatus === 'provider_request_started' ? 56
          : serverStatus === 'checking_credits' || serverStatus === 'validating_input' ? 38 : 22;

  React.useEffect(() => {
    if (!activeJobId || startedJobRef.current === activeJobId || completedRef.current) return;
    startedJobRef.current = activeJobId;

    let cancelled = false;
    const synthesisOpts = synthesisOptions;

    const run = async () => {
      try {
        if (!synthesisOpts.pipelineBrief) {
          throw new Error('Ficha do negócio incompleta. Volte e revise as cinco respostas antes de gerar.');
        }
          setCurrentStage('reading_catalog');
          setMicroSteps([{ text: 'Montando sua vitrine e seu atendimento no WhatsApp...', at: new Date().toISOString() }]);
          const requestAbort = new AbortController();
          requestAbortRef.current = requestAbort;
          const pipelineRes = await authenticatedFetch('/api/pipeline/build-package', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: requestAbort.signal,
            body: JSON.stringify({ input: synthesisOpts.pipelineInput, questionsJson: synthesisOpts.questionsJson, storeBrief: synthesisOpts.pipelineBrief, extraIds: synthesisOpts.pipelineExtraIds || [], rendererMode: 'editorial_html_v18', clientJobId: activeJobId, replayOnly }),
          }, ownerId);
          const pipelineData = await pipelineRes.json().catch(() => null) as {
            ok?: boolean; error?: string; vitrineHtml?: string; extraPages?: Record<string, string>; whatsappPack?: unknown; creditsCharged?: number; balanceAfter?: number;
            rendererMode?: string; promptId?: string; promptHashes?: { storefront?: string | null; whatsapp?: string | null };
            trace?: { usageSummary?: typeof usageSummary; finishReason?: string };
          } | null;
          if (pipelineData?.trace?.usageSummary) setUsageSummary(pipelineData.trace.usageSummary);
          if (!pipelineRes.ok || !pipelineData?.ok || !pipelineData.vitrineHtml || !pipelineData.whatsappPack) {
            throw new Error(pipelineData?.error || 'Não foi possível gerar o pacote completo. Tente novamente.');
          }
          if (pipelineData.rendererMode !== 'editorial_html_v18' || pipelineData.promptId !== 'estacao2_editorial_html_v18' || !pipelineData.promptHashes?.storefront || !pipelineData.promptHashes?.whatsapp) {
            throw new Error('Não foi possível concluir a publicação agora. Tente novamente.');
          }
          const requiredExtraFiles: Record<string, string> = {
            campanha_natal_presente: 'campanha-natal.html',
            combo_vip_upsell: 'combo-vip-upsell.html',
            oferta_entrada_downsell: 'oferta-entrada-downsell.html',
          };
          if ((synthesisOpts.pipelineExtraIds || []).some((id) => !requiredExtraFiles[id] || !pipelineData.extraPages?.[requiredExtraFiles[id]])) {
            throw new Error('Uma das telas extras selecionadas não foi entregue. A loja não foi publicada.');
          }
          if (cancelled) return;
          setCurrentStage('publishing');
          const latestProfile = await loadBusinessProfile(ownerId);
          let publishRes = await authenticatedFetch('/api/workspace/cg1/publish', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ expectedRevision: latestProfile.revision, clientJobId: activeJobId }),
          }, ownerId);
          if (publishRes.status === 409) {
            const refreshedProfile = await loadBusinessProfile(ownerId);
            publishRes = await authenticatedFetch('/api/workspace/cg1/publish', {
              method: 'POST', headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ expectedRevision: refreshedProfile.revision, clientJobId: activeJobId }),
            }, ownerId);
          }
          const publication = await publishRes.json().catch(() => null) as { ok?: boolean; error?: string; creditsCharged?: number; balanceAfter?: number } | null;
          if (!publishRes.ok || !publication?.ok) throw new Error(publication?.error || 'A publicação falhou; o pacote continua em rascunho.');
          const publishedSnap = await loadBusinessProfile(ownerId);
          if (cancelled) return;
          window.dispatchEvent(new CustomEvent('companygen:cg1-state-refresh', { detail: { ownerId, stateDoc: {
            schemaVersion: 'cg/1.0', storeId: initialProfile.business?.name || 'store',
            htmlPublic: pipelineData.vitrineHtml, htmlEditor: pipelineData.vitrineHtml,
            extraPages: pipelineData.extraPages,
          } } }));
          completedRef.current = true;
          setServerFloorPct(100);
          setCurrentStage('completed');
          window.setTimeout(() => { if (!cancelled) onCompleted(publishedSnap, { ok: true, generatedBy: 'pipeline', creditsCharged: publication.creditsCharged, balanceAfter: publication.balanceAfter }); }, 300);
          return;
      } catch (err) {
        if (cancelled) return;
        setCurrentStage('error');
        setErrorState({
          kind: (err as { status?: number })?.status === 402 ? 'credits' : 'error',
          message:
            err instanceof Error
              ? err.message
              : 'Falha de conexão ao gerar sua loja. Tente novamente sem perder seus dados.',
        });
      }
    };

    void run();

    return () => {
      cancelled = true;
    };
  }, [activeJobId, initialProfile, onCompleted, ownerId, seedProducts, synthesisOptions, replayOnly, retryNonce]);

  const handleRetry = () => {
    startedJobRef.current = '';
    completedRef.current = false;
    setErrorState(null);
    setCurrentStage('reading_catalog');
    setServerFloorPct(8);
    setServerStatus('not_received');
    setUsageSummary(null);
    setReplayOnly(true);
    setRetryNonce((value) => value + 1);
  };

  const activeIdx = stageIndexOf(currentStage);

  return (
    <div
      data-testid="synthesis-stage"
      className="flex min-h-dvh w-full flex-col items-center justify-center bg-[#F8FAFC] px-6 py-12 text-[#09090B]"
      style={{
        backgroundImage:
          'radial-gradient(circle at 50% 0%, rgba(37, 99, 235, 0.05) 0%, transparent 55%)',
      }}
    >
      <div className="w-full max-w-[680px]">
        <m.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.25 }}
          className="rounded-[24px] border border-[#E2E8F0] bg-white p-6 shadow-[0_20px_50px_-12px_rgba(15,23,42,0.08)] sm:p-8"
        >
          <div className="mb-6 flex items-center justify-between gap-4">
            <div>
              <p className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[#2563EB]">
                Preparando vitrine de produção
              </p>
              <h1 className="mt-1 text-2xl font-extrabold tracking-[-0.03em] text-[#09090B]">
                {initialProfile.business?.name || 'Minha Loja'}
              </h1>
            </div>
            {errorState ? (
              <AlertCircle className="size-5 shrink-0 text-[#EF4444]" aria-hidden="true" />
            ) : currentStage === 'completed' ? (
              <Check className="size-5 shrink-0 text-[#09090B]" aria-hidden="true" />
            ) : (
              <Loader2 className="size-5 shrink-0 animate-spin text-[#09090B]" aria-hidden="true" />
            )}
          </div>

          {/* Barra de Progresso Numérica isolada (move suavemente até 80%+ durante geração e 100% ao finalizar) */}
          <div className="mb-5">
            <AsymptoticProgressBar
              compact
              active={synthesisProgressActive}
              initialPct={10}
              floorPct={synthesisBasePct}
              capPct={synthesisCeilingPct}
              externalPct={currentStage === 'completed' ? 100 : undefined}
              label="Progresso da construção"
              tone={errorState ? 'red' : currentStage === 'completed' ? 'emerald' : 'blue'}
              barTestId="synthesis-progress-bar"
              pctTestId="synthesis-progress-pct"
              className="border-0 bg-transparent p-0 dark:bg-transparent"
            />
          </div>

          {/* 6 Estágios Reais do Servidor (STORE_MOLDE_JOBS) */}
          <div className="space-y-2.5">
            {ORDERED_STAGES.map((step, idx) => {
              const isDone = currentStage === 'completed' || (!errorState && idx < activeIdx);
              const isCurrent = !errorState && currentStage !== 'completed' && idx === activeIdx;
              return (
                <div
                  key={step.stage}
                  data-testid={`synthesis-stage-${step.stage}`}
                  className={cn(
                    'flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-[14px] transition-colors',
                    isCurrent
                      ? 'bg-[#EFF6FF] font-semibold text-[#09090B]'
                      : isDone
                        ? 'text-[#09090B]'
                        : 'text-[#94A3B8]',
                  )}
                >
                  <span
                    className={cn(
                      'flex size-5 shrink-0 items-center justify-center rounded-full text-[11px]',
                      isDone
                        ? 'bg-[#10B981] text-white'
                        : isCurrent
                          ? 'bg-[#2563EB] text-white'
                          : 'border border-[#CBD5E1] bg-white text-[#94A3B8]',
                    )}
                  >
                    {isDone ? (
                      <Check className="size-3" aria-hidden="true" />
                    ) : isCurrent ? (
                      <Loader2 className="size-3 animate-spin" aria-hidden="true" />
                    ) : (
                      idx + 1
                    )}
                  </span>
                  <span>{step.label}</span>
                </div>
              );
            })}
          </div>

          {completedArtifacts.length > 0 ? (
            <div
              data-testid="synthesis-completed-artifacts"
              className="mt-4 flex flex-wrap gap-2 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3"
            >
              {completedArtifacts.map((label) => (
                <span
                  key={label}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#BBF7D0] bg-[#DCFCE7] px-2.5 py-1 text-xs font-semibold text-[#166534]"
                >
                  <Check className="size-3" aria-hidden="true" />
                  {label}
                </span>
              ))}
            </div>
          ) : null}

          {/* Banner de Erro Transparente (HTTP 402 ou Erro de API: Nunca Mock Falso) */}
          {errorState ? (
            <div
              role="alert"
              data-testid="synthesis-error-banner"
              className="mt-6 rounded-2xl border border-red-200 bg-red-50/80 p-4"
            >
              <p className="text-[14px] font-semibold text-red-900">{errorState.message}</p>
              <p className="mt-1 text-[12px] text-red-700">
                Nenhuma página fictícia foi publicada. Você pode tentar novamente ou ajustar seus dados.
              </p>
              {usageSummary ? (
                <p className="mt-2 text-[12px] text-red-800" data-testid="synthesis-usage">
                  0 créditos CompanyGen cobrados nessa tentativa.
                </p>
              ) : null}
              <div className="mt-4 flex flex-wrap items-center gap-2.5">
                {errorState.kind === 'credits' ? (
                  <ActionButton
                    variant="primary"
                    size={44}
                    data-testid="synthesis-recharge-btn"
                    leftIcon={<CreditCard className="size-4" />}
                    onClick={onOpenCheckout}
                  >
                    Recarregar Créditos
                  </ActionButton>
                ) : (
                  <ActionButton
                    variant="primary"
                    size={44}
                    data-testid="synthesis-retry-btn"
                    leftIcon={<RefreshCw className="size-4" />}
                    onClick={handleRetry}
                  >
                    Tentar Novamente
                  </ActionButton>
                )}
                <ActionButton
                  variant="secondary"
                  size={44}
                  data-testid="synthesis-back-btn"
                  leftIcon={<ArrowLeft className="size-4" />}
                  onClick={onBackToIgnition}
                >
                  Voltar aos dados
                </ActionButton>
              </div>
            </div>
          ) : null}

          {/* Feed Ao Vivo do Construtor (Micro-respostas em tempo real + Ativos) */}
          {!errorState && microSteps.length > 0 ? (
            <div
              data-testid="synthesis-micro-feed"
              className="mt-5 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5"
            >
              <p className="mb-2 font-mono text-[10.5px] font-bold uppercase tracking-wider text-slate-500">
                Construtor ao vivo ({microSteps.length} entregas)
              </p>
              <div className="max-h-28 space-y-1.5 overflow-y-auto text-xs text-slate-700">
                {microSteps.map((ms, idx) => (
                  <div key={`${ms.text}-${idx}`} className="flex items-start gap-2">
                    <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-emerald-500" />
                    <span>{ms.text}</span>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {/* Mini-cards dos Produtos Reais em Fila */}
          {!errorState && displayProducts.length > 0 ? (
            <div className="mt-6 border-t border-[#F1F5F9] pt-5">
              <p className="mb-3 font-mono text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                Produtos sendo preparados ({displayProducts.length})
              </p>
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                {displayProducts.map((prod, idx) => (
                  <m.div
                    key={prod.id}
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.25, delay: idx * 0.08 }}
                    className="flex flex-col justify-between rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-[12px] font-semibold text-[#09090B]">
                        {prod.name}
                      </p>
                      <p className="truncate text-[11px] text-[#64748B]">{prod.category}</p>
                    </div>
                    <p className="mt-2 font-mono text-[12px] font-bold tabular-nums text-[#09090B]">
                      {formatCurrencyBRL(prod.priceCents)}
                    </p>
                  </m.div>
                ))}
              </div>
            </div>
          ) : null}
        </m.div>
      </div>
    </div>
  );
}
