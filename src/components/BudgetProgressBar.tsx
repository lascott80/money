import React from 'react';
import { Check } from 'lucide-react';
import { formatCurrency } from '../lib/format';

interface BudgetProgressBarProps {
  budgeted: number;
  activity: number;
  available: number;
  targetAmount: number;
  underfunded: number;
  /** Optional 0–100 day-of-month calendar pace marker */
  pacePct?: number;
  showWhenEmpty?: boolean;
  showLabel?: boolean;
  className?: string;
}

export function BudgetProgressBar({
  budgeted,
  activity,
  available,
  targetAmount,
  underfunded,
  pacePct,
  showWhenEmpty = false,
  showLabel = true,
  className = 'mt-1.5',
}: BudgetProgressBarProps) {
  const spent = activity < 0 ? Math.abs(activity) : 0;
  const totalPool = Math.max(budgeted, available + spent);

  // Overspent (< $0 available)
  if (available < 0) {
    return (
      <div className={`flex items-center gap-2 ${className}`}>
        <div className="h-1.5 flex-1 rounded-full bg-money-danger-soft overflow-hidden">
          <div className="h-full w-full rounded-full bg-money-danger transition-all duration-300" />
        </div>
        {showLabel && (
          <span className="text-[10px] font-semibold text-money-danger-ink whitespace-nowrap shrink-0 tabular-nums">
            Overspent
          </span>
        )}
      </div>
    );
  }

  // Underfunded toward monthly target
  if (targetAmount > 0 && underfunded > 0) {
    const fundedPct = Math.min(100, Math.max(0, (budgeted / targetAmount) * 100));
    const displayPct = budgeted > 0 ? Math.max(4, fundedPct) : 0;
    return (
      <div className={`flex items-center gap-2 ${className}`}>
        <div className="h-1.5 flex-1 rounded-full bg-money-caution-soft ring-1 ring-inset ring-money-caution/15 overflow-hidden">
          {displayPct > 0 && (
            <div
              className="h-full rounded-full bg-[#d97706] transition-all duration-300"
              style={{ width: `${displayPct}%` }}
            />
          )}
        </div>
        {showLabel && (
          <span className="text-[10px] font-semibold text-money-caution-ink whitespace-nowrap shrink-0 tabular-nums">
            {formatCurrency(underfunded)} to go
          </span>
        )}
      </div>
    );
  }

  // Untouched / empty category (no money assigned, spent, or target)
  if (totalPool <= 0 && spent === 0) {
    if (!showWhenEmpty) return null;
    return (
      <div className={`flex items-center gap-2 ${className}`}>
        <div className="h-1.5 flex-1 rounded-full bg-money-divider" />
        {showLabel && (
          <span className="text-[10px] font-medium text-money-muted whitespace-nowrap shrink-0">
            Not funded
          </span>
        )}
      </div>
    );
  }

  // Fully spent / settled on budget ($0 left, spent > 0)
  if (available === 0 && spent > 0) {
    return (
      <div className={`flex items-center gap-2 ${className}`}>
        <div className="h-1.5 flex-1 rounded-full bg-[#8ab3a1]/75 dark:bg-emerald-500/35 overflow-hidden" />
        {showLabel && (
          <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-slate-600 dark:text-slate-400 whitespace-nowrap shrink-0 tabular-nums">
            <Check className="w-2.5 h-2.5 text-money-positive-ink dark:text-emerald-400 stroke-[2.75]" />
            Fully spent
          </span>
        )}
      </div>
    );
  }

  // Active with available balance (> $0)
  const spentPct = totalPool > 0 ? Math.min(100, (spent / totalPool) * 100) : 0;
  const remainingPct = Math.max(0, 100 - spentPct);
  const low = totalPool > 0 && spentPct >= 85;

  const spentColor = low ? 'bg-[#f4d48e]' : 'bg-[#b7e2cd]';
  const remainingColor = low ? 'bg-[#d97706]' : 'bg-[#168a53]';

  const label =
    spent === 0
      ? 'Funded'
      : `${Math.round(spentPct)}% spent`;

  const labelClass =
    spent === 0
      ? 'text-money-positive-ink font-semibold'
      : low
        ? 'text-money-caution-ink font-semibold'
        : 'text-money-muted font-medium';

  return (
    <div className={`flex items-center gap-2 ${className}`}>
      <div
        title={
          pacePct !== undefined
            ? `Calendar pace: ${Math.round(pacePct)}% of month elapsed`
            : undefined
        }
        className="relative h-1.5 flex-1 rounded-full bg-money-divider overflow-visible"
      >
        <div className="h-full w-full rounded-full overflow-hidden flex">
          {spentPct > 0 && (
            <div
              className={`h-full transition-all duration-300 ${spentColor} ${
                remainingPct > 0 ? 'border-r-[1.5px] border-white dark:border-slate-900' : ''
              }`}
              style={{ width: `${spentPct}%` }}
            />
          )}
          {remainingPct > 0 && (
            <div
              className={`h-full transition-all duration-300 ${remainingColor}`}
              style={{ width: `${remainingPct}%`, minWidth: '4px' }}
            />
          )}
        </div>
        {pacePct !== undefined && spentPct > 0 && pacePct > 2 && pacePct < 98 && (
          <span
            aria-hidden="true"
            style={{ left: `${pacePct}%` }}
            className="pointer-events-none absolute -top-0.5 -bottom-0.5 w-[2px] -translate-x-1/2 rounded-full bg-slate-900/75 dark:bg-white/85 shadow-2xs"
          />
        )}
      </div>
      {showLabel && (
        <span className={`text-[10px] whitespace-nowrap shrink-0 tabular-nums ${labelClass}`}>
          {label}
        </span>
      )}
    </div>
  );
}
