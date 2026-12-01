import * as React from 'react';
import { Reorder, m } from 'motion/react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  GripVertical,
  ImagePlus,
  MapPin,
  Minus,
  Plus,
  Upload,
} from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * Especificação oficial de Motion @60fps para momentos filmáveis:
 * Antecipação (0-10f) + Transição (10-12f Out) + Ação (12-30f InOut) + Settle (30-40f).
 */
export const MOTION_SPEC = Object.freeze({
  fps: 60,
  anticipationFrames: 10,
  transitionInFrames: 12,
  transitionOutFrames: 8,
  actionFrames: 18,
  settleFrames: 10,
  spring: { type: 'spring' as const, stiffness: 170, damping: 26 },
  easeOut: [0.16, 1, 0.3, 1] as [number, number, number, number],
  easeIn: [0.7, 0, 0.84, 0] as [number, number, number, number],
  easeInOut: [0.45, 0, 0.55, 1] as [number, number, number, number],
  easeBackOut: [0.34, 1.56, 0.64, 1] as [number, number, number, number],
});

/** Número que sobe contando progressivamente na abertura (herói numérico). */
export function CountUpNumber({
  value,
  prefix = '',
  suffix = '',
  className,
  decimals = 0,
}: {
  value: number;
  prefix?: string;
  suffix?: string;
  className?: string;
  decimals?: number;
}) {
  const [display, setDisplay] = React.useState(0);

  React.useEffect(() => {
    const safeTarget = Number.isFinite(value) ? value : 0;
    const durationMs = 420;
    const start = performance.now();
    let rafId = 0;

    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / durationMs);
      const eased = 1 - Math.pow(1 - t, 3);
      setDisplay(safeTarget * eased);
      if (t < 1) rafId = requestAnimationFrame(tick);
      else setDisplay(safeTarget);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [value]);

  const formatted =
    decimals > 0
      ? display.toFixed(decimals).replace('.', ',')
      : String(Math.round(display));

  return (
    <span className={cn('cg-tabular', className)} data-filmable="count-up">
      {prefix}
      {formatted}
      {suffix}
    </span>
  );
}

/** Check SVG que se desenha sozinho na conclusão / confirmação. */
export function DrawInCheck({
  active = true,
  className,
}: {
  active?: boolean;
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      data-filmable="check-draw"
      className={cn('size-4', className)}
    >
      <m.path
        d="M5 13l4 4L19 7"
        initial={{ pathLength: 0, opacity: 0.4 }}
        animate={{ pathLength: active ? 1 : 0, opacity: active ? 1 : 0.35 }}
        transition={{ duration: 0.25, ease: MOTION_SPEC.easeOut }}
      />
    </svg>
  );
}

/** Slider tátil sem atraso (momento filmável: número acompanhando o dedo). */
export function TactileSlider({
  id,
  label,
  whyLine,
  min,
  max,
  step = 5,
  value,
  onChange,
  formatValue,
}: {
  id: string;
  label: string;
  whyLine: string;
  min: number;
  max: number;
  step?: number;
  value: number;
  onChange: (next: number) => void;
  formatValue?: (val: number) => string;
}) {
  const pct = max > min ? Math.max(0, Math.min(100, ((value - min) / (max - min)) * 100)) : 0;
  const displayStr = formatValue ? formatValue(value) : String(value);

  return (
    <div
      data-filmable="slider-number"
      className="space-y-2.5 rounded-2xl border border-zinc-200 bg-white p-4 dark:border-white/10 dark:bg-[#222226]"
    >
      <div className="flex items-baseline justify-between gap-3">
        <div>
          <label htmlFor={id} className="block text-sm font-bold text-[#09090B] dark:text-white">
            {label}
          </label>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">{whyLine}</p>
        </div>
        <m.span
          key={value}
          initial={{ scale: 1.08 }}
          animate={{ scale: 1 }}
          transition={MOTION_SPEC.spring}
          className="cg-tabular shrink-0 rounded-xl bg-[#EFF6FF] px-3 py-1 text-lg font-extrabold text-[#2563EB] dark:bg-blue-950/60 dark:text-blue-400"
        >
          {displayStr}
        </m.span>
      </div>

      <div className="relative flex min-h-[48px] items-center">
        <div className="h-2.5 w-full overflow-hidden rounded-full bg-zinc-200 dark:bg-white/10">
          <div
            className="h-full rounded-full bg-[#2563EB] transition-[width] duration-75"
            style={{ width: `${pct}%` }}
          />
        </div>
        <input
          id={id}
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={(e) => onChange(Number(e.target.value))}
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 size-6 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[#2563EB] bg-white shadow-sm"
          style={{ left: `${pct}%` }}
        />
      </div>

      <div className="flex justify-between text-[11px] font-semibold text-zinc-400 dark:text-zinc-500">
        <span>{formatValue ? formatValue(min) : min}</span>
        <span>{formatValue ? formatValue(max) : max}</span>
      </div>
    </div>
  );
}

/** Stepper + / - com pulso de escala no número. */
export function AnimatedStepper({
  label,
  whyLine,
  value,
  min = 1,
  max = 500,
  unit = '',
  onChange,
}: {
  label: string;
  whyLine: string;
  value: number;
  min?: number;
  max?: number;
  unit?: string;
  onChange: (next: number) => void;
}) {
  return (
    <div
      data-filmable="stepper-pulse"
      className="flex items-center justify-between gap-4 rounded-2xl border border-zinc-200 bg-white p-4 dark:border-white/10 dark:bg-[#222226]"
    >
      <div className="min-w-0">
        <p className="text-sm font-bold text-[#09090B] dark:text-white">{label}</p>
        <p className="text-xs text-zinc-500 dark:text-zinc-400">{whyLine}</p>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <button
          type="button"
          onClick={() => onChange(Math.max(min, value - 1))}
          disabled={value <= min}
          aria-label={`Diminuir ${label}`}
          className="flex size-12 items-center justify-center rounded-xl border border-zinc-200 bg-zinc-50 text-[#09090B] transition hover:bg-zinc-100 disabled:opacity-40 dark:border-white/15 dark:bg-[#2B2B31] dark:text-white"
        >
          <Minus className="size-4" strokeWidth={2} aria-hidden="true" />
        </button>
        <m.div
          key={value}
          initial={{ scale: 1.18 }}
          animate={{ scale: 1 }}
          transition={MOTION_SPEC.spring}
          className="cg-tabular min-w-[68px] text-center"
        >
          <span className="text-xl font-extrabold text-[#09090B] dark:text-white">{value}</span>
          {unit ? (
            <span className="block text-[10px] font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
              {unit}
            </span>
          ) : null}
        </m.div>
        <button
          type="button"
          onClick={() => onChange(Math.min(max, value + 1))}
          disabled={value >= max}
          aria-label={`Aumentar ${label}`}
          className="flex size-12 items-center justify-center rounded-xl border border-zinc-200 bg-zinc-50 text-[#09090B] transition hover:bg-zinc-100 disabled:opacity-40 dark:border-white/15 dark:bg-[#2B2B31] dark:text-white"
        >
          <Plus className="size-4" strokeWidth={2} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

/** Toggle com flip de 6 quadros (~100ms) sincronizado ao estado exibido. */
export function FlipToggle({
  id,
  checked,
  onChange,
  title,
  valuePreview,
  activeLabel = 'Sim, confirmado',
  inactiveLabel = 'Não, ajustar',
  icon,
}: {
  id: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  title: string;
  valuePreview?: string;
  activeLabel?: string;
  inactiveLabel?: string;
  icon: React.ReactNode;
}) {
  return (
    <div
      data-filmable="toggle-flip"
      className={cn(
        'flex items-center justify-between gap-4 rounded-2xl border p-4 transition-colors',
        checked
          ? 'border-[#2563EB] bg-[#EFF6FF]/60 dark:border-blue-500/60 dark:bg-blue-950/20'
          : 'border-zinc-200 bg-white dark:border-white/10 dark:bg-[#222226]',
      )}
    >
      <div className="flex min-w-0 items-center gap-3.5">
        <div
          className={cn(
            'flex size-11 shrink-0 items-center justify-center rounded-xl transition-colors',
            checked
              ? 'bg-[#2563EB] text-white'
              : 'bg-zinc-100 text-zinc-600 dark:bg-white/10 dark:text-zinc-300',
          )}
        >
          {icon}
        </div>
        <div className="min-w-0">
          <p className="text-sm font-bold text-[#09090B] dark:text-white">{title}</p>
          {valuePreview ? (
            <p className="truncate font-mono text-xs font-semibold text-zinc-700 dark:text-zinc-300">
              {valuePreview}
            </p>
          ) : null}
          <p
            className={cn(
              'text-[11px] font-semibold',
              checked ? 'text-[#2563EB] dark:text-blue-400' : 'text-zinc-500 dark:text-zinc-400',
            )}
          >
            {checked ? activeLabel : inactiveLabel}
          </p>
        </div>
      </div>

      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={cn(
          'relative inline-flex h-8 w-14 shrink-0 items-center rounded-full border p-1 transition-colors',
          checked
            ? 'border-[#2563EB] bg-[#2563EB]'
            : 'border-zinc-300 bg-zinc-200 dark:border-white/20 dark:bg-zinc-700',
        )}
      >
        <m.span
          layout
          transition={{ duration: 0.1, ease: MOTION_SPEC.easeInOut }}
          className={cn(
            'size-6 rounded-full bg-white shadow-sm',
            checked ? 'ml-auto' : 'mr-auto',
          )}
        />
      </button>
    </div>
  );
}

/** Controle segmentado com pílula deslizante (layoutId animado). */
export function SlidingSegmentedControl<T extends string>({
  layoutGroupId,
  value,
  onChange,
  options,
}: {
  layoutGroupId: string;
  value: T;
  onChange: (next: T) => void;
  options: Array<{ value: T; label: string; badge?: string; icon?: React.ReactNode }>;
}) {
  return (
    <div
      data-filmable="segmented-pill"
      role="tablist"
      className="grid gap-1.5 rounded-2xl border border-zinc-200 bg-zinc-100 p-1.5 dark:border-white/10 dark:bg-[#141417]"
      style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
    >
      {options.map((opt) => {
        const active = value === opt.value;
        return (
          <button
            key={opt.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(opt.value)}
            className={cn(
              'relative flex min-h-[48px] items-center justify-center gap-2 rounded-xl px-3 text-xs font-bold transition-colors',
              active ? 'text-[#09090B] dark:text-white' : 'text-zinc-500 hover:text-[#09090B] dark:text-zinc-400',
            )}
          >
            {active ? (
              <m.span
                layoutId={layoutGroupId}
                transition={MOTION_SPEC.spring}
                className="absolute inset-0 rounded-xl border border-zinc-200/80 bg-white shadow-2xs dark:border-white/15 dark:bg-[#27272C]"
              />
            ) : null}
            <span className="relative z-10 flex items-center gap-1.5">
              {opt.icon ? (
                <span className={active ? 'text-[#2563EB] dark:text-blue-400' : 'text-zinc-400'}>
                  {opt.icon}
                </span>
              ) : null}
              <span>{opt.label}</span>
              {opt.badge ? (
                <span className="cg-tabular rounded-full bg-[#EFF6FF] px-1.5 py-0.5 text-[10px] text-[#2563EB] dark:bg-blue-950/60 dark:text-blue-300">
                  {opt.badge}
                </span>
              ) : null}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** Lista reordenável por arraste (ou setas acessíveis) para Top 5 produtos reais. */
export interface Top5ProductRow {
  sku: string;
  name: string;
  category: string;
  priceCents: number;
}

export function ReorderableTop5Cards({
  items,
  onReorder,
  accentLabel = '1º na capa',
}: {
  items: Top5ProductRow[];
  onReorder: (next: Top5ProductRow[]) => void;
  accentLabel?: string;
}) {
  const moveItem = (idx: number, delta: -1 | 1) => {
    const target = idx + delta;
    if (target < 0 || target >= items.length) return;
    const copy = [...items];
    const [picked] = copy.splice(idx, 1);
    copy.splice(target, 0, picked);
    onReorder(copy);
  };

  return (
    <Reorder.Group
      axis="y"
      values={items}
      onReorder={onReorder}
      data-filmable="drag-reorder-top5"
      className="space-y-2"
    >
      {items.map((item, idx) => {
        const isFirst = idx === 0;
        const priceLabel =
          item.priceCents > 0
            ? `R$ ${(item.priceCents / 100).toFixed(2).replace('.', ',')}`
            : 'Valor cadastrado';
        return (
          <Reorder.Item
            key={item.sku || item.name}
            value={item}
            transition={MOTION_SPEC.spring}
            whileDrag={{ scale: 1.03, boxShadow: '0 14px 28px rgba(9,9,11,0.14)' }}
            className={cn(
              'flex cursor-grab items-center justify-between gap-3 rounded-2xl border p-3.5 active:cursor-grabbing',
              isFirst
                ? 'border-[#2563EB] bg-[#EFF6FF]/60 dark:border-blue-500/70 dark:bg-blue-950/25'
                : 'border-zinc-200 bg-white dark:border-white/10 dark:bg-[#222226]',
            )}
          >
            <div className="flex min-w-0 items-center gap-3">
              <GripVertical className="size-4 shrink-0 text-zinc-400" strokeWidth={2} aria-hidden="true" />
              <span
                className={cn(
                  'cg-tabular flex size-8 shrink-0 items-center justify-center rounded-xl text-xs font-extrabold',
                  isFirst
                    ? 'bg-[#2563EB] text-white'
                    : 'bg-zinc-100 text-zinc-600 dark:bg-white/10 dark:text-zinc-300',
                )}
              >
                {idx + 1}º
              </span>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <p className="truncate text-sm font-bold text-[#09090B] dark:text-white">
                    {item.name}
                  </p>
                  {isFirst ? (
                    <span className="shrink-0 rounded-full bg-[#2563EB] px-2 py-0.5 text-[10px] font-bold text-white">
                      {accentLabel}
                    </span>
                  ) : null}
                </div>
                <p className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                  {item.category || 'Catálogo'} ·{' '}
                  <span className="cg-tabular font-bold text-[#09090B] dark:text-zinc-200">
                    {priceLabel}
                  </span>
                </p>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                disabled={idx === 0}
                onClick={() => moveItem(idx, -1)}
                aria-label={`Subir ${item.name}`}
                className="flex size-9 items-center justify-center rounded-lg border border-zinc-200 bg-white text-zinc-600 hover:text-[#09090B] disabled:opacity-30 dark:border-white/15 dark:bg-[#2B2B31] dark:text-zinc-300"
              >
                <ArrowUp className="size-3.5" strokeWidth={2} aria-hidden="true" />
              </button>
              <button
                type="button"
                disabled={idx === items.length - 1}
                onClick={() => moveItem(idx, 1)}
                aria-label={`Descer ${item.name}`}
                className="flex size-9 items-center justify-center rounded-lg border border-zinc-200 bg-white text-zinc-600 hover:text-[#09090B] disabled:opacity-30 dark:border-white/15 dark:bg-[#2B2B31] dark:text-zinc-300"
              >
                <ArrowDown className="size-3.5" strokeWidth={2} aria-hidden="true" />
              </button>
            </div>
          </Reorder.Item>
        );
      })}
    </Reorder.Group>
  );
}

/** Chips com contador real dos grupos da planilha que preenchem ao tocar. */
export function GroupCountChips({
  groups,
  selectedNames,
  onToggle,
}: {
  groups: Array<{ name: string; count: number }>;
  selectedNames: string[];
  onToggle: (name: string) => void;
}) {
  return (
    <div className="flex flex-wrap gap-2" data-filmable="chip-fill">
      {groups.map((grp) => {
        const selected = selectedNames.includes(grp.name);
        return (
          <m.button
            key={grp.name}
            type="button"
            whileTap={{ scale: 0.96 }}
            animate={{ scale: selected ? 1.03 : 1 }}
            transition={{ duration: 0.16, ease: MOTION_SPEC.easeBackOut }}
            onClick={() => onToggle(grp.name)}
            className={cn(
              'inline-flex min-h-[44px] items-center gap-2 rounded-full border px-3.5 py-2 text-xs font-bold transition-colors',
              selected
                ? 'border-[#2563EB] bg-[#2563EB] text-white'
                : 'border-zinc-200 bg-white text-[#09090B] hover:border-zinc-400 dark:border-white/15 dark:bg-[#222226] dark:text-white',
            )}
          >
            {selected ? <Check className="size-3.5" strokeWidth={2} aria-hidden="true" /> : null}
            <span>{grp.name}</span>
            <span
              className={cn(
                'cg-tabular rounded-full px-2 py-0.5 text-[10.5px]',
                selected
                  ? 'bg-white/20 text-white'
                  : 'bg-zinc-100 text-zinc-600 dark:bg-white/10 dark:text-zinc-300',
              )}
            >
              {grp.count}
            </span>
          </m.button>
        );
      })}
    </div>
  );
}

/** Cartão de decisão MECE desenhado (escala 1.0 -> 1.04 com backOut + cena estática). */
export function MeceDecisionCard({
  selected,
  onSelect,
  title,
  oneLineDesc,
  icon,
  scene,
  hero = false,
  testId,
}: {
  selected: boolean;
  onSelect: () => void;
  title: string;
  oneLineDesc: string;
  icon: React.ReactNode;
  scene?: React.ReactNode;
  hero?: boolean;
  testId?: string;
}) {
  return (
    <m.button
      type="button"
      data-testid={testId}
      data-filmable="card-select"
      onClick={onSelect}
      animate={{ scale: selected ? 1.04 : 1 }}
      whileTap={{ scale: 0.98 }}
      transition={{ duration: 0.22, ease: MOTION_SPEC.easeBackOut }}
      className={cn(
        'flex w-full flex-col justify-between gap-3 rounded-[22px] border text-left transition-colors',
        hero ? 'p-5' : 'p-4',
        selected
          ? 'border-2 border-[#2563EB] bg-[#EFF6FF]/60 shadow-sm dark:border-blue-500 dark:bg-blue-950/25'
          : 'border-zinc-200 bg-white hover:border-zinc-400 dark:border-white/10 dark:bg-[#222226]',
      )}
    >
      {scene ? (
        <div className="w-full overflow-hidden rounded-xl border border-zinc-200/70 bg-zinc-50 p-2.5 dark:border-white/10 dark:bg-[#18181B]">
          {scene}
        </div>
      ) : null}

      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <div
            className={cn(
              'flex shrink-0 items-center justify-center rounded-xl transition-colors',
              hero ? 'size-12' : 'size-10',
              selected
                ? 'bg-[#2563EB] text-white'
                : 'bg-zinc-100 text-zinc-500 dark:bg-white/10 dark:text-zinc-300',
            )}
          >
            {icon}
          </div>
          <div className="min-w-0">
            <p className="text-sm font-bold text-[#09090B] dark:text-white">{title}</p>
            <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">{oneLineDesc}</p>
          </div>
        </div>
        <span
          className={cn(
            'flex size-6 shrink-0 items-center justify-center rounded-full border transition-colors',
            selected
              ? 'border-[#2563EB] bg-[#2563EB] text-white'
              : 'border-zinc-300 bg-transparent text-transparent dark:border-white/20',
          )}
        >
          <DrawInCheck active={selected} className="size-3.5" />
        </span>
      </div>
    </m.button>
  );
}

/** Move @ayoships (recorte grande + vidro por cima + borda editorial): Fachada & Pin da Loja. */
export function FacadeAndPinHeroCard({
  storeName,
  address,
  onAddressChange,
  storefrontPhotoUrl,
  onUploadClick,
  onClearPhoto,
}: {
  storeName: string;
  address: string;
  onAddressChange: (val: string) => void;
  storefrontPhotoUrl: string;
  onUploadClick: () => void;
  onClearPhoto: () => void;
}) {
  return (
    <m.div
      initial={{ scale: 1.06, opacity: 0 }}
      animate={{ scale: 1, opacity: 1 }}
      transition={{ duration: 0.2, ease: MOTION_SPEC.easeOut }}
      className="relative overflow-hidden rounded-[24px] border border-zinc-200 bg-zinc-100 dark:border-white/15 dark:bg-[#141417]"
    >
      {storefrontPhotoUrl ? (
        <div className="relative h-52 w-full sm:h-60">
          <img
            src={storefrontPhotoUrl}
            alt={`Fachada ${storeName}`}
            className="h-full w-full object-cover"
          />
          <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/75 via-black/35 to-transparent p-4">
            <div className="flex items-end justify-between gap-3 rounded-2xl border border-white/20 bg-white/15 p-3 text-white backdrop-blur-md">
              <div className="min-w-0">
                <p className="text-xs font-bold uppercase tracking-wider text-white/80">
                  Fachada confirmada
                </p>
                <p className="truncate text-base font-extrabold">{storeName}</p>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={onUploadClick}
                  className="rounded-lg bg-white/20 px-2.5 py-1.5 text-xs font-bold text-white backdrop-blur hover:bg-white/30"
                >
                  Trocar
                </button>
                <button
                  type="button"
                  onClick={onClearPhoto}
                  className="rounded-lg bg-black/40 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-black/60"
                >
                  Remover
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className="flex flex-col justify-between gap-4 p-5 sm:p-6">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-[#2563EB] text-white">
                <MapPin className="size-6" strokeWidth={2} aria-hidden="true" />
              </div>
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-[#2563EB] dark:text-blue-400">
                  Pin da loja e fachada
                </p>
                <h3 className="text-lg font-extrabold text-[#09090B] dark:text-white">
                  {address.trim() || 'Informe endereço ou bairro de entrega'}
                </h3>
              </div>
            </div>
            <button
              type="button"
              data-testid="ignition-storefront-photo-btn"
              onClick={onUploadClick}
              className="inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-xl border border-zinc-200 bg-white px-3.5 text-xs font-bold text-[#09090B] hover:bg-zinc-50 dark:border-white/15 dark:bg-[#222226] dark:text-white"
            >
              <Upload className="size-4" strokeWidth={2} aria-hidden="true" />
              <span>Subir fachada</span>
            </button>
          </div>

          <input
            type="text"
            data-testid="ignition-address-input"
            value={address}
            onChange={(e) => onAddressChange(e.target.value)}
            placeholder="Ex: Av. Independência, 845, Setor Norte, Planaltina/GO"
            className="h-12 w-full rounded-xl border border-zinc-200 bg-white px-3.5 text-sm font-medium text-[#09090B] focus:border-[#2563EB] focus:outline-none dark:border-white/15 dark:bg-[#1B1B1F] dark:text-white"
          />
        </div>
      )}

      {storefrontPhotoUrl ? (
        <div className="border-t border-zinc-200/80 bg-white/90 p-3 dark:border-white/10 dark:bg-[#1B1B1F]">
          <div className="flex items-center gap-2">
            <MapPin className="size-4 shrink-0 text-[#2563EB]" strokeWidth={2} aria-hidden="true" />
            <input
              type="text"
              data-testid="ignition-address-input"
              value={address}
              onChange={(e) => onAddressChange(e.target.value)}
              placeholder="Confirme rua, bairro e cidade..."
              className="h-9 w-full bg-transparent text-xs font-semibold text-[#09090B] focus:outline-none dark:text-white"
            />
          </div>
        </div>
      ) : null}
    </m.div>
  );
}

/** Comparativo estático Antes x Depois para imagens por IA (zero preview ao vivo). */
export function BeforeAfterStaticSplit({
  productName,
  storeName,
}: {
  productName: string;
  storeName: string;
}) {
  return (
    <div className="grid grid-cols-2 gap-3 rounded-2xl border border-zinc-200 bg-zinc-50 p-3 dark:border-white/10 dark:bg-[#141417]">
      <div className="flex flex-col justify-between gap-2 rounded-xl border border-zinc-200 bg-white p-3 dark:border-white/10 dark:bg-[#222226]">
        <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">
          Antes · Catálogo
        </span>
        <div className="flex h-16 items-center justify-center rounded-lg border border-dashed border-zinc-300 bg-zinc-50 dark:border-white/15 dark:bg-[#18181B]">
          <ImagePlus className="size-5 text-zinc-400" strokeWidth={2} aria-hidden="true" />
        </div>
        <p className="truncate text-[11px] font-semibold text-zinc-600 dark:text-zinc-300">
          {productName}
        </p>
      </div>

      <div className="flex flex-col justify-between gap-2 rounded-xl border border-[#2563EB]/40 bg-[#EFF6FF]/60 p-3 dark:border-blue-500/40 dark:bg-blue-950/20">
        <span className="text-[10px] font-bold uppercase tracking-wider text-[#2563EB] dark:text-blue-400">
          Depois · Capa IA
        </span>
        <div className="flex h-16 flex-col items-start justify-end rounded-lg bg-[#2563EB] p-2 text-white">
          <span className="text-[10px] font-bold leading-tight">{storeName}</span>
          <span className="text-[9px] text-white/80">Iluminação editorial limpa</span>
        </div>
        <p className="truncate text-[11px] font-bold text-[#09090B] dark:text-white">
          Arte sob clique do lojista
        </p>
      </div>
    </div>
  );
}
