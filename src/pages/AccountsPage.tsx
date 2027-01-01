import React, { useCallback, useEffect, useState } from 'react';
import {
  Plus,
  ChevronRight,
  ChevronLeft,
  Lock,
  Pencil,
  Scale,
  Landmark,
  CreditCard,
  TrendingUp,
  PiggyBank,
  Banknote,
  Home,
  Search,
  X,
  Upload,
  Columns3,
  GripVertical,
  SlidersHorizontal,
  EyeOff,
  MoreHorizontal,
  CheckSquare,
  ArrowUp,
  ArrowDown,
  Check,
  CalendarClock,
} from 'lucide-react';
import { api } from '../lib/api';
import { ACCOUNT_TYPE_GROUPS, ACCOUNT_TYPE_LABELS, formatCurrency } from '../lib/format';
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
import { ScheduledCard } from '../components/ScheduledCard';
import { AccountLogo } from '../components/BrandLogo';
import { EmptyState, HeroAmount } from '../components/VisualPrimitives';

interface AccountsPageProps {
  accounts: Account[];
  categoryGroups: CategoryGroup[];
  payees: PayeeInfo[];
  scheduled: ScheduledTransaction[];
  selectedAccountId: number | null;
  reconciling: boolean;
  compactRegister: boolean;
  selectedTransactionId?: number;
  onSelectAccount: (accountId: number | null) => void;
  onAccountFileDrop: (accountId: number, file: File) => void;
  refreshKey: number;
  onAddAccount: () => void;
  onEditAccount: (account: Account) => void;
  onReconcileAccount: (account: Account) => void;
  onAddTransaction: (accountId: number) => void;
  onEditTransaction: (tx: Transaction) => void;
  onAddScheduled: (accountId: number) => void;
  onEditScheduled: (item: ScheduledTransaction) => void;
  onDataChanged: () => void;
}

export function AccountsPage({
  accounts,
  categoryGroups,
  payees,
  scheduled,
  selectedAccountId,
  reconciling,
  compactRegister,
  selectedTransactionId,
  onSelectAccount,
  onAccountFileDrop,
  refreshKey,
  onAddAccount,
  onEditAccount,
  onReconcileAccount,
  onAddTransaction,
  onEditTransaction,
  onAddScheduled,
  onEditScheduled,
  onDataChanged,
}: AccountsPageProps) {
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [loadingTx, setLoadingTx] = useState(false);
  const [chipCounts, setChipCounts] = useState({ uncategorized: 0, uncleared: 0, flagged: 0 });
  const [search, setSearch] = useState('');
  const [quickFilter, setQuickFilter] = useState<'all' | 'uncategorized' | 'uncleared' | 'flagged'>('all');
  const [statusFilter, setStatusFilter] = useState('');
  const [flagFilter, setFlagFilter] = useState('');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [selectionMode, setSelectionMode] = useState(false);
  const [organizeAccounts, setOrganizeAccounts] = useState(false);
  const [hideReconciled, setHideReconciled] = useState(() => localStorage.getItem('money_hide_reconciled') === '1');
  const [inlineAddOpen, setInlineAddOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [showRunningBalance, setShowRunningBalance] = useState(() => {
    return localStorage.getItem('money_running_balance') === '1';
  });

  // Drag-and-drop account reordering
  const [dragAccId, setDragAccId] = useState<number | null>(null);
  const [dragOverAccId, setDragOverAccId] = useState<number | null>(null);

  const selectedAccount = accounts.find((a) => a.id === selectedAccountId) || null;

  useEffect(() => {
    setInlineAddOpen(false);
    setSearch('');
    setQuickFilter('all');
    setStatusFilter('');
    setFlagFilter('');
    setFiltersOpen(false);
    setAccountMenuOpen(false);
    setSelectionMode(false);
  }, [selectedAccountId]);

  useEffect(() => {
    if (reconciling) {
      setQuickFilter('all');
      setStatusFilter('');
      setFlagFilter('');
      setSearch('');
      setSelectionMode(false);
      setInlineAddOpen(false);
    }
  }, [reconciling]);

  const toggleHideReconciled = () => {
    setHideReconciled((prev) => {
      const next = !prev;
      localStorage.setItem('money_hide_reconciled', next ? '1' : '0');
      return next;
    });
  };

  const toggleRunningBalance = () => {
    setShowRunningBalance((prev) => {
      const next = !prev;
      localStorage.setItem('money_running_balance', next ? '1' : '0');
      return next;
    });
  };

  const loadAccountTx = useCallback(async () => {
    if (!selectedAccountId) return;
    setLoadingTx(true);
    try {
      const params = new URLSearchParams();
      params.set('account_id', String(selectedAccountId));
      params.set('limit', reconciling ? '1000' : '300');
      if (showRunningBalance) params.set('include_running_balance', '1');
      if (search.trim()) params.set('search', search.trim());
      if (reconciling || (hideReconciled && statusFilter !== 'reconciled')) params.set('hide_reconciled', '1');
      if (quickFilter === 'uncategorized') params.set('uncategorized', '1');
      const effectiveStatus = quickFilter === 'uncleared' ? 'uncleared' : statusFilter;
      const effectiveFlag = quickFilter === 'flagged' ? flagFilter || 'any' : flagFilter;
      if (effectiveStatus && !(reconciling && effectiveStatus === 'reconciled')) params.set('status', effectiveStatus);
      if (effectiveFlag) params.set('flag', effectiveFlag);

      const res = await api.get<{ transactions: Transaction[] }>(
        `/api/transactions?${params.toString()}`
      );
      setTransactions(res.transactions);
      if (quickFilter === 'all' && !search.trim() && !statusFilter && !flagFilter) {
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
      setLoadingTx(false);
    }
  }, [selectedAccountId, search, quickFilter, statusFilter, flagFilter, hideReconciled, showRunningBalance, reconciling]);

  useEffect(() => {
    const t = setTimeout(loadAccountTx, 120);
    return () => clearTimeout(t);
  }, [loadAccountTx, refreshKey]);

  const handleToggleCleared = async (e: React.MouseEvent, tx: Transaction) => {
    e.stopPropagation();
    if (tx.status === 'reconciled') return;
    await api.post(`/api/transactions/${tx.id}/toggle-cleared`);
    await loadAccountTx();
    onDataChanged();
  };

  const handleDropAccount = async (sectionItems: Account[], targetId: number) => {
    setDragOverAccId(null);
    if (!dragAccId || dragAccId === targetId) return;
    const ids = sectionItems.map((a) => a.id);
    const fromIdx = ids.indexOf(dragAccId);
    const toIdx = ids.indexOf(targetId);
    if (fromIdx === -1 || toIdx === -1) return;
    ids.splice(fromIdx, 1);
    ids.splice(toIdx, 0, dragAccId);
    setDragAccId(null);
    await api.post('/api/accounts/reorder', { ordered_ids: ids });
    onDataChanged();
  };

  const handleMoveAccountOrder = async (sectionItems: Account[], accId: number, delta: -1 | 1) => {
    const ids = sectionItems.map((a) => a.id);
    const idx = ids.indexOf(accId);
    const targetIdx = idx + delta;
    if (idx === -1 || targetIdx < 0 || targetIdx >= ids.length) return;
    [ids[idx], ids[targetIdx]] = [ids[targetIdx], ids[idx]];
    await api.post('/api/accounts/reorder', { ordered_ids: ids });
    onDataChanged();
  };

  // Single Account YNAB Register View
  if (selectedAccount) {
    const unclearedNeg = selectedAccount.uncleared_balance < 0;
    const activeFilterCount = [statusFilter, flagFilter, hideReconciled ? '1' : ''].filter(Boolean).length;
    const switcherAccounts = accounts.filter((a) => a.closed === 0 || a.id === selectedAccount.id);

    return (
      <div
        className="money-page-surface flex flex-col h-full min-h-0 bg-money-canvas"
        onClick={() => {
          if (accountMenuOpen) setAccountMenuOpen(false);
          if (filtersOpen) setFiltersOpen(false);
        }}
      >
        {/* Polished Account Header & Clean Balance Formula */}
        <header className="money-page-header shrink-0 bg-money-paper border-b border-money-line px-4 sm:px-5 md:px-6 py-3">
          {/* 1-Tap Horizontal Account Switcher on iPad & Mobile (hidden when permanent desktop sidebar is open) */}
          {switcherAccounts.length > 1 && (
            <div
              role="navigation"
              aria-label="Quick account switcher"
              className="money-desktop-hide no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-2.5 mb-2.5 border-b border-money-divider"
            >
              <button
                type="button"
                onClick={() => onSelectAccount(null)}
                className="inline-flex h-8 items-center gap-1 rounded-lg px-2.5 text-xs font-semibold text-money-muted hover:bg-money-inset hover:text-money-ink shrink-0 transition cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5 -ml-0.5" />
                <span>All</span>
              </button>
              {switcherAccounts.map((acc) => {
                const active = acc.id === selectedAccount.id;
                return (
                  <button
                    key={acc.id}
                    type="button"
                    onClick={() => onSelectAccount(acc.id)}
                    aria-current={active ? 'page' : undefined}
                    className={`inline-flex h-8 items-center gap-1.5 rounded-xl px-2.5 text-xs whitespace-nowrap shrink-0 transition cursor-pointer ${
                      active
                        ? 'bg-money-navy text-white font-bold shadow-2xs dark:bg-money-primary'
                        : 'bg-money-field text-money-ink-secondary border border-money-line hover:border-money-focus/50 hover:bg-money-inset font-semibold'
                    }`}
                  >
                    <AccountLogo
                      name={acc.name}
                      type={acc.type}
                      logoDomain={acc.logo_domain}
                      size="xs"
                      onDark={active}
                    />
                    <span>{acc.name}</span>
                    <span
                      className={`tabular-nums text-[11px] ${
                        active
                          ? acc.balance < 0
                            ? 'text-rose-200'
                            : 'text-indigo-100'
                          : acc.balance < 0
                            ? 'text-money-danger-ink dark:text-rose-300'
                            : 'text-money-muted dark:text-slate-400'
                      }`}
                    >
                      {formatCurrency(acc.balance)}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              {switcherAccounts.length <= 1 && (
                <button
                  onClick={() => onSelectAccount(null)}
                  className="lg:hidden text-xs font-semibold text-money-accent hover:underline flex items-center gap-0.5 shrink-0 cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4 -ml-1" />
                  Accounts
                </button>
              )}
              <AccountLogo
                name={selectedAccount.name}
                type={selectedAccount.type}
                logoDomain={selectedAccount.logo_domain}
                size="md"
              />
              <div className="min-w-0">
                <h1 className="money-page-title text-lg md:text-xl font-bold tracking-tight leading-tight truncate">
                  {selectedAccount.name}
                </h1>
                <div className="text-[11px] font-medium text-money-muted">
                  {ACCOUNT_TYPE_LABELS[selectedAccount.type]} ·{' '}
                  {selectedAccount.on_budget ? 'On-Budget' : 'Tracking'}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={() => onReconcileAccount(selectedAccount)}
                className="px-3 py-1.5 rounded-lg bg-money-positive-soft dark:bg-money-positive/20 text-money-positive-ink border border-money-positive/30 dark:border-money-positive/35 hover:brightness-95 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Scale className="w-3.5 h-3.5" />
                Reconcile
              </button>

              <div className="relative" onClick={(e) => e.stopPropagation()}>
                <button
                  onClick={() => setAccountMenuOpen((v) => !v)}
                  aria-label="Account options"
                  className="h-9 w-9 rounded-lg bg-money-inset border border-money-line hover:border-money-focus/50 text-money-ink-secondary flex items-center justify-center transition cursor-pointer"
                >
                  <MoreHorizontal className="w-4 h-4" />
                </button>

                {accountMenuOpen && (
                  <div className="money-popover money-popover-in absolute right-0 mt-1.5 w-48 rounded-xl border border-money-line py-1 z-30 text-xs">
                    <button
                      onClick={() => {
                        setAccountMenuOpen(false);
                        setImportOpen(true);
                      }}
                      className="w-full px-3 py-2 text-left flex items-center gap-2 hover:bg-money-field dark:hover:bg-slate-800 font-medium cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5 text-money-accent" />
                      Import CSV / OFX
                    </button>
                    <button
                      onClick={() => {
                        setAccountMenuOpen(false);
                        onEditAccount(selectedAccount);
                      }}
                      className="w-full px-3 py-2 text-left flex items-center gap-2 hover:bg-money-field dark:hover:bg-slate-800 font-medium cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5 text-money-muted" />
                      Edit Account
                    </button>
                    <div className="my-1 border-t border-slate-100 dark:border-slate-800" />
                    <button
                      onClick={() => {
                        setAccountMenuOpen(false);
                        setSelectionMode((v) => !v);
                      }}
                      className="w-full px-3 py-2 text-left flex items-center justify-between hover:bg-money-field dark:hover:bg-slate-800 font-medium cursor-pointer"
                    >
                      <span className="flex items-center gap-2">
                        <CheckSquare className="w-3.5 h-3.5 text-money-muted" />
                        Select Mode
                      </span>
                      {selectionMode && <span className="text-[10px] font-bold text-money-accent">ON</span>}
                    </button>
                    <button
                      onClick={() => {
                        setAccountMenuOpen(false);
                        onAddScheduled(selectedAccount.id);
                      }}
                      className="w-full px-3 py-2 text-left flex items-center gap-2 hover:bg-money-field dark:hover:bg-slate-800 font-medium cursor-pointer"
                    >
                      <CalendarClock className="w-3.5 h-3.5 text-money-accent" />
                      Schedule Bill / Paycheck
                    </button>
                    <button
                      onClick={() => {
                        setAccountMenuOpen(false);
                        toggleRunningBalance();
                      }}
                      className="w-full px-3 py-2 text-left flex items-center justify-between hover:bg-money-field dark:hover:bg-slate-800 font-medium cursor-pointer"
                    >
                      <span className="flex items-center gap-2">
                        <Columns3 className="w-3.5 h-3.5 text-money-muted" />
                        Running Balance
                      </span>
                      {showRunningBalance && <span className="text-[10px] font-bold text-money-accent">ON</span>}
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Balanced Account Summary Bar: Single-line compact on iPhone (< sm), dual pill cards on sm+ */}
          <div className="flex flex-wrap items-end sm:items-center justify-between gap-2.5 mt-2.5 pt-2.5 border-t border-money-divider">
            <div className="flex items-baseline gap-2.5">
              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-money-muted">
                  Working Balance
                </div>
                <div
                  className={`font-extrabold tabular-nums text-xl leading-tight mt-0.5 ${
                    selectedAccount.balance < 0
                      ? 'text-money-danger-ink'
                      : 'text-money-positive-ink'
                  }`}
                >
                  <HeroAmount cents={selectedAccount.balance} />
                </div>
              </div>
            </div>

            {/* Compact single-line inline formula on iPhone (< 640px) */}
            <div className="sm:hidden text-[11px] tabular-nums text-money-muted text-right leading-snug">
              <div>
                Cleared <strong className="text-money-ink">{formatCurrency(selectedAccount.cleared_balance)}</strong>
              </div>
              {selectedAccount.uncleared_balance !== 0 && (
                <div>
                  {unclearedNeg ? '− ' : '+ '}Uncleared{' '}
                  <strong className="text-money-ink-secondary">
                    {formatCurrency(Math.abs(selectedAccount.uncleared_balance))}
                  </strong>
                </div>
              )}
            </div>

            <div className="hidden sm:flex items-center gap-2 sm:gap-3 text-xs tabular-nums">
              <div className="px-2.5 py-1.5 rounded-lg bg-money-inset border border-money-line">
                <div className="text-[10px] font-bold uppercase tracking-wider text-money-muted leading-none">
                  Cleared
                </div>
                <div className="font-bold text-money-ink mt-0.5">
                  {formatCurrency(selectedAccount.cleared_balance)}
                </div>
              </div>
              <span className="text-money-muted font-bold text-sm">
                {unclearedNeg ? '−' : '+'}
              </span>
              <div className="px-2.5 py-1.5 rounded-lg bg-money-inset border border-money-line">
                <div className="text-[10px] font-bold uppercase tracking-wider text-money-muted leading-none">
                  Uncleared
                </div>
                <div className="font-bold text-money-ink-secondary mt-0.5">
                  {formatCurrency(Math.abs(selectedAccount.uncleared_balance))}
                </div>
              </div>
            </div>
          </div>
        </header>

        {/* Streamlined Single Toolbar: Add + Segmented Quick Filters + Search + Filters */}
        <div className="shrink-0 bg-money-canvas px-3 sm:px-5 md:px-6 pt-2.5 pb-1 flex flex-wrap items-center justify-between gap-2">
          <div className="no-scrollbar flex items-center gap-2 overflow-x-auto max-w-full">
            <button
              onClick={() => setInlineAddOpen((v) => !v)}
              className="hidden sm:inline-flex px-3.5 py-1.5 rounded-lg bg-money-primary hover:bg-money-primary-hover text-white text-xs font-bold items-center gap-1.5 shadow-2xs transition shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Add
            </button>
            <button
              onClick={() => onAddTransaction(selectedAccount.id)}
              className="sm:hidden px-3 py-1.5 rounded-lg bg-money-primary text-white text-xs font-bold flex items-center gap-1.5 shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Add
            </button>

            <div className="inline-flex items-center p-0.5 rounded-xl bg-money-inset border border-money-line">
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
                    className={`px-2.5 py-1 rounded-[9px] text-[11px] font-semibold whitespace-nowrap transition flex items-center gap-1 cursor-pointer ${
                      active
                        ? chip.id === 'uncategorized'
                          ? 'bg-money-caution text-white shadow-2xs'
                          : 'bg-money-elevated text-money-ink shadow-2xs'
                        : 'text-money-muted hover:text-money-ink'
                    }`}
                  >
                    <span>{chip.label}</span>
                    {chip.count > 0 && (
                      <span
                        className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold tabular-nums ${
                          active
                            ? chip.id === 'uncategorized'
                              ? 'bg-white/25 text-white'
                              : 'bg-money-accent-soft text-money-accent dark:bg-money-primary/25'
                            : chip.id === 'uncategorized'
                              ? 'bg-money-caution-soft text-money-caution-ink dark:bg-money-caution/20'
                              : 'bg-money-paper/80 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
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
              <Search className="w-3.5 h-3.5 text-money-muted absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                data-workspace-search
                placeholder="Search..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full pl-8 pr-7 py-1.5 rounded-lg bg-money-paper border border-money-line text-xs outline-none focus:border-money-focus"
              />
              {search && (
                <button
                  onClick={() => setSearch('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-money-muted hover:text-slate-600 cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>

            <div className="relative" onClick={(e) => e.stopPropagation()}>
              <button
                onClick={() => setFiltersOpen((v) => !v)}
                className={`px-2.5 py-1.5 rounded-lg border text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer ${
                  filtersOpen || activeFilterCount > 0
                    ? 'bg-money-accent-soft border-money-focus/40 text-money-accent'
                    : 'bg-money-paper border-money-line text-money-ink-secondary'
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Filters</span>
                {activeFilterCount > 0 && (
                  <span className="px-1.5 py-0.2 rounded-full bg-money-primary text-white text-[10px] font-bold">
                    {activeFilterCount}
                  </span>
                )}
              </button>

              {filtersOpen && (
                <div className="money-popover money-popover-in absolute right-0 mt-1.5 w-64 rounded-xl border border-money-line p-3.5 space-y-3 z-30 text-xs">
                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-money-muted mb-1">
                      Flag Color
                    </label>
                    <select
                      value={flagFilter}
                      onChange={(e) => setFlagFilter(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-lg bg-money-field dark:bg-slate-900 border border-money-line dark:border-slate-700 text-xs outline-none"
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
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-money-muted mb-1">
                      Cleared Status
                    </label>
                    <select
                      value={statusFilter}
                      onChange={(e) => setStatusFilter(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-lg bg-money-field dark:bg-slate-900 border border-money-line dark:border-slate-700 text-xs outline-none"
                    >
                      <option value="">All Status</option>
                      <option value="uncleared">Uncleared</option>
                      <option value="cleared">Cleared</option>
                      <option value="reconciled">Reconciled</option>
                    </select>
                  </div>

                  <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5 font-medium text-slate-600 dark:text-slate-300">
                        <EyeOff className="w-3.5 h-3.5 text-money-muted" />
                        Hide Reconciled
                      </span>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={hideReconciled}
                        onClick={toggleHideReconciled}
                        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                          hideReconciled ? 'bg-money-primary' : 'bg-slate-200 dark:bg-slate-700'
                        }`}
                      >
                        <span
                          className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform ${
                            hideReconciled ? 'translate-x-[18px]' : 'translate-x-0.5'
                          }`}
                        />
                      </button>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5 font-medium text-slate-600 dark:text-slate-300">
                        <Columns3 className="w-3.5 h-3.5 text-money-muted" />
                        Running Balance
                      </span>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={showRunningBalance}
                        onClick={toggleRunningBalance}
                        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                          showRunningBalance ? 'bg-money-primary' : 'bg-slate-200 dark:bg-slate-700'
                        }`}
                      >
                        <span
                          className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform ${
                            showRunningBalance ? 'translate-x-[18px]' : 'translate-x-0.5'
                          }`}
                        />
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800">
                    <button
                      onClick={() => {
                        setFlagFilter('');
                        setStatusFilter('');
                        setQuickFilter('all');
                        if (hideReconciled) toggleHideReconciled();
                      }}
                      className="text-[11px] font-semibold text-money-muted hover:text-slate-800 cursor-pointer"
                    >
                      Reset
                    </button>
                    <button
                      onClick={() => setFiltersOpen(false)}
                      className="px-2.5 py-1 rounded-md bg-money-primary text-white text-[11px] font-bold cursor-pointer"
                    >
                      Done
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        <div onDragOver={(event) => {
            if (event.dataTransfer.types.includes('Files')) event.preventDefault();
          }}
          onDrop={(event) => {
            const file = event.dataTransfer.files[0];
            if (!file) return;
            event.preventDefault();
            if (!selectedAccount.closed) onAccountFileDrop(selectedAccount.id, file);
          }}
          className="flex-1 overflow-y-auto">
          {reconciling && (
            <p className="border-b border-indigo-100 bg-money-accent-soft px-4 py-2 text-xs font-semibold text-money-accent dark:border-money-focus/20 dark:bg-money-primary/10 dark:text-indigo-200">
              Mark transactions as cleared as you match them to your statement.
            </p>
          )}
          {!reconciling && <ScheduledCard
            items={scheduled.filter(
              (s) =>
                s.account_id === selectedAccount.id ||
                s.transfer_account_id === selectedAccount.id
            )}
            accountId={selectedAccount.id}
            currentAccountBalance={selectedAccount.balance}
            onAddScheduled={() => onAddScheduled(selectedAccount.id)}
            onEditScheduled={onEditScheduled}
            onMutated={async () => {
              await loadAccountTx();
              onDataChanged();
            }}
          />}

          <TransactionTable
            transactions={transactions}
            loading={loadingTx}
            compact={compactRegister}
            selectedTransactionId={selectedTransactionId}
            emptyMessage={`No transactions match your filters in ${selectedAccount.name}.`}
            showRunningBalance={showRunningBalance}
            showSummaryBar={Boolean(search.trim() || quickFilter !== 'all' || statusFilter || flagFilter)}
            selectionMode={selectionMode}
            onExitSelectionMode={() => setSelectionMode(false)}
            onOpenFullAdd={() => onAddTransaction(selectedAccount.id)}
            defaultAccountId={selectedAccount.id}
            accounts={accounts}
            categoryGroups={categoryGroups}
            payees={payees}
            inlineAddOpen={inlineAddOpen}
            onCloseInlineAdd={() => setInlineAddOpen(false)}
            onEditTransaction={onEditTransaction}
            onToggleCleared={handleToggleCleared}
            onMutated={async () => {
              await loadAccountTx();
              onDataChanged();
            }}
          />
        </div>

        <ImportModal
          opened={importOpen}
          defaultAccountId={selectedAccount.id}
          accounts={accounts}
          categoryGroups={categoryGroups}
          onClose={() => setImportOpen(false)}
          onImported={async () => {
            await loadAccountTx();
            onDataChanged();
          }}
        />
      </div>
    );
  }

  // Accounts Overview grouped by type
  const openAccounts = accounts.filter((a) => a.closed === 0);
  const closedAccounts = accounts.filter((a) => a.closed === 1);

  const groupedByType = ACCOUNT_TYPE_GROUPS.map((g) => ({
    ...g,
    items: openAccounts.filter((a) => a.type === g.type),
  })).filter((g) => g.items.length > 0);

  const totalAssets = accounts.reduce((s, a) => (a.balance > 0 ? s + a.balance : s), 0);
  const totalDebts = accounts.reduce((s, a) => (a.balance < 0 ? s + Math.abs(a.balance) : s), 0);
  const netWorth = totalAssets - totalDebts;

  const getTypeIcon = (type: Account['type']) => {
    switch (type) {
      case 'checking':
        return <Landmark className="w-4 h-4 text-money-accent" />;
      case 'savings':
        return <PiggyBank className="w-4 h-4 text-emerald-500" />;
      case 'credit':
        return <CreditCard className="w-4 h-4 text-violet-500" />;
      case 'cash':
        return <Banknote className="w-4 h-4 text-teal-500" />;
      case 'investment':
        return <TrendingUp className="w-4 h-4 text-sky-500" />;
      case 'loan':
        return <Home className="w-4 h-4 text-money-danger-ink" />;
      default:
        return <TrendingUp className="w-4 h-4 text-amber-500" />;
    }
  };

  const renderSection = (title: string, items: Account[], icon: React.ReactNode) => {
    const sectionTotal = items.reduce((s, a) => s + a.balance, 0);
    return (
      <div className="money-card rounded-2xl bg-money-paper border border-money-line overflow-hidden">
        <div className="px-4 py-2.5 bg-money-inset border-b border-money-line flex items-center justify-between">
          <div className="flex items-center gap-2 font-bold text-xs uppercase tracking-wider text-money-ink-secondary">
            {icon}
            {title}
          </div>
          <span
            className={`text-sm font-bold tabular-nums ${
              sectionTotal < 0 ? 'text-money-danger-ink' : ''
            }`}
          >
            {formatCurrency(sectionTotal)}
          </span>
        </div>

        {items.length === 0 ? (
          <div className="px-4 py-5 text-sm text-money-muted text-center">No accounts in this section yet.</div>
        ) : (
          <div className="divide-y divide-money-divider dark:divide-slate-800">
            {items.map((acc, accIdx) => (
              <div
                key={acc.id}
                draggable={!organizeAccounts}
                onDragStart={() => setDragAccId(acc.id)}
                onDragOver={(e) => {
                  e.preventDefault();
                  if (e.dataTransfer.types.includes('Files')) {
                    e.dataTransfer.dropEffect = acc.closed ? 'none' : 'copy';
                    if (acc.closed) return;
                  }
                  setDragOverAccId(acc.id);
                }}
                onDragLeave={() => setDragOverAccId((id) => (id === acc.id ? null : id))}
                onDrop={(e) => {
                  e.preventDefault();
                  const file = e.dataTransfer.files[0];
                  if (file) {
                    setDragOverAccId(null);
                    if (!acc.closed) onAccountFileDrop(acc.id, file);
                    return;
                  }
                  handleDropAccount(items, acc.id);
                }}
                onDragEnd={() => {
                  setDragAccId(null);
                  setDragOverAccId(null);
                }}
                onClick={() => {
                  if (organizeAccounts) {
                    onEditAccount(acc);
                  } else {
                    onSelectAccount(acc.id);
                  }
                }}
                className={`group px-4 py-3 flex items-center justify-between hover:bg-money-field dark:hover:bg-slate-800/50 transition cursor-pointer ${
                  dragOverAccId === acc.id ? 'border-t-2 border-t-money-focus' : ''
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  {!organizeAccounts && (
                    <GripVertical className="w-3.5 h-3.5 text-slate-300 dark:text-slate-600 hidden lg:block lg:opacity-0 lg:group-hover:opacity-100 cursor-grab shrink-0 -ml-1" />
                  )}
                  <AccountLogo
                    name={acc.name}
                    type={acc.type}
                    logoDomain={acc.logo_domain}
                    size="md"
                  />
                  <div className="min-w-0">
                    <div className="font-semibold text-sm truncate">{acc.name}</div>
                    <div className="text-xs text-money-muted">
                      {acc.on_budget ? 'On-Budget' : 'Tracking'}
                      {acc.uncleared_balance !== 0 && ` · ${formatCurrency(acc.uncleared_balance)} uncleared`}
                    </div>
                  </div>
                </div>

                {organizeAccounts ? (
                  <div
                    className="flex items-center gap-1.5 shrink-0"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      onClick={() => onEditAccount(acc)}
                      className="px-2.5 py-1.5 rounded-lg bg-money-field dark:bg-slate-800 border border-money-line dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-money-focus text-xs font-semibold flex items-center gap-1 cursor-pointer"
                    >
                      <Pencil className="w-3 h-3" />
                      <span>Edit</span>
                    </button>
                    {items.length > 1 && (
                      <div className="flex items-center rounded-lg border border-money-line dark:border-slate-700 bg-money-paper dark:bg-slate-800 overflow-hidden">
                        <button
                          type="button"
                          disabled={accIdx <= 0}
                          onClick={() => handleMoveAccountOrder(items, acc.id, -1)}
                          className="h-7 w-7 flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-30 cursor-pointer"
                          aria-label={`Move ${acc.name} up`}
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={accIdx >= items.length - 1}
                          onClick={() => handleMoveAccountOrder(items, acc.id, 1)}
                          className="h-7 w-7 flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 border-l border-money-line dark:border-slate-700 disabled:opacity-30 cursor-pointer"
                          aria-label={`Move ${acc.name} down`}
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="flex items-center gap-2.5 shrink-0">
                    {acc.sparkline && acc.sparkline.length >= 2 && (
                      (() => {
                        const pts = acc.sparkline!;
                        const minV = Math.min(...pts);
                        const maxV = Math.max(...pts);
                        const span = maxV - minV;
                        const w = 60;
                        const h = 22;
                        const path = pts
                          .map((val, i) => {
                            const x = (i / (pts.length - 1)) * w;
                            const y = span === 0 ? h / 2 : h - 3 - ((val - minV) / span) * (h - 6);
                            return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
                          })
                          .join(' ');
                        const stroke =
                          acc.balance < 0
                            ? 'var(--money-danger)'
                            : pts[pts.length - 1] >= pts[0]
                              ? 'var(--money-positive)'
                              : 'var(--money-muted)';
                        return (
                          <svg
                            viewBox={`0 0 ${w} ${h}`}
                            aria-hidden="true"
                            className="hidden sm:block w-15 h-5.5 overflow-visible opacity-85"
                          >
                            <path
                              d={path}
                              fill="none"
                              stroke={stroke}
                              strokeWidth="1.75"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                          </svg>
                        );
                      })()
                    )}
                    <span
                      className={`font-bold text-sm tabular-nums ${
                        acc.balance < 0 ? 'text-money-danger-ink' : ''
                      }`}
                    >
                      {formatCurrency(acc.balance)}
                    </span>
                    <ChevronRight className="w-4 h-4 text-money-muted" />
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="money-page-surface flex flex-col h-full min-h-0 bg-money-canvas">
      <header className="money-page-header shrink-0 bg-money-paper border-b border-money-line px-4 sm:px-5 md:px-6 py-3.5">
        <div className="max-w-5xl mx-auto flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="money-page-title text-lg md:text-xl font-extrabold tracking-tight text-money-ink">
              Accounts
            </h1>
            <p className="text-xs text-money-muted mt-0.5">
              On-budget cash, credit cards, investments, and loans
            </p>
          </div>
          <div className="flex items-center gap-2">
            {accounts.length > 0 && (
              <button
                type="button"
                onClick={() => setOrganizeAccounts((v) => !v)}
                className={`h-9 px-3 rounded-xl border text-xs font-bold flex items-center gap-1.5 shadow-2xs transition cursor-pointer ${
                  organizeAccounts
                    ? 'bg-money-primary border-money-focus text-white'
                    : 'bg-money-paper border-money-line text-money-ink-secondary hover:border-money-focus/50'
                }`}
              >
                {organizeAccounts ? (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    <span>Done</span>
                  </>
                ) : (
                  <>
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                    <span>Organize</span>
                  </>
                )}
              </button>
            )}
            <button
              onClick={onAddAccount}
              className="h-9 px-3.5 rounded-xl bg-money-primary hover:bg-money-primary-hover text-white text-xs font-bold flex items-center gap-1.5 shadow-xs cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Add Account
            </button>
          </div>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto">
        <div className="max-w-5xl mx-auto px-4 py-5 sm:px-5 md:px-6 md:py-6 space-y-5">
          {/* Net Worth Summary: Full-width Hero Net Worth + 2-column Assets/Debts on iPhone (< sm), 3-column on sm+ */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 sm:gap-4">
            <div className="money-card col-span-2 sm:col-span-1 p-4 rounded-2xl bg-money-paper border border-money-line">
              <div className="text-[11px] font-bold uppercase tracking-wider text-money-muted">Net Worth</div>
              <div
                className={`text-2xl font-extrabold tabular-nums mt-1 ${
                  netWorth > 0
                    ? 'text-money-positive-ink'
                    : netWorth < 0
                      ? 'text-money-danger-ink'
                      : 'text-money-ink'
                }`}
              >
                <HeroAmount cents={netWorth} />
              </div>
            </div>
            <div className="money-card p-3.5 sm:p-4 rounded-2xl bg-money-paper border border-money-line">
              <div className="text-[11px] font-bold uppercase tracking-wider text-money-muted">Assets</div>
              <div className="text-lg md:text-2xl font-extrabold tabular-nums mt-1 text-money-ink">
                <HeroAmount cents={totalAssets} />
              </div>
            </div>
            <div className="money-card p-3.5 sm:p-4 rounded-2xl bg-money-paper border border-money-line">
              <div className="text-[11px] font-bold uppercase tracking-wider text-money-muted">Debts</div>
              <div
                className={`text-lg md:text-2xl font-extrabold tabular-nums mt-1 ${
                  totalDebts > 0
                    ? 'text-money-danger-ink'
                    : 'text-money-muted'
                }`}
              >
                <HeroAmount cents={totalDebts} />
              </div>
            </div>
          </div>

          {groupedByType.length === 0 ? (
            <div className="money-card rounded-2xl bg-money-paper border border-money-line">
              <EmptyState
                icon={<Landmark className="w-5 h-5" />}
                title="No accounts yet"
                description="Add your checking, savings, or credit card accounts to start budgeting and tracking balances."
                action={
                  <button
                    type="button"
                    onClick={onAddAccount}
                    className="px-4 py-2 rounded-xl bg-money-primary hover:bg-money-primary-hover text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-xs cursor-pointer"
                  >
                    <Plus className="w-4 h-4" /> Add First Account
                  </button>
                }
              />
            </div>
          ) : (
            <div
              className={`grid grid-cols-1 gap-4 items-start ${
                groupedByType.length + (closedAccounts.length > 0 ? 1 : 0) > 1
                  ? 'min-[700px]:grid-cols-2'
                  : ''
              }`}
            >
              {groupedByType.map((section) => (
                <React.Fragment key={section.type}>
                  {renderSection(section.label, section.items, getTypeIcon(section.type))}
                </React.Fragment>
              ))}
              {closedAccounts.length > 0 &&
                renderSection('Closed Accounts', closedAccounts, <Lock className="w-3.5 h-3.5 text-money-muted" />)}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
