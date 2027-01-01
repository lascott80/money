import React from 'react';
import { formatCurrencyParts } from '../lib/format';

interface HeroAmountProps {
  cents: number;
  showSign?: boolean;
  className?: string;
  centsClassName?: string;
}

/**
 * Renders prominent currency KPIs with emphasized whole dollars and subtly softened cents.
 */
export function HeroAmount({
  cents,
  showSign = false,
  className = '',
  centsClassName = 'text-[0.74em] font-semibold opacity-70',
}: HeroAmountProps) {
  const { sign, whole, cents: centsPart } = formatCurrencyParts(cents, { showSign });
  return (
    <span className={`tabular-nums ${className}`}>
      {sign}
      {whole}
      <span className={centsClassName}>{centsPart}</span>
    </span>
  );
}

interface EmptyStateProps {
  icon: React.ReactNode;
  title: string;
  description?: string;
  action?: React.ReactNode;
  compact?: boolean;
  className?: string;
}

export function EmptyState({
  icon,
  title,
  description,
  action,
  compact = false,
  className = '',
}: EmptyStateProps) {
  return (
    <div
      className={`flex flex-col items-center justify-center text-center ${
        compact ? 'px-4 py-7' : 'px-6 py-12'
      } ${className}`}
    >
      <div
        className={`grid place-items-center rounded-2xl bg-money-accent-soft text-money-accent ring-1 ring-money-focus/20 shadow-2xs ${
          compact ? 'mb-2.5 size-10' : 'mb-3.5 size-12'
        }`}
      >
        {icon}
      </div>
      <h3 className={`${compact ? 'text-xs' : 'text-sm'} font-bold text-money-ink tracking-tight`}>
        {title}
      </h3>
      {description && (
        <p className="mt-1 max-w-xs text-xs leading-relaxed text-money-muted">{description}</p>
      )}
      {action && <div className="mt-3.5">{action}</div>}
    </div>
  );
}

export function SkeletonBar({ className = '' }: { className?: string }) {
  return <div aria-hidden="true" className={`money-shimmer rounded-md ${className}`} />;
}

export function BudgetTableSkeleton() {
  return (
    <div role="status" aria-label="Loading budget" className="space-y-3 py-1">
      {[0, 1].map((groupIdx) => (
        <div
          key={groupIdx}
          className="money-card rounded-xl border border-money-line bg-money-paper overflow-hidden"
        >
          <div className="flex items-center justify-between px-4 py-3 bg-money-inset/80 border-b border-money-divider">
            <div className="flex items-center gap-2.5">
              <SkeletonBar className="size-2.5 rounded-full" />
              <SkeletonBar className="h-3.5 w-32" />
            </div>
            <div className="flex items-center gap-6">
              <SkeletonBar className="h-3.5 w-16" />
              <SkeletonBar className="hidden sm:block h-3.5 w-14" />
              <SkeletonBar className="h-5 w-16 rounded-full" />
            </div>
          </div>
          <div className="divide-y divide-money-divider">
            {[0, 1, 2, 3].map((rowIdx) => (
              <div key={rowIdx} className="flex items-center justify-between gap-4 px-4 py-3">
                <div className="min-w-0 flex-1 space-y-2">
                  <SkeletonBar className={`h-3.5 ${rowIdx % 2 === 0 ? 'w-36' : 'w-28'}`} />
                  <SkeletonBar className="h-1.5 w-44 max-w-full rounded-full" />
                </div>
                <div className="flex items-center gap-5 shrink-0">
                  <SkeletonBar className="h-8 w-22 rounded-lg" />
                  <SkeletonBar className="hidden sm:block h-3.5 w-14" />
                  <SkeletonBar className="h-6 w-18 rounded-full" />
                </div>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

export function TransactionListSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div role="status" aria-label="Loading transactions" className="divide-y divide-money-divider">
      <div className="flex items-center justify-between px-4 py-2 bg-money-inset/75">
        <SkeletonBar className="h-3 w-28" />
        <SkeletonBar className="h-3 w-16" />
      </div>
      {Array.from({ length: rows }).map((_, idx) => (
        <div key={idx} className="flex items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <SkeletonBar className="size-9 rounded-xl shrink-0" />
            <div className="space-y-1.5 min-w-0 flex-1">
              <SkeletonBar className={`h-3.5 ${idx % 2 === 0 ? 'w-36' : 'w-28'}`} />
              <SkeletonBar className="h-2.5 w-44 max-w-full" />
            </div>
          </div>
          <div className="flex items-center gap-2.5 shrink-0">
            <SkeletonBar className="h-4 w-16" />
            <SkeletonBar className="size-5 rounded-full" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function DashboardBudgetSkeleton() {
  return (
    <div role="status" aria-label="Loading budget snapshot" className="divide-y divide-money-divider">
      {[0, 1, 2, 3].map((idx) => (
        <div key={idx} className="px-4 py-3 space-y-2">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <SkeletonBar className="size-2 rounded-full" />
              <SkeletonBar className={`h-3.5 ${idx % 2 === 0 ? 'w-32' : 'w-24'}`} />
            </div>
            <SkeletonBar className="h-5 w-16 rounded-full" />
          </div>
          <SkeletonBar className="h-1.5 w-full rounded-full" />
        </div>
      ))}
    </div>
  );
}

export function ReviewListSkeleton() {
  return (
    <div role="status" aria-label="Loading review items" className="space-y-3">
      {[0, 1, 2].map((idx) => (
        <div
          key={idx}
          className="money-card rounded-xl border border-money-line bg-money-paper p-4 space-y-3"
        >
          <div className="flex items-center justify-between">
            <SkeletonBar className="h-3.5 w-36" />
            <SkeletonBar className="h-5 w-14 rounded-full" />
          </div>
          <div className="flex items-center gap-3">
            <SkeletonBar className="size-9 rounded-xl shrink-0" />
            <div className="flex-1 space-y-1.5">
              <SkeletonBar className="h-3.5 w-40" />
              <SkeletonBar className="h-2.5 w-28" />
            </div>
            <SkeletonBar className="h-8 w-20 rounded-lg" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function ChartAreaSkeleton({ heightClass = 'h-60' }: { heightClass?: string }) {
  return (
    <div
      role="status"
      aria-label="Loading chart"
      className={`${heightClass} flex items-end justify-between gap-3 px-4 pt-8 pb-4`}
    >
      {[42, 68, 54, 86, 62, 74].map((pct, i) => (
        <div key={i} className="flex-1 flex flex-col items-center justify-end h-full gap-2">
          <div className="w-full max-w-10 money-shimmer rounded-t-lg" style={{ height: `${pct}%` }} />
          <SkeletonBar className="h-2.5 w-8" />
        </div>
      ))}
    </div>
  );
}
