import React, { useCallback, useEffect, useState } from 'react';
import {
  Search,
  CalendarClock,
  Check,
  SkipForward,
  Plus,
  X,
  ChevronDown,
  ChevronRight,
  Upload,
  SlidersHorizontal,
  EyeOff,
  MoreHorizontal,
  CheckSquare,
} from 'lucide-react';
import { api } from '../lib/api';
import { formatCurrency, formatDateShort } from '../lib/format';
import {
  FLAG_COLORS,
  type Account,
  type CategoryGroup,
  type PayeeInfo,
  type ScheduledTransaction,
  type Transaction,
} from '../lib/types';
import { TransactionTable } from '../components/TransactionTable';
import { ImportModal } from '../components/ImportModal';

interface TransactionsPageProps {
  accounts: Account[];
  categoryGroups: CategoryGroup[];
  payees: PayeeInfo[];
  scheduled: ScheduledTransaction[];
  refreshKey: number;
  initialCategoryFilter: number | null;
  onClearInitialCategory: () => void;
  initialSearch?: string | null;
  onClearInitialSearch?: () => void;
  onAddTransaction: () => void;
  onEditTransaction: (tx: Transaction) => void;
  onAddScheduled: () => void;
  onEditScheduled: (item: ScheduledTransaction) => void;
  onDataChanged: () => void;
}

export function TransactionsPage({
  accounts,
  categoryGroups,
  payees,
  scheduled,
  refreshKey,
  initialCategoryFilter,
  onClearInitialCategory,
  initialSearch,
  onClearInitialSearch,
  onAddTransaction,
  onEditTransaction,
  onAddScheduled,
  onEditScheduled,
  onDataChanged,
}: TransactionsPageProps) {
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [loading, setLoading] = useState(true);
  const [chipCounts, setChipCounts] = useState({ uncategorized: 0, uncleared: 0, flagged: 0 });
  const [search, setSearch] = useState('');
  const [quickFilter, setQuickFilter] = useState<'all' | 'uncategorized' | 'uncleared' | 'flagged'>('all');
  const [accountFilter, setAccountFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [flagFilter, setFlagFilter] = useState('');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [selectionMode, setSelectionMode] = useState(false);
  const [hideReconciled, setHideReconciled] = useState(() => localStorage.getItem('money_hide_reconciled') === '1');
  const [busyId, setBusyId] = useState<number | null>(null);
  const [inlineAddOpen, setInlineAddOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [scheduledOpen, setScheduledOpen] = useState(true);

  const toggleHideReconciled = () => {
    setHideReconciled((prev) => {
      const next = !prev;
      localStorage.setItem('money_hide_reconciled', next ? '1' : '0');
      return next;
    });
  };

  useEffect(() => {
    if (initialCategoryFilter) {
      setCategoryFilter(String(initialCategoryFilter));
      onClearInitialCategory();
    }
  }, [initialCategoryFilter, onClearInitialCategory]);

  useEffect(() => {
    if (initialSearch) {
      setSearch(initialSearch);
      onClearInitialSearch?.();
    }
  }, [initialSearch, onClearInitialSearch]);

  const loadTransactions = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      params.set('limit', '300');
      if (search.trim()) params.set('search', search.trim());
      if (accountFilter) params.set('account_id', accountFilter);
      if (categoryFilter) params.set('category_id', categoryFilter);
      if (hideReconciled && statusFilter !== 'reconciled') params.set('hide_reconciled', '1');
      if (quickFilter === 'uncategorized') params.set('uncategorized', '1');
      const effectiveStatus = quickFilter === 'uncleared' ? 'uncleared' : statusFilter;
      const effectiveFlag = quickFilter === 'flagged' ? flagFilter || 'any' : flagFilter;
      if (effectiveStatus) params.set('status', effectiveStatus);
      if (effectiveFlag) params.set('flag', effectiveFlag);

      const res = await api.get<{ transactions: Transaction[] }>(
        `/api/transactions?${params.toString()}`
      );
      setTransactions(res.transactions);
      if (quickFilter === 'all' && !search.trim() && !accountFilter && !categoryFilter && !statusFilter && !flagFilter) {
        let uncategorized = 0;
        let uncleared = 0;
        let flagged = 0;
        for (const t of res.transactions) {
          if (t.status === 'uncleared') uncleared++;
          if (t.flag) flagged++;
          if (
            t.account_on_budget === 1 &&
            !t.category_id &&
            !t.is_income &&
            !t.is_split &&
            !t.transfer_account_id &&
            t.payee !== 'Starting Balance' &&
            t.payee !== 'Reconciliation Balance Adjustment'
          ) {
            uncategorized++;
          }
        }
        setChipCounts({ uncategorized, uncleared, flagged });
      }
    } finally {
      setLoading(false);
    }
  }, [search, quickFilter, accountFilter, categoryFilter, statusFilter, flagFilter, hideReconciled]);

  useEffect(() => {
    const t = setTimeout(loadTransactions, 150);
    return () => clearTimeout(t);
  }, [loadTransactions, refreshKey]);

  const handleToggleCleared = async (e: React.MouseEvent, tx: Transaction) => {
    e.stopPropagation();
    if (tx.status === 'reconciled') return;
    await api.post(`/api/transactions/${tx.id}/toggle-cleared`);
    await loadTransactions();
    onDataChanged();
  };

  const handleApproveScheduled = async (item: ScheduledTransaction) => {
    setBusyId(item.id);
    try {
      await api.post(`/api/scheduled/${item.id}/approve`);
      await loadTransactions();
      onDataChanged();
    } finally {
      setBusyId(null);
    }
  };

  const handleSkipScheduled = async (item: ScheduledTransaction) => {
    setBusyId(item.id);
    try {
      await api.post(`/api/scheduled/${item.id}/skip`);
      onDataChanged();
    } finally {
      setBusyId(null);
    }
  };

  const dueScheduled = scheduled.filter((s) => s.is_due);
  const upcomingScheduled = scheduled.filter((s) => !s.is_due);

  const clearedSum = accounts.reduce((s, a) => s + a.cleared_balance, 0);
  const unclearedSum = accounts.reduce((s, a) => s + a.uncleared_balance, 0);
  const workingSum = accounts.reduce((s, a) => s + a.balance, 0);
  const advancedFilterCount = [
    accountFilter,
    categoryFilter,
    statusFilter,
    flagFilter,
    hideReconciled ? '1' : '',
  ].filter(Boolean).length;
  const hasFilters = Boolean(search.trim() || quickFilter !== 'all' || accountFilter || categoryFilter || statusFilter || flagFilter);
  const unclearedNeg = unclearedSum < 0;

  return (
    <div
      className="flex flex-col h-full min-h-0 bg-[#F7F8FA] dark:bg-[#111520]"
      onClick={() => {
        if (menuOpen) setMenuOpen(false);
        if (filtersOpen) setFiltersOpen(false);
      }}
    >
      {/* Header + Clean Balance Formula */}
      <header className="shrink-0 bg-white dark:bg-[#0F1219] border-b border-slate-200 dark:border-slate-800 px-4 md:px-6 py-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <h1 className="text-lg md:text-xl font-bold tracking-tight">All Accounts</h1>
            {dueScheduled.length > 0 && (
              <span className="px-2 py-0.5 text-[11px] font-bold rounded-full bg-rose-500 text-white">
                {dueScheduled.length} due
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={onAddScheduled}
              className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <CalendarClock className="w-3.5 h-3.5 text-[#3B5EDA]" />
              Recurring
            </button>

            <div className="relative" onClick={(e) => e.stopPropagation()}>
              <button
                onClick={() => setMenuOpen((v) => !v)}
                aria-label="Register options"
                className="h-8 w-8 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200/80 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center transition cursor-pointer"
              >
                <MoreHorizontal className="w-4 h-4" />
              </button>
              {menuOpen && (
                <div className="absolute right-0 mt-1.5 w-48 rounded-xl bg-white dark:bg-[#181D2B] border border-slate-200 dark:border-slate-700 shadow-xl py-1 z-30 text-xs">
                  <button
                    onClick={() => {
                      setMenuOpen(false);
                      setImportOpen(true);
                    }}
                    className="w-full px-3 py-2 text-left flex items-center gap-2 hover:bg-slate-50 dark:hover:bg-slate-800 font-medium cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5 text-[#3B5EDA]" />
                    Import CSV / OFX
                  </button>
                  <button
                    onClick={() => {
                      setMenuOpen(false);
                      setSelectionMode((v) => !v);
                    }}
                    className="w-full px-3 py-2 text-left flex items-center justify-between hover:bg-slate-50 dark:hover:bg-slate-800 font-medium cursor-pointer"
                  >
                    <span className="flex items-center gap-2">
                      <CheckSquare className="w-3.5 h-3.5 text-slate-500" />
                      Select Mode
                    </span>
                    {selectionMode && <span className="text-[10px] font-bold text-[#3B5EDA]">ON</span>}
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Balanced Summary Bar: Working Balance hero + Cleared/Uncleared breakdown */}
        <div className="flex flex-wrap items-center justify-between gap-3 mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800/80">
          <div>
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Working Balance
            </div>
            <div
              className={`font-extrabold tabular-nums text-xl leading-tight mt-0.5 ${
                workingSum < 0
                  ? 'text-[#B91C1C] dark:text-red-400'
                  : 'text-[#116A36] dark:text-emerald-400'
              }`}
            >
              {formatCurrency(workingSum)}
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 text-xs tabular-nums">
            <div className="px-2.5 py-1.5 rounded-lg bg-[#F7F8FA] dark:bg-[#161B26] border border-slate-200/80 dark:border-slate-800">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 leading-none">
                Cleared
              </div>
              <div className="font-bold text-slate-800 dark:text-slate-100 mt-0.5">
                {formatCurrency(clearedSum)}
              </div>
            </div>
            <span className="text-slate-300 dark:text-slate-600 font-bold text-sm">
              {unclearedNeg ? '−' : '+'}
            </span>
            <div className="px-2.5 py-1.5 rounded-lg bg-[#F7F8FA] dark:bg-[#161B26] border border-slate-200/80 dark:border-slate-800">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 leading-none">
                Uncleared
              </div>
              <div className="font-bold text-slate-600 dark:text-slate-300 mt-0.5">
                {formatCurrency(Math.abs(unclearedSum))}
              </div>
            </div>
          </div>
        </div>
      </header>

      {/* Streamlined Single Toolbar */}
      <div className="shrink-0 bg-[#F7F8FA] dark:bg-[#111520] px-4 md:px-6 pt-3 pb-1 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 overflow-x-auto">
          <button
            onClick={() => setInlineAddOpen((v) => !v)}
            className="hidden sm:inline-flex px-3.5 py-1.5 rounded-lg bg-[#3B5EDA] hover:bg-[#2F4EC8] text-white text-xs font-bold items-center gap-1.5 shadow-2xs transition shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Add
          </button>
          <button
            onClick={onAddTransaction}
            className="sm:hidden px-3 py-1.5 rounded-lg bg-[#3B5EDA] text-white text-xs font-bold flex items-center gap-1.5 shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Add
          </button>

          <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-200/75 dark:bg-slate-800/80 border border-slate-200/80 dark:border-slate-700/70">
            {(
              [
                { id: 'all', label: 'All', count: 0 },
                { id: 'uncategorized', label: 'Needs Category', count: chipCounts.uncategorized },
                { id: 'uncleared', label: 'Uncleared', count: chipCounts.uncleared },
                { id: 'flagged', label: 'Flagged', count: chipCounts.flagged },
              ] as const
            ).map((chip) => {
              const active = quickFilter === chip.id;
              return (
                <button
                  key={chip.id}
                  onClick={() => setQuickFilter(chip.id)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-semibold whitespace-nowrap transition flex items-center gap-1 cursor-pointer ${
                    active
                      ? chip.id === 'uncategorized'
                        ? 'bg-amber-500 text-white shadow-2xs'
                        : 'bg-white dark:bg-[#0F1219] text-[#1E2952] dark:text-white shadow-2xs'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <span>{chip.label}</span>
                  {chip.count > 0 && (
                    <span
                      className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold tabular-nums ${
                        active
                          ? chip.id === 'uncategorized'
                            ? 'bg-white/25 text-white'
                            : 'bg-[#EEF2FF] text-[#3B5EDA] dark:bg-indigo-500/25 dark:text-[#8CA4FF]'
                          : chip.id === 'uncategorized'
                            ? 'bg-[#FEF0C7] text-[#9A5B04] dark:bg-amber-500/20 dark:text-amber-300'
                            : 'bg-white/80 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {chip.count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex items-center gap-2 flex-1 sm:flex-initial justify-end">
          <div className="relative flex-1 sm:w-48 md:w-56">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full pl-8 pr-7 py-1.5 rounded-lg bg-white dark:bg-[#161B26] border border-slate-200 dark:border-slate-700 text-xs outline-none focus:border-[#3B5EDA]"
            />
            {search && (
              <button
                onClick={() => setSearch('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>

          <div className="relative" onClick={(e) => e.stopPropagation()}>
            <button
              onClick={() => setFiltersOpen((v) => !v)}
              className={`px-2.5 py-1.5 rounded-lg border text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer ${
                filtersOpen || advancedFilterCount > 0
                  ? 'bg-[#EEF2FF] border-[#3B5EDA]/40 text-[#3B5EDA] dark:bg-indigo-500/20 dark:text-[#8CA4FF]'
                  : 'bg-white dark:bg-[#161B26] border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Filters</span>
              {advancedFilterCount > 0 && (
                <span className="px-1.5 py-0.2 rounded-full bg-[#3B5EDA] text-white text-[10px] font-bold">
                  {advancedFilterCount}
                </span>
              )}
            </button>

            {filtersOpen && (
              <div className="absolute right-0 mt-1.5 w-64 rounded-xl bg-white dark:bg-[#181D2B] border border-slate-200 dark:border-slate-700 shadow-xl p-3.5 space-y-3 z-30 text-xs">
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                    Account
                  </label>
                  <select
                    value={accountFilter}
                    onChange={(e) => setAccountFilter(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs outline-none"
                  >
                    <option value="">All Accounts</option>
                    {accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                    Category
                  </label>
                  <select
                    value={categoryFilter}
                    onChange={(e) => setCategoryFilter(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs outline-none"
                  >
                    <option value="">All Categories</option>
                    {categoryGroups.map((g) => (
                      <optgroup key={g.id} label={g.name}>
                        {g.categories.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                    Flag Color
                  </label>
                  <select
                    value={flagFilter}
                    onChange={(e) => setFlagFilter(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs outline-none"
                  >
                    <option value="">All Flags</option>
                    <option value="any">Any Flag</option>
                    {FLAG_COLORS.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                    Cleared Status
                  </label>
                  <select
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs outline-none"
                  >
                    <option value="">All Status</option>
                    <option value="uncleared">Uncleared</option>
                    <option value="cleared">Cleared</option>
                    <option value="reconciled">Reconciled</option>
                  </select>
                </div>

                <div className="flex items-center justify-between pt-2.5 border-t border-slate-100 dark:border-slate-800">
                  <span className="flex items-center gap-1.5 font-medium text-slate-600 dark:text-slate-300">
                    <EyeOff className="w-3.5 h-3.5 text-slate-400" />
                    Hide Reconciled
                  </span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={hideReconciled}
                    onClick={toggleHideReconciled}
                    className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                      hideReconciled ? 'bg-[#3B5EDA]' : 'bg-slate-200 dark:bg-slate-700'
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform ${
                        hideReconciled ? 'translate-x-[18px]' : 'translate-x-0.5'
                      }`}
                    />
                  </button>
                </div>

                <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800">
                  <button
                    onClick={() => {
                      setAccountFilter('');
                      setCategoryFilter('');
                      setFlagFilter('');
                      setStatusFilter('');
                      setQuickFilter('all');
                      if (hideReconciled) toggleHideReconciled();
                    }}
                    className="text-[11px] font-semibold text-slate-500 hover:text-slate-800 cursor-pointer"
                  >
                    Reset
                  </button>
                  <button
                    onClick={() => setFiltersOpen(false)}
                    className="px-2.5 py-1 rounded-md bg-[#3B5EDA] text-white text-[11px] font-bold cursor-pointer"
                  >
                    Done
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Scrollable Body: Scheduled + Register */}
      <div className="flex-1 overflow-y-auto">
        {scheduled.length > 0 && (
          <div className="sm:mx-4 md:mx-6 sm:mt-4 sm:rounded-xl border-y sm:border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-[#0F1219] overflow-hidden sm:shadow-2xs">
            <div className="px-4 md:px-6 py-2 bg-[#F4F6FA] dark:bg-[#161B26] flex items-center justify-between">
              <button
                onClick={() => setScheduledOpen((v) => !v)}
                className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 cursor-pointer"
              >
                {scheduledOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                <CalendarClock className="w-3.5 h-3.5 text-[#3B5EDA]" />
                Scheduled ({scheduled.length})
              </button>
              <button
                onClick={onAddScheduled}
                className="text-xs font-semibold text-[#3B5EDA] dark:text-[#7A94FF] flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> Add
              </button>
            </div>

            {scheduledOpen && (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {[...dueScheduled, ...upcomingScheduled].map((item) => (
                  <div
                    key={item.id}
                    onClick={() => onEditScheduled(item)}
                    className={`px-4 md:px-6 py-2.5 flex items-center justify-between gap-3 transition cursor-pointer text-[13px] ${
                      item.is_due
                        ? 'bg-[#FEF3C7]/45 dark:bg-amber-500/10 hover:bg-[#FEF3C7]/75'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold truncate">
                          {item.payee ||
                            (item.transfer_account_name
                              ? `Transfer: ${item.transfer_account_name}`
                              : 'Scheduled')}
                        </span>
                        <span
                          className={`px-1.5 py-0.5 text-[10px] font-bold uppercase rounded ${
                            item.is_due
                              ? 'bg-[#FEF0C7] text-[#9A5B04] dark:bg-amber-500/25 dark:text-amber-300'
                              : 'bg-slate-200/70 dark:bg-slate-800 text-slate-500'
                          }`}
                        >
                          {item.is_due ? 'Due Now' : formatDateShort(item.next_date)}
                        </span>
                      </div>
                      <div className="text-xs text-slate-500 truncate mt-0.5">
                        {item.account_name} · {item.frequency}
                        {item.category_name ? ` · ${item.category_name}` : item.is_income ? ' · Income' : ''}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <span
                        className={`text-sm font-bold tabular-nums mr-1 ${
                          item.amount > 0 ? 'text-[#116A36] dark:text-emerald-400' : ''
                        }`}
                      >
                        {formatCurrency(item.amount, { showSign: item.amount > 0 })}
                      </span>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          handleApproveScheduled(item);
                        }}
                        disabled={busyId === item.id}
                        title="Approve & Enter into Register"
                        className="px-2.5 py-1 rounded-md bg-[#1EA85C] hover:bg-[#178F4D] text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" />
                        Approve
                      </button>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          handleSkipScheduled(item);
                        }}
                        disabled={busyId === item.id}
                        title="Skip this occurrence"
                        className="p-1.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                      >
                        <SkipForward className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        <TransactionTable
          transactions={transactions}
          loading={loading}
          emptyMessage="No transactions match your filters. Press N or click Add to record one."
          showAccountColumn
          showSummaryBar={hasFilters}
          selectionMode={selectionMode}
          onExitSelectionMode={() => setSelectionMode(false)}
          onOpenFullAdd={onAddTransaction}
          defaultAccountId={accountFilter ? Number(accountFilter) : null}
          accounts={accounts}
          categoryGroups={categoryGroups}
          payees={payees}
          inlineAddOpen={inlineAddOpen}
          onCloseInlineAdd={() => setInlineAddOpen(false)}
          onEditTransaction={onEditTransaction}
          onToggleCleared={handleToggleCleared}
          onMutated={async () => {
            await loadTransactions();
            onDataChanged();
          }}
        />
      </div>

      <ImportModal
        opened={importOpen}
        defaultAccountId={accountFilter ? Number(accountFilter) : null}
        accounts={accounts}
        categoryGroups={categoryGroups}
        onClose={() => setImportOpen(false)}
        onImported={async () => {
          await loadTransactions();
          onDataChanged();
        }}
      />
    </div>
  );
}
