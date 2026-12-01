import { RefreshCw } from 'lucide-react';
import type { TokenTelemetryState } from '@/hooks/useHighSaturationNotifications';

interface LiveAiCostPanelProps {
  telemetry?: TokenTelemetryState | null;
  onRefresh?: () => void;
}

const USD_TO_BRL_ESTIMATE = 5.8;

function formatUsdMicro(usd: number): string {
  const safe = Math.max(0, Number(usd) || 0);
  if (safe === 0) return '$0.000000';
  return `$${safe.toFixed(6)}`;
}

function formatBrlApprox(usd: number): string {
  const brl = Math.max(0, Number(usd) || 0) * USD_TO_BRL_ESTIMATE;
  if (brl === 0) return 'R$ 0,00';
  if (brl < 0.01) return `~R$ ${brl.toFixed(4).replace('.', ',')}`;
  return `~R$ ${brl.toFixed(2).replace('.', ',')}`;
}

function formatTimeShort(iso?: string): string {
  if (!iso) return '--:--:--';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '--:--:--';
  return d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

export function LiveAiCostPanel({ telemetry, onRefresh }: LiveAiCostPanelProps) {
  const calls = telemetry?.calls ?? 0;
  const zeroReplies = telemetry?.zeroTokenReplies ?? 0;
  const totalMessages = calls + zeroReplies;
  const zeroPct = totalMessages > 0 ? Math.round((zeroReplies / totalMessages) * 100) : 0;

  const promptTokens = telemetry?.promptTokens ?? 0;
  const cacheHitTokens = telemetry?.cacheHitTokens ?? 0;
  const cacheMissTokens = telemetry?.cacheMissTokens ?? Math.max(0, promptTokens - cacheHitTokens);
  const completionTokens = telemetry?.completionTokens ?? 0;
  const totalTokens = telemetry?.totalTokens ?? 0;
  const totalCostUsd = telemetry?.totalCostUsd ?? 0;
  const avgCostUsd = calls > 0 ? totalCostUsd / calls : 0;
  const cacheHitPct = promptTokens > 0 ? Math.round((cacheHitTokens / promptTokens) * 100) : 0;
  const recentCalls = Array.isArray(telemetry?.recentCalls) ? telemetry.recentCalls : [];
  const lastCall = recentCalls[0];

  return (
    <div data-testid="wpp-live-ai-cost-panel" className="space-y-3.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="relative flex size-2.5" aria-hidden="true">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
            <span className="relative inline-flex size-2.5 rounded-full bg-emerald-500" />
          </span>
          <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
            Telemetria ao vivo · DeepSeek + Roteador Local
          </span>
        </div>
        {onRefresh && (
          <button
            type="button"
            data-testid="wpp-ai-cost-refresh"
            onClick={onRefresh}
            className="inline-flex items-center gap-1 text-xs font-semibold text-[#2563EB] dark:text-blue-400 hover:underline"
          >
            <RefreshCw className="size-3" />
            Atualizar
          </button>
        )}
      </div>

      <div className="grid grid-cols-2 gap-2.5">
        <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3 dark:border-white/10 dark:bg-white/[0.03]">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            Custo Acumulado IA
          </p>
          <p className="cg-tabular mt-1 text-base font-extrabold text-slate-900 dark:text-white">
            {formatUsdMicro(totalCostUsd)}
          </p>
          <p className="cg-tabular mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            {formatBrlApprox(totalCostUsd)} · média {formatUsdMicro(avgCostUsd)}/IA
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3 dark:border-white/10 dark:bg-white/[0.03]">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            Respostas 0-Token
          </p>
          <p className="cg-tabular mt-1 text-base font-extrabold text-emerald-600 dark:text-emerald-400">
            {zeroReplies} grátis <span className="text-xs font-semibold text-slate-500">({zeroPct}%)</span>
          </p>
          <p className="cg-tabular mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            {calls} chamada(s) DeepSeek · {totalMessages} total
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3 dark:border-white/10 dark:bg-white/[0.03]">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            Tokens Entrada (Cache)
          </p>
          <p className="cg-tabular mt-1 text-sm font-extrabold text-slate-900 dark:text-white">
            {promptTokens.toLocaleString('pt-BR')} tok
          </p>
          <p className="cg-tabular mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            Hit {cacheHitTokens.toLocaleString('pt-BR')} ({cacheHitPct}%) · Miss {cacheMissTokens.toLocaleString('pt-BR')}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3 dark:border-white/10 dark:bg-white/[0.03]">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            Saída &amp; Última Msg
          </p>
          <p className="cg-tabular mt-1 text-sm font-extrabold text-slate-900 dark:text-white">
            {completionTokens.toLocaleString('pt-BR')} out · {totalTokens.toLocaleString('pt-BR')} tot
          </p>
          <p className="cg-tabular mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            {lastCall
              ? `Última: ${formatUsdMicro(lastCall.estimatedCostUsd)} (${lastCall.serverElapsedMs ?? 0} ms)`
              : 'Aguardando mensagens...'}
          </p>
        </div>
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <p className="text-xs font-bold text-slate-700 dark:text-slate-200">
            Extrato Micro por Mensagem (últimas {recentCalls.length})
          </p>
          <span className="text-[10px] text-slate-400">Estimativa DeepSeek Chat v3</span>
        </div>

        {recentCalls.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 p-4 text-center text-xs text-slate-500 dark:border-white/15 dark:text-slate-400">
            Nenhuma mensagem processada ainda nesta sessão. Envie uma mensagem no simulador ou WhatsApp para ver o custo micro em tempo real.
          </div>
        ) : (
          <div className="max-h-[260px] space-y-1.5 overflow-y-auto pr-1">
            {recentCalls.map((item, idx) => {
              const isFree = item.totalTokens === 0;
              return (
                <div
                  key={`${item.at}-${idx}`}
                  className="rounded-xl border border-slate-200/90 bg-white px-3 py-2 text-[11px] dark:border-white/10 dark:bg-[#222226]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span className="cg-tabular font-mono text-[10px] text-slate-400">
                        {formatTimeShort(item.at)}
                      </span>
                      <span className="truncate font-bold text-slate-800 dark:text-slate-100">
                        {item.customerName || 'Cliente'}
                      </span>
                      <span
                        className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold ${
                          isFree
                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                            : 'bg-blue-500/15 text-blue-700 dark:text-blue-300'
                        }`}
                      >
                        {item.modelUsed || (isFree ? 'local' : 'deepseek-chat')}
                      </span>
                    </div>
                    <span
                      className={`cg-tabular shrink-0 font-mono font-extrabold ${
                        isFree ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-900 dark:text-white'
                      }`}
                    >
                      {isFree ? '$0.000000' : formatUsdMicro(item.estimatedCostUsd)}
                    </span>
                  </div>
                  {item.messagePreview && (
                    <p className="mt-1 truncate text-[11px] text-slate-500 dark:text-slate-400">
                      &ldquo;{item.messagePreview}&rdquo;
                    </p>
                  )}
                  <div className="cg-tabular mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[10px] text-slate-500 dark:text-slate-400">
                    <span>in: {item.promptTokens}</span>
                    <span>hit: {item.cacheHitTokens}</span>
                    <span>miss: {item.cacheMissTokens}</span>
                    <span>out: {item.completionTokens}</span>
                    {typeof item.serverElapsedMs === 'number' && <span>{item.serverElapsedMs}ms</span>}
                    {item.intent && <span className="text-slate-400">· {item.intent}</span>}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
