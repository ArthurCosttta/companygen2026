import * as React from 'react';
import { Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useVisibilityAwareInterval } from '@/hooks/useVisibilityAwareInterval';

export interface AsymptoticProgressBarProps {
  active: boolean;
  initialPct?: number;
  floorPct?: number;
  capPct?: number;
  externalPct?: number;
  label?: string;
  messages?: string[];
  tone?: 'blue' | 'emerald' | 'red';
  compact?: boolean;
  className?: string;
  containerTestId?: string;
  barTestId?: string;
  pctTestId?: string;
}

/**
 * Barra de carregamento isolada (React.memo) com progressão assintótica suave até `capPct` (padrão 80%).
 * Mantém o estado de tick contido neste nó folha para evitar re-renderizações pesadas da tela inteira.
 */
export const AsymptoticProgressBar = React.memo(function AsymptoticProgressBar({
  active,
  initialPct = 10,
  floorPct = 0,
  capPct = 80,
  externalPct,
  label = 'Processando ação',
  messages,
  tone = 'blue',
  compact = false,
  className,
  containerTestId,
  barTestId,
  pctTestId,
}: AsymptoticProgressBarProps) {
  const safeCap = Math.max(10, Math.min(100, Math.round(capPct)));
  const safeFloor = Math.max(0, Math.min(safeCap, Math.round(floorPct)));
  const startPct = Math.max(safeFloor, Math.min(safeCap, Math.round(initialPct)));

  const [pct, setPct] = React.useState<number>(() =>
    externalPct !== undefined ? Math.max(0, Math.min(100, Math.round(externalPct))) : startPct,
  );
  const [msgIdx, setMsgIdx] = React.useState(0);

  React.useEffect(() => {
    if (!active && externalPct === undefined) {
      setPct(startPct);
      setMsgIdx(0);
    }
  }, [active, externalPct, startPct]);

  React.useEffect(() => {
    setPct((prev) => {
      if (externalPct !== undefined) {
        return Math.max(0, Math.min(100, Math.round(externalPct)));
      }
      return Math.max(prev, safeFloor);
    });
  }, [externalPct, safeFloor]);

  const effectiveTarget =
    externalPct !== undefined
      ? Math.max(0, Math.min(100, Math.round(externalPct)))
      : Math.max(safeFloor, safeCap);

  useVisibilityAwareInterval(
    () => {
      setPct((prev) => {
        if (prev >= effectiveTarget) return prev;
        const remaining = effectiveTarget - prev;
        const step = Math.max(1, Math.min(6, Math.ceil(remaining * 0.14)));
        return Math.min(effectiveTarget, prev + step);
      });
    },
    active && pct < effectiveTarget ? 220 : null,
  );

  const msgCount = Array.isArray(messages) ? messages.length : 0;
  useVisibilityAwareInterval(
    () => {
      setMsgIdx((prev) => (prev + 1) % msgCount);
    },
    active && msgCount > 1 ? 1850 : null,
  );

  const displayPct =
    externalPct !== undefined ? Math.max(pct, Math.min(100, Math.round(externalPct))) : pct;
  const activeMessage =
    msgCount > 0 && messages ? messages[msgIdx % msgCount] : undefined;

  const barToneClass =
    tone === 'red'
      ? 'bg-[#EF4444]'
      : tone === 'emerald'
        ? 'bg-[#10B981]'
        : 'bg-[#2563EB]';

  return (
    <div
      data-testid={containerTestId}
      className={cn(
        compact
          ? 'w-full space-y-2 rounded-xl border border-slate-200 bg-slate-50/80 p-3 dark:border-white/10 dark:bg-[#18181B]'
          : 'flex flex-col items-center justify-center gap-3.5 rounded-[24px] border border-zinc-200 bg-white p-6 text-center dark:border-white/10 dark:bg-[#222226]',
        className,
      )}
    >
      {!compact ? (
        <Loader2
          className={cn(
            'size-6',
            active && displayPct < 100 ? 'animate-spin text-[#2563EB]' : 'text-[#10B981]',
          )}
          aria-hidden="true"
        />
      ) : null}

      <div className={cn('w-full space-y-1.5', compact ? '' : 'max-w-sm px-2')}>
        <div
          role="progressbar"
          aria-label={label}
          aria-valuenow={displayPct}
          aria-valuemin={0}
          aria-valuemax={100}
          data-testid={barTestId}
          className="h-2.5 w-full overflow-hidden rounded-full bg-zinc-200 dark:bg-white/10"
        >
          <div
            className={cn(
              'h-full rounded-full transition-[width] duration-300 ease-out will-change-[width]',
              barToneClass,
            )}
            style={{ width: `${displayPct}%` }}
          />
        </div>
        <div className="flex items-center justify-between gap-2 text-[11px] font-bold text-zinc-500 dark:text-zinc-400">
          <span className="truncate">{label}</span>
          <span data-testid={pctTestId} className="cg-tabular font-mono text-zinc-900 dark:text-white">
            {displayPct}%
          </span>
        </div>
      </div>

      {activeMessage ? (
        <p className="text-xs font-semibold text-[#09090B] dark:text-white">{activeMessage}</p>
      ) : null}
    </div>
  );
});
