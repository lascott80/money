import React, { useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowLeftRight,
  CalendarClock,
  Check,
  Pencil,
  Plus,
  Search,
  SkipForward,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import { api } from '../lib/api';
import { formatCurrency, formatDateShort } from '../lib/format';
import { formatFrequency, monthlyEquivalentCents } from '../lib/schedule';
import type { Account, ScheduledTransaction } from '../lib/types';
import { useUndo } from '../context/UndoContext';

interface ScheduledPageProps {
  scheduled: ScheduledTransaction[];
  accounts: Account[];
  onAddScheduled: (preset?: 'paycheck' | 'bill') => void;
  onEditScheduled: (item: ScheduledTransaction) => void;
  onDataChanged: () => void;
}

export function ScheduledPage({
  scheduled,
  accounts,
  onAddScheduled,
  onEditScheduled,
  onDataChanged,
}: ScheduledPageProps) {
  const { showToast } = useUndo();
  const [search, setSearch] = useState('');
  const [accountFilter, setAccountFilter] = useState('');
  const [filterTab, setFilterTab] = useState<'all' | 'due' | 'paychecks' | 'bills' | 'transfers'>('all');
  const [busyId, setBusyId] = useState<number | null>(null);
  const [approvingAll, setApprovingAll] = useState(false);

  const isPaycheck = (s: ScheduledTransaction) =>
    !s.transfer_account_id && (s.is_income === 1 || s.amount > 0);
  const isTransfer = (s: ScheduledTransaction) => Boolean(s.transfer_account_id);
  const isBill = (s: ScheduledTransaction) => !isTransfer(s) && !isPaycheck(s);

  const { counts, monthlyIncome, monthlyBills, monthlyNet } = useMemo(() => {
    let due = 0;
    let paychecks = 0;
    let bills = 0;
    let transfers = 0;
    let inc = 0;
    let exp = 0;

    for (const s of scheduled) {
      if (s.is_due) due++;
      if (isTransfer(s)) {
        transfers++;
      } else if (isPaycheck(s)) {
        paychecks++;
        inc += Math.abs(monthlyEquivalentCents(s.amount, s.frequency));
      } else {
        bills++;
        exp += Math.abs(monthlyEquivalentCents(s.amount, s.frequency));
      }
    }

    return {
      counts: { due, paychecks, bills, transfers },
      monthlyIncome: inc,
      monthlyBills: exp,
      monthlyNet: inc - exp,
    };
  }, [scheduled]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return scheduled
      .filter((s) => {
        if (filterTab === 'due' && !s.is_due) return false;
        if (filterTab === 'paychecks' && !isPaycheck(s)) return false;
        if (filterTab === 'bills' && !isBill(s)) return false;
        if (filterTab === 'transfers' && !isTransfer(s)) return false;
        if (accountFilter) {
          const accId = Number(accountFilter);
          if (s.account_id !== accId && s.transfer_account_id !== accId) return false;
        }
        if (q) {
          const hay = `${s.payee} ${s.account_name || ''} ${s.category_name || ''} ${s.memo} ${formatFrequency(s.frequency)}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (a.is_due !== b.is_due) return a.is_due ? -1 : 1;
        return a.next_date.localeCompare(b.next_date) || a.id - b.id;
      });
  }, [scheduled, filterTab, accountFilter, search]);

  const handleApprove = async (e: React.MouseEvent, item: ScheduledTransaction) => {
    e.stopPropagation();
    setBusyId(item.id);
    try {
      await api.post(`/api/scheduled/${item.id}/approve`);
      showToast(`Entered "${item.payee || 'Scheduled item'}"`);
      onDataChanged();
    } finally {
      setBusyId(null);
    }
  };

  const handleSkip = async (e: React.MouseEvent, item: ScheduledTransaction) => {
    e.stopPropagation();
    setBusyId(item.id);
    try {
      await api.post(`/api/scheduled/${item.id}/skip`);
      showToast(`Skipped "${item.payee || 'Scheduled item'}"`);
      onDataChanged();
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleAutoPost = async (e: React.MouseEvent, item: ScheduledTransaction) => {
    e.stopPropagation();
    const next = item.auto_post !== 1;
    await api.patch(`/api/scheduled/${item.id}`, { auto_post: next });
    showToast(
      next
        ? `Auto-enter enabled for "${item.payee || 'Scheduled item'}"`
        : `Auto-enter disabled for "${item.payee || 'Scheduled item'}"`
    );
    onDataChanged();
  };

  const handleDelete = async (e: React.MouseEvent, item: ScheduledTransaction) => {
    e.stopPropagation();
    if (!window.confirm(`Delete scheduled "${item.payee || 'transaction'}"?`)) return;
    setBusyId(item.id);
    try {
      await api.del(`/api/scheduled/${item.id}`);
      showToast(`Deleted scheduled "${item.payee || 'transaction'}"`);
      onDataChanged();
    } finally {
      setBusyId(null);
    }
  };

  const handleApproveAllDue = async () => {
    setApprovingAll(true);
    try {
      const res = await api.post<{ approved_count: number }>('/api/scheduled/approve-all-due');
      showToast(`Entered ${res.approved_count} due scheduled transaction(s)`);
      onDataChanged();
    } finally {
      setApprovingAll(false);
    }
  };

  return (
    <div className="flex flex-col h-full min-h-0 bg-[#F7F8FA] dark:bg-[#111520]">
      {/* Header */}
      <header className="shrink-0 bg-white dark:bg-[#0F1219] border-b border-slate-200 dark:border-slate-800 px-4 md:px-6 py-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-lg md:text-xl font-bold tracking-tight">Scheduled Transactions</h1>
              <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-500">
                {scheduled.length}
              </span>
              {counts.due > 0 && (
                <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-[#FEF0C7] text-[#9A5B04] dark:bg-amber-500/20 dark:text-amber-300">
                  {counts.due} due
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Manage recurring bills, paychecks, and upcoming transfers
            </p>
          </div>

          <div className="flex items-center gap-2">
            {counts.due > 0 && (
              <button
                type="button"
                disabled={approvingAll}
                onClick={handleApproveAllDue}
                className="px-3 py-2 rounded-lg bg-[#1EA85C] hover:bg-[#178F4D] text-white text-xs font-bold flex items-center gap-1.5 shadow-xs cursor-pointer disabled:opacity-60"
              >
                <Check className="w-3.5 h-3.5" />
                <span>{approvingAll ? 'Entering...' : `Approve Due (${counts.due})`}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => onAddScheduled()}
              className="px-3.5 py-2 rounded-lg bg-[#3B5EDA] hover:bg-[#2F4EC8] text-white text-xs font-bold flex items-center gap-1.5 shadow-xs cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              New Scheduled
            </button>
          </div>
        </div>

        {/* Monthly Recurring Cash Flow KPI Strip */}
        {scheduled.length > 0 && (
          <div className="grid grid-cols-3 gap-2.5 sm:gap-3 mt-3 pt-3 border-t border-slate-100 dark:border-slate-800/80">
            <div className="px-3 py-2 rounded-xl bg-[#F7F8FA] dark:bg-[#161B26] border border-slate-200/80 dark:border-slate-800">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Monthly Paychecks
              </div>
              <div
                className={`text-sm sm:text-base font-extrabold tabular-nums mt-0.5 ${
                  monthlyIncome > 0
                    ? 'text-[#116A36] dark:text-emerald-400'
                    : 'text-slate-400 dark:text-slate-500'
                }`}
              >
                {monthlyIncome > 0 ? `+${formatCurrency(monthlyIncome)}` : formatCurrency(0)}
              </div>
            </div>
            <div className="px-3 py-2 rounded-xl bg-[#F7F8FA] dark:bg-[#161B26] border border-slate-200/80 dark:border-slate-800">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Monthly Bills
              </div>
              <div
                className={`text-sm sm:text-base font-extrabold tabular-nums mt-0.5 ${
                  monthlyBills > 0
                    ? 'text-slate-900 dark:text-white'
                    : 'text-slate-400 dark:text-slate-500'
                }`}
              >
                {monthlyBills > 0 ? `−${formatCurrency(monthlyBills)}` : formatCurrency(0)}
              </div>
            </div>
            <div className="px-3 py-2 rounded-xl bg-[#F7F8FA] dark:bg-[#161B26] border border-slate-200/80 dark:border-slate-800">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Recurring Net / Mo
              </div>
              <div
                className={`text-sm sm:text-base font-extrabold tabular-nums mt-0.5 ${
                  monthlyNet > 0
                    ? 'text-[#116A36] dark:text-emerald-400'
                    : monthlyNet < 0
                      ? 'text-[#B91C1C] dark:text-red-400'
                      : 'text-slate-400 dark:text-slate-500'
                }`}
              >
                {monthlyNet > 0
                  ? `+${formatCurrency(monthlyNet)}`
                  : monthlyNet < 0
                    ? `−${formatCurrency(Math.abs(monthlyNet))}`
                    : formatCurrency(0)}
              </div>
            </div>
          </div>
        )}
      </header>

      {/* Filter Tabs & Search Toolbar */}
      <div className="shrink-0 px-4 md:px-6 pt-3 pb-1 flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-200/75 dark:bg-slate-800/80 border border-slate-200/80 dark:border-slate-700/70 overflow-x-auto max-w-full">
          {(
            [
              { id: 'all', label: 'All', count: scheduled.length },
              { id: 'due', label: 'Due', count: counts.due },
              { id: 'paychecks', label: 'Paychecks', count: counts.paychecks },
              { id: 'bills', label: 'Bills', count: counts.bills },
              { id: 'transfers', label: 'Transfers', count: counts.transfers },
            ] as const
          ).map((t) => {
            const active = filterTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setFilterTab(t.id)}
                className={`px-2.5 py-1 rounded-md text-[11px] font-semibold whitespace-nowrap transition flex items-center gap-1 cursor-pointer ${
                  active
                    ? t.id === 'due'
                      ? 'bg-amber-500 text-white shadow-2xs'
                      : 'bg-white dark:bg-[#0F1219] text-[#1E2952] dark:text-white shadow-2xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <span>{t.label}</span>
                {t.count > 0 && (
                  <span
                    className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold tabular-nums ${
                      active
                        ? t.id === 'due'
                          ? 'bg-white/25 text-white'
                          : 'bg-[#EEF2FF] text-[#3B5EDA] dark:bg-indigo-500/25 dark:text-[#8CA4FF]'
                        : t.id === 'due'
                          ? 'bg-[#FEF0C7] text-[#9A5B04] dark:bg-amber-500/20 dark:text-amber-300'
                          : 'bg-white/80 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {t.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2 flex-1 sm:flex-initial justify-end">
          {accounts.length > 1 && (
            <select
              value={accountFilter}
              onChange={(e) => setAccountFilter(e.target.value)}
              className="hidden sm:block px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#161B26] border border-slate-200 dark:border-slate-700 text-xs outline-none focus:border-[#3B5EDA]"
            >
              <option value="">All Accounts</option>
              {accounts
                .filter((a) => a.closed === 0)
                .map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
            </select>
          )}
          <div className="relative flex-1 sm:w-52">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Filter scheduled..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full pl-8 pr-7 py-1.5 rounded-lg bg-white dark:bg-[#161B26] border border-slate-200 dark:border-slate-700 text-xs outline-none focus:border-[#3B5EDA]"
            />
            {search && (
              <button
                onClick={() => setSearch('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Framed Scheduled List */}
      <div className="flex-1 overflow-y-auto sm:px-4 md:px-6 py-2 sm:py-3">
        <div className="bg-white dark:bg-[#0F1219] sm:rounded-xl border-y sm:border border-slate-200/90 dark:border-slate-800 sm:shadow-2xs overflow-hidden">
          {filtered.length === 0 ? (
            <div className="py-16 px-4 text-center space-y-3 text-slate-400">
              <CalendarClock className="w-9 h-9 mx-auto opacity-35" />
              <div className="text-sm font-medium text-slate-500 dark:text-slate-400">
                {search || filterTab !== 'all' || accountFilter
                  ? 'No scheduled transactions match your filters.'
                  : 'No scheduled bills or paychecks yet.'}
              </div>
              {scheduled.length === 0 && (
                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => onAddScheduled('paycheck')}
                    className="px-3.5 py-2 rounded-lg bg-[#D7F5E3] dark:bg-emerald-500/20 text-[#116A36] dark:text-emerald-300 text-xs font-bold inline-flex items-center gap-1.5 hover:brightness-95 transition cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" /> Add Paycheck
                  </button>
                  <button
                    type="button"
                    onClick={() => onAddScheduled('bill')}
                    className="px-3.5 py-2 rounded-lg bg-[#EEF2FF] dark:bg-indigo-500/20 text-[#3B5EDA] dark:text-[#8CA4FF] text-xs font-bold inline-flex items-center gap-1.5 hover:brightness-95 transition cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" /> Add Bill
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {/* Desktop Column Header (lg+) */}
              <div className="hidden lg:grid lg:grid-cols-[minmax(200px,1.4fr)_190px_170px_120px_156px] items-center px-4 py-2.5 bg-[#F7F8FA] dark:bg-[#141824] border-b border-slate-200 dark:border-slate-800 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 select-none">
                <span>Payee & Account</span>
                <span>Schedule</span>
                <span>Category</span>
                <span className="text-right pr-3">Amount</span>
                <span className="text-right">Actions</span>
              </div>

              {filtered.map((item) => {
                const paycheck = isPaycheck(item);
                const transfer = isTransfer(item);
                const title =
                  item.payee ||
                  (transfer
                    ? `Transfer: ${item.transfer_account_name}`
                    : paycheck
                      ? 'Paycheck'
                      : 'Scheduled Bill');

                const categoryChip = paycheck ? (
                  <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[#D7F5E3] text-[#116A36] dark:bg-emerald-500/20 dark:text-emerald-300 max-w-full">
                    <span className="h-1.5 w-1.5 rounded-full bg-[#1EA85C] shrink-0" />
                    <span className="truncate">Ready to Assign</span>
                  </span>
                ) : transfer ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                    <ArrowLeftRight className="w-3 h-3 text-[#3B5EDA]" />
                    Transfer
                  </span>
                ) : item.category_name ? (
                  <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200 max-w-full truncate">
                    {item.category_name}
                  </span>
                ) : (
                  <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[#FEF0C7] text-[#9A5B04] dark:bg-amber-500/20 dark:text-amber-300">
                    Uncategorized
                  </span>
                );

                const avatar = (
                  <div
                    className={`h-9 w-9 rounded-full flex items-center justify-center shrink-0 ${
                      transfer
                        ? 'bg-slate-100 dark:bg-slate-800 text-[#3B5EDA] dark:text-[#8CA4FF]'
                        : paycheck
                          ? 'bg-[#D7F5E3] dark:bg-emerald-500/20 text-[#116A36] dark:text-emerald-300'
                          : 'bg-[#EEF2FF] dark:bg-indigo-500/20 text-[#3B5EDA] dark:text-[#8CA4FF]'
                    }`}
                  >
                    {transfer ? (
                      <ArrowLeftRight className="w-4 h-4" />
                    ) : paycheck ? (
                      <ArrowDownLeft className="w-4 h-4" />
                    ) : (
                      <CalendarClock className="w-4 h-4" />
                    )}
                  </div>
                );

                const formattedAmt =
                  item.amount > 0
                    ? `+${formatCurrency(item.amount)}`
                    : `−${formatCurrency(Math.abs(item.amount))}`;

                return (
                  <div
                    key={item.id}
                    onClick={() => onEditScheduled(item)}
                    className={`px-4 py-3 transition cursor-pointer ${
                      item.is_due
                        ? 'bg-[#FEF3C7]/45 dark:bg-amber-500/10 hover:bg-[#FEF3C7]/75'
                        : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/35'
                    }`}
                  >
                    {/* Roomy iPad & Mobile 2-line Card Row (< lg) */}
                    <div className="lg:hidden flex items-center justify-between gap-3">
                      <div className="flex items-start gap-3 min-w-0 flex-1">
                        {avatar}
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-bold text-[14px] text-slate-900 dark:text-slate-100 truncate">
                              {title}
                            </span>
                            <span
                              className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase shrink-0 ${
                                item.is_due
                                  ? 'bg-[#FEF0C7] text-[#9A5B04] dark:bg-amber-500/25 dark:text-amber-300'
                                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                              }`}
                            >
                              {item.is_due ? 'Due Now' : formatDateShort(item.next_date)}
                            </span>
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-slate-100/90 dark:bg-slate-800 text-slate-500 dark:text-slate-400 shrink-0">
                              {formatFrequency(item.frequency, true)}
                            </span>
                            <button
                              type="button"
                              onClick={(e) => handleToggleAutoPost(e, item)}
                              className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-bold transition cursor-pointer shrink-0 ${
                                item.auto_post === 1
                                  ? 'bg-[#EEF2FF] dark:bg-indigo-500/25 text-[#3B5EDA] dark:text-[#8CA4FF]'
                                  : 'bg-slate-100/70 dark:bg-slate-800/70 text-slate-400 hover:text-slate-600'
                              }`}
                            >
                              <Zap className="w-2.5 h-2.5" />
                              {item.auto_post === 1 ? 'Auto' : 'Manual'}
                            </button>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                            <span className="font-medium text-slate-600 dark:text-slate-300 truncate">
                              {item.account_name}
                            </span>
                            {categoryChip}
                            {item.memo && (
                              <span className="text-slate-400 truncate max-w-[180px]">
                                · {item.memo}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-col sm:flex-row items-end sm:items-center gap-1.5 sm:gap-2.5 shrink-0">
                        <span
                          className={`text-[15px] font-extrabold tabular-nums ${
                            item.amount > 0
                              ? 'text-[#116A36] dark:text-emerald-400'
                              : 'text-slate-900 dark:text-slate-100'
                          }`}
                        >
                          {formattedAmt}
                        </span>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            disabled={busyId === item.id}
                            onClick={(e) => handleApprove(e, item)}
                            className={`px-2.5 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1 transition cursor-pointer disabled:opacity-50 ${
                              item.is_due
                                ? 'bg-[#1EA85C] hover:bg-[#178F4D] text-white'
                                : 'bg-[#EEF2FF] dark:bg-indigo-500/20 text-[#3B5EDA] dark:text-[#8CA4FF] hover:brightness-95'
                            }`}
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>{item.is_due ? 'Approve' : 'Enter'}</span>
                          </button>
                          <button
                            type="button"
                            disabled={busyId === item.id}
                            onClick={(e) => handleSkip(e, item)}
                            title="Skip this occurrence"
                            className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                          >
                            <SkipForward className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Wide Desktop 5-Column Grid (lg+) */}
                    <div className="hidden lg:grid lg:grid-cols-[minmax(200px,1.4fr)_190px_170px_120px_156px] items-center gap-2">
                      <div className="flex items-center gap-2.5 min-w-0 pr-2">
                        {avatar}
                        <div className="min-w-0">
                          <div className="font-semibold text-sm text-slate-900 dark:text-slate-100 truncate">
                            {title}
                          </div>
                          <div className="text-xs text-slate-500 truncate">
                            {item.account_name}
                            {item.memo ? ` · ${item.memo}` : ''}
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`px-2 py-0.5 rounded text-[11px] font-bold uppercase ${
                            item.is_due
                              ? 'bg-[#FEF0C7] text-[#9A5B04] dark:bg-amber-500/25 dark:text-amber-300'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {item.is_due ? 'Due Now' : formatDateShort(item.next_date)}
                        </span>
                        <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-slate-100/90 dark:bg-slate-800 text-slate-500 dark:text-slate-400">
                          {formatFrequency(item.frequency, true)}
                        </span>
                        <button
                          type="button"
                          onClick={(e) => handleToggleAutoPost(e, item)}
                          title={
                            item.auto_post === 1
                              ? 'Auto-enter ON — click to require approval'
                              : 'Auto-enter OFF — click to auto-enter on due date'
                          }
                          className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-bold transition cursor-pointer ${
                            item.auto_post === 1
                              ? 'bg-[#EEF2FF] dark:bg-indigo-500/25 text-[#3B5EDA] dark:text-[#8CA4FF]'
                              : 'bg-slate-100/70 dark:bg-slate-800/70 text-slate-400 hover:text-slate-600'
                          }`}
                        >
                          <Zap className="w-2.5 h-2.5" />
                          {item.auto_post === 1 ? 'Auto' : 'Manual'}
                        </button>
                      </div>

                      <div className="min-w-0">{categoryChip}</div>

                      <div
                        className={`text-right pr-3 text-sm font-bold tabular-nums ${
                          item.amount > 0
                            ? 'text-[#116A36] dark:text-emerald-400'
                            : 'text-slate-900 dark:text-slate-100'
                        }`}
                      >
                        {formattedAmt}
                      </div>

                      <div className="flex items-center justify-end gap-1">
                        <button
                          type="button"
                          disabled={busyId === item.id}
                          onClick={(e) => handleApprove(e, item)}
                          title={item.is_due ? 'Approve & Enter' : 'Enter Now Early'}
                          className={`px-2 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 transition cursor-pointer disabled:opacity-50 ${
                            item.is_due
                              ? 'bg-[#1EA85C] hover:bg-[#178F4D] text-white'
                              : 'bg-[#EEF2FF] dark:bg-indigo-500/20 text-[#3B5EDA] dark:text-[#8CA4FF] hover:brightness-95'
                          }`}
                        >
                          <Check className="w-3 h-3" />
                          <span>{item.is_due ? 'Approve' : 'Enter'}</span>
                        </button>
                        <button
                          type="button"
                          disabled={busyId === item.id}
                          onClick={(e) => handleSkip(e, item)}
                          title="Skip this occurrence"
                          className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          <SkipForward className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onEditScheduled(item);
                          }}
                          title="Edit"
                          className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={busyId === item.id}
                          onClick={(e) => handleDelete(e, item)}
                          title="Delete"
                          className="p-1.5 rounded-lg text-slate-400 hover:text-red-500 hover:bg-red-500/10 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
