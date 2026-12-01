import * as React from 'react';
import { cn } from '@/lib/utils';

/**
 * Container BentoGrid seguindo a matemática exata:
 * - 4 colunas no desktop (`lg:grid-cols-4`), 1 coluna no celular
 * - gap único de 16px (`gap-4`)
 * - 1 única paleta e sistema consistente de raios (24px) e padding (24px)
 */
export interface BentoGridProps {
  children: React.ReactNode;
  className?: string;
  'data-testid'?: string;
  ariaLabel?: string;
}

export function BentoGrid({
  children,
  className,
  'data-testid': dataTestId,
  ariaLabel,
}: BentoGridProps) {
  return (
    <section
      aria-label={ariaLabel}
      data-testid={dataTestId}
      className={cn(
        'grid grid-cols-1 gap-4 lg:grid-cols-4 lg:auto-rows-[minmax(196px,auto)]',
        className,
      )}
    >
      {children}
    </section>
  );
}

export type BentoTileVariant = 'hero' | 'wide' | 'standard';

export interface BentoTileProps {
  id: string;
  variant?: BentoTileVariant;
  isHovered?: boolean;
  hasAnyHovered?: boolean;
  isPulsing?: boolean;
  interactive?: boolean;
  onHoverChange?: (hoveredId: string | null) => void;
  onClick?: () => void;
  className?: string;
  'data-testid'?: string;
  children: React.ReactNode;
}

/**
 * Célula Bento individual:
 * - Hero (`2x2`), Wide (`2x1`) ou Standard (`1x1`), mantendo Hero sempre no topo no mobile
 * - Raio único `24px`, padding fixo `24px` (`p-6`)
 * - Tema claro sempre com fundo branco sólido (`#FFFFFF`) e palavra forte (`#09090B`), sem vidro
 * - Crescimento/destaque responsivo de `0.4s` sob hover/foco e pulso conectado entre células
 */
export function BentoTile({
  id,
  variant = 'standard',
  isHovered = false,
  hasAnyHovered = false,
  isPulsing = false,
  interactive = false,
  onHoverChange,
  onClick,
  className,
  'data-testid': dataTestId,
  children,
}: BentoTileProps) {
  const spanClasses =
    variant === 'hero'
      ? 'order-first lg:order-none lg:col-span-2 lg:row-span-2'
      : variant === 'wide'
        ? 'lg:col-span-2 lg:row-span-1'
        : 'lg:col-span-1 lg:row-span-1';

  return (
    <article
      data-testid={dataTestId || `bento-tile-${id}`}
      data-bento-variant={variant}
      onMouseEnter={() => onHoverChange?.(id)}
      onMouseLeave={() => onHoverChange?.(null)}
      onFocus={() => onHoverChange?.(id)}
      onBlur={() => onHoverChange?.(null)}
      onClick={onClick}
      className={cn(
        'group relative flex flex-col justify-between overflow-hidden rounded-[24px] border p-6',
        'transition-all duration-[400ms] ease-[cubic-bezier(0.16,1,0.3,1)]',
        'bg-white border-[#CBD5E1] text-[#09090B] shadow-[0_2px_10px_rgba(9,9,11,0.03)]',
        'dark:bg-[#222226] dark:border-white/15 dark:text-white',
        spanClasses,
        interactive ? 'cursor-pointer active:scale-[0.99]' : '',
        isHovered
          ? 'z-10 scale-[1.018] border-[#09090B]/45 shadow-[0_18px_38px_rgba(9,9,11,0.10)] dark:border-white/40 dark:shadow-[0_18px_40px_rgba(0,0,0,0.45)]'
          : hasAnyHovered
            ? 'opacity-90'
            : '',
        isPulsing
          ? 'ring-2 ring-[#2563EB] border-[#2563EB] shadow-[0_0_0_4px_rgba(37,99,235,0.16)] dark:ring-[#10B981] dark:border-[#10B981]'
          : '',
        className,
      )}
    >
      {children}
    </article>
  );
}

/**
 * Sequenciador de pulso conectado entre células (conta 1 história em cadeia: 0ms -> 150ms -> 300ms).
 */
export function useBentoPulseChain() {
  const [pulsingId, setPulsingId] = React.useState<string | null>(null);
  const timersRef = React.useRef<number[]>([]);

  const clearTimers = React.useCallback(() => {
    for (const t of timersRef.current) window.clearTimeout(t);
    timersRef.current = [];
  }, []);

  React.useEffect(() => () => clearTimers(), [clearTimers]);

  const triggerChain = React.useCallback(
    (sequence: string[], stepMs = 180) => {
      clearTimers();
      sequence.forEach((tileId, idx) => {
        const t = window.setTimeout(() => {
          setPulsingId(tileId);
        }, idx * stepMs);
        timersRef.current.push(t);
      });
      const endTimer = window.setTimeout(() => {
        setPulsingId(null);
      }, sequence.length * stepMs + 220);
      timersRef.current.push(endTimer);
    },
    [clearTimers],
  );

  return { pulsingId, triggerChain };
}
