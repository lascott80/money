import React, { useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowLeftRight,
  CalendarClock,
  Check,
  ChevronDown,
  ChevronRight,
  Plus,
  SkipForward,
  Zap,
} from 'lucide-react';
import { api } from '../lib/api';
import { formatCurrency, formatDateShort, getTodayISO } from '../lib/format';
import {
  addDaysISO,
  expandOccurrencesInRange,
  formatFrequency,
  monthlyEquivalentCents,
} from '../lib/schedule';
import type { ScheduledTransaction } from '../lib/types';
import { useUndo } from '../context/UndoContext';

interface ScheduledCardProps {
  items: ScheduledTransaction[];
  /** When set, shows account-specific projected balance and incoming transfer signs */
  accountId?: number | null;
  currentAccountBalance?: number;
  onAddScheduled: () => void;
  onEditScheduled: (item: ScheduledTransaction) => void;
  onMutated: () => Promise<void> | void;
}

export function ScheduledCard({
  items,
  accountId,
  currentAccountBalance,
  onAddScheduled,
  onEditScheduled,
  onMutated,
}: ScheduledCardProps) {
  const { showToast } = useUndo();
  const [open, setOpen] = useState(true);
  const [typeFilter, setTypeFilter] = useState<'all' | 'bills' | 'paychecks'>('all');
  const [busyId, setBusyId] = useState<number | null>(null);
  const [approvingAll, setApprovingAll] = useState(false);

  // Determine signed effect on the viewed account (incoming transfers are positive)
  const effectiveAmount = (item: ScheduledTransaction) => {
    if (accountId && item.transfer_account_id === accountId && item.account_id !== accountId) {
      return -item.amount;
    }
    return item.amount;
  };

  const isPaycheckItem = (item: ScheduledTransaction) =>
    item.is_income === 1 || (!item.transfer_account_id && effectiveAmount(item) > 0);

  const dueItems = useMemo(() => items.filter((i) => i.is_due), [items]);
  const billCount = useMemo(() => items.filter((i) => !isPaycheckItem(i)).length, [items, accountId]);
  const paycheckCount = useMemo(() => items.filter((i) => isPaycheckItem(i)).length, [items, accountId]);

  const visibleItems = useMemo(() => {
    const ordered = [...dueItems, ...items.filter((i) => !i.is_due)];
    if (typeFilter === 'bills') return ordered.filter((i) => !isPaycheckItem(i));
    if (typeFilter === 'paychecks') return ordered.filter((i) => isPaycheckItem(i));
    return ordered;
  }, [items, dueItems, typeFilter, accountId]);

  // 30-day projected balance for single account view
  const projected30d = useMemo(() => {
    if (currentAccountBalance === undefined) return null;
    const today = getTodayISO();
    const in30d = addDaysISO(30);
    // Include overdue items + occurrences up to 30 days ahead
    const occs = expandOccurrencesInRange(items, '1970-01-01', in30d);
    const delta = occs.reduce((sum, o) => sum + effectiveAmount(o.item), 0);
    return {
      balance: currentAccountBalance + delta,
      delta,
      count: occs.length,
      until: in30d,
      hasDue: occs.some((o) => o.date <= today),
    };
  }, [items, currentAccountBalance, accountId]);

  // Approximate monthly recurring inflow vs bills for All Accounts view
  const monthlySummary = useMemo(() => {
    if (accountId) return null;
    let inflow = 0;
    let outflow = 0;
    for (const item of items) {
      if (item.transfer_account_id) continue;
      const eq = monthlyEquivalentCents(item.amount, item.frequency);
      if (eq > 0) inflow += eq;
      else outflow += Math.abs(eq);
    }
    return { inflow, outflow };
  }, [items, accountId]);

  const handleApprove = async (e: React.MouseEvent, item: ScheduledTransaction) => {
    e.stopPropagation();
    setBusyId(item.id);
    try {
      await api.post(`/api/scheduled/${item.id}/approve`);
      showToast(`Entered "${item.payee || 'Scheduled transaction'}"`);
      await onMutated();
    } finally {
      setBusyId(null);
    }
  };

  const handleSkip = async (e: React.MouseEvent, item: ScheduledTransaction) => {
    e.stopPropagation();
    setBusyId(item.id);
    try {
      await api.post(`/api/scheduled/${item.id}/skip`);
      showToast(`Skipped "${item.payee || 'Scheduled transaction'}"`);
      await onMutated();
    } finally {
      setBusyId(null);
    }
  };

  const handleApproveAllDue = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (dueItems.length === 0) return;
    setApprovingAll(true);
    try {
      if (accountId) {
        for (const item of dueItems) {
          await api.post(`/api/scheduled/${item.id}/approve`);
        }
        showToast(`Entered ${dueItems.length} due scheduled transaction(s)`);
      } else {
        const res = await api.post<{ approved_count: number }>('/api/scheduled/approve-all-due');
        showToast(`Entered ${res.approved_count} due scheduled transaction(s)`);
      }
      await onMutated();
    } finally {
      setApprovingAll(false);
    }
  };

  if (items.length === 0) return null;

  return (
    <div className="sm:mx-4 md:mx-6 sm:mt-3 sm:rounded-xl border-y sm:border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-[#0F1219] overflow-hidden sm:shadow-2xs">
      {/* Header Bar */}
      <div className="px-4 py-2.5 bg-[#F4F6FA] dark:bg-[#161B26] border-b border-slate-200/70 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200 cursor-pointer"
          >
            {open ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
            <CalendarClock className="w-3.5 h-3.5 text-[#3B5EDA]" />
            <span>Scheduled ({items.length})</span>
          </button>

          {dueItems.length > 0 && (
            <span className="px-2 py-0.5 rounded-full bg-[#FEF0C7] dark:bg-amber-500/20 text-[#9A5B04] dark:text-amber-300 text-[10px] font-bold">
              {dueItems.length} due
            </span>
          )}

          {projected30d && projected30d.count > 0 && (
            <span
              title={`Projected balance after ${projected30d.count} scheduled item(s) through ${formatDateShort(projected30d.until)}`}
              className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white dark:bg-[#0F1219] border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-slate-600 dark:text-slate-300 tabular-nums"
            >
              30d Projected:{' '}
              <strong
                className={
                  projected30d.balance < 0
                    ? 'text-[#B91C1C] dark:text-red-400'
                    : 'text-[#116A36] dark:text-emerald-400'
                }
              >
                {formatCurrency(projected30d.balance)}
              </strong>
            </span>
          )}

          {monthlySummary && (monthlySummary.inflow > 0 || monthlySummary.outflow > 0) && (
            <span className="hidden md:inline-flex items-center gap-2 text-[11px] tabular-nums text-slate-500">
              {monthlySummary.inflow > 0 && (
                <span className="font-semibold text-[#116A36] dark:text-emerald-400">
                  +{formatCurrency(monthlySummary.inflow)}/mo
                </span>
              )}
              {monthlySummary.outflow > 0 && (
                <span className="font-semibold text-slate-600 dark:text-slate-300">
                  −{formatCurrency(monthlySummary.outflow)}/mo
                </span>
              )}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {dueItems.length >= 2 && (
            <button
              type="button"
              disabled={approvingAll}
              onClick={handleApproveAllDue}
              className="px-2.5 py-1 rounded-lg bg-[#1EA85C] hover:bg-[#178F4D] text-white text-[11px] font-bold flex items-center gap-1 shadow-2xs cursor-pointer disabled:opacity-60"
            >
              <Check className="w-3 h-3" />
              {approvingAll ? 'Entering...' : `Approve All (${dueItems.length})`}
            </button>
          )}

          {open && billCount > 0 && paycheckCount > 0 && (
            <div className="hidden sm:inline-flex items-center p-0.5 rounded-lg bg-slate-200/75 dark:bg-slate-800 text-[10px] font-bold">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'paychecks', label: `Paychecks (${paycheckCount})` },
                  { id: 'bills', label: `Bills (${billCount})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setTypeFilter(tab.id)}
                  className={`px-2 py-0.5 rounded-md transition cursor-pointer ${
                    typeFilter === tab.id
                      ? 'bg-white dark:bg-[#0F1219] text-[#1E2952] dark:text-white shadow-2xs'
                      : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          )}

          <button
            type="button"
            onClick={onAddScheduled}
            className="px-2 py-1 rounded-lg bg-white dark:bg-[#1B2132] border border-slate-200 dark:border-slate-700 hover:border-[#3B5EDA] text-xs font-semibold text-[#3B5EDA] dark:text-[#8CA4FF] flex items-center gap-1 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Schedule</span>
          </button>
        </div>
      </div>

      {/* Scheduled Rows */}
      {open && (
        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {visibleItems.map((item) => {
            const amt = effectiveAmount(item);
            const paycheck = isPaycheckItem(item);
            const isTransfer = Boolean(item.transfer_account_id);
            const title =
              item.payee ||
              (isTransfer
                ? `Transfer: ${
                    accountId && item.transfer_account_id === accountId
                      ? item.account_name
                      : item.transfer_account_name
                  }`
                : paycheck
                  ? 'Paycheck'
                  : 'Scheduled Bill');

            return (
              <div
                key={item.id}
                onClick={() => onEditScheduled(item)}
                className={`px-4 py-2.5 flex items-center justify-between gap-3 transition cursor-pointer text-[13px] ${
                  item.is_due
                    ? 'bg-[#FEF3C7]/45 dark:bg-amber-500/10 hover:bg-[#FEF3C7]/75'
                    : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  <div
                    className={`h-7 w-7 rounded-full flex items-center justify-center shrink-0 ${
                      isTransfer
                        ? 'bg-slate-100 dark:bg-slate-800 text-[#3B5EDA] dark:text-[#8CA4FF]'
                        : paycheck
                          ? 'bg-[#D7F5E3] dark:bg-emerald-500/20 text-[#116A36] dark:text-emerald-300'
                          : 'bg-[#EEF2FF] dark:bg-indigo-500/20 text-[#3B5EDA] dark:text-[#8CA4FF]'
                    }`}
                  >
                    {isTransfer ? (
                      <ArrowLeftRight className="w-3.5 h-3.5" />
                    ) : paycheck ? (
                      <ArrowDownLeft className="w-3.5 h-3.5" />
                    ) : (
                      <CalendarClock className="w-3.5 h-3.5" />
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {title}
                      </span>
                      <span
                        className={`px-1.5 py-0.5 text-[10px] font-bold uppercase rounded ${
                          item.is_due
                            ? 'bg-[#FEF0C7] text-[#9A5B04] dark:bg-amber-500/25 dark:text-amber-300'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {item.is_due ? 'Due Now' : formatDateShort(item.next_date)}
                      </span>
                      <span className="px-1.5 py-0.5 text-[10px] font-semibold rounded bg-slate-100/90 dark:bg-slate-800 text-slate-500 dark:text-slate-400">
                        {formatFrequency(item.frequency, true)}
                      </span>
                      {item.auto_post === 1 && (
                        <span
                          title="Auto-enters on due date"
                          className="inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[10px] font-bold rounded bg-[#EEF2FF] dark:bg-indigo-500/20 text-[#3B5EDA] dark:text-[#8CA4FF]"
                        >
                          <Zap className="w-2.5 h-2.5" /> Auto
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-slate-500 truncate mt-0.5">
                      {!accountId && item.account_name ? `${item.account_name} · ` : ''}
                      {item.category_name
                        ? item.category_name
                        : item.is_income
                          ? 'Inflow: Ready to Assign'
                          : isTransfer
                            ? 'Transfer'
                            : 'Uncategorized'}
                      {item.memo ? ` · ${item.memo}` : ''}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <span
                    className={`text-sm font-bold tabular-nums mr-1 ${
                      amt > 0
                        ? 'text-[#116A36] dark:text-emerald-400'
                        : 'text-slate-900 dark:text-slate-100'
                    }`}
                  >
                    {amt > 0
                      ? `+${formatCurrency(amt)}`
                      : amt < 0
                        ? `−${formatCurrency(Math.abs(amt))}`
                        : formatCurrency(0)}
                  </span>
                  <button
                    type="button"
                    onClick={(e) => handleApprove(e, item)}
                    disabled={busyId === item.id}
                    title={item.is_due ? 'Approve & Enter into Register' : 'Enter Now Early'}
                    className={`px-2.5 py-1 rounded-lg text-xs font-bold flex items-center gap-1 transition cursor-pointer disabled:opacity-50 ${
                      item.is_due
                        ? 'bg-[#1EA85C] hover:bg-[#178F4D] text-white'
                        : 'bg-[#EEF2FF] dark:bg-indigo-500/20 text-[#3B5EDA] dark:text-[#8CA4FF] hover:brightness-95'
                    }`}
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">{item.is_due ? 'Approve' : 'Enter'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={(e) => handleSkip(e, item)}
                    disabled={busyId === item.id}
                    title="Skip this occurrence"
                    className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer disabled:opacity-50"
                  >
                    <SkipForward className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
