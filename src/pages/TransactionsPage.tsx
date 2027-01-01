import React, { useCallback, useEffect, useState } from 'react';
import {
  Search,
  CalendarClock,
  Plus,
  X,
  Upload,
  SlidersHorizontal,
  EyeOff,
  MoreHorizontal,
  CheckSquare,
  Tags,
} from 'lucide-react';
import { api } from '../lib/api';
import { useUndo } from '../context/UndoContext';
import { canCategorizeTransaction, transactionDragType, updateTransactionCategory } from '../lib/transactionCategory';
import { ResponsiveModal } from '../components/ResponsiveModal';
import { formatCurrency, formatMonthLabel } from '../lib/format';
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
import { HeroAmount } from '../components/VisualPrimitives';

interface TransactionsPageProps {
  accounts: Account[];
  categoryGroups: CategoryGroup[];
  payees: PayeeInfo[];
  scheduled: ScheduledTransaction[];
  refreshKey: number;
  compactRegister: boolean;
  selectedTransactionId?: number;
  initialCategoryFilter: number | null;
  initialMonthFilter: string | null;
  onClearInitialMonth: () => void;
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
  compactRegister,
  selectedTransactionId,
  initialCategoryFilter,
  initialMonthFilter,
  onClearInitialMonth,
  onClearInitialCategory,
  initialSearch,
  onClearInitialSearch,
  onAddTransaction,
  onEditTransaction,
  onAddScheduled,
  onEditScheduled,
  onDataChanged,
}: TransactionsPageProps) {
  const { showToast } = useUndo();
  const [categoryTargetsOpen, setCategoryTargetsOpen] = useState(false);
  const [dropTarget, setDropTarget] = useState<number | null>(null);
  const [categoryPreview, setCategoryPreview] = useState<{ tx: Transaction; id: number; name: string } | null>(null);
  const [savingCategory, setSavingCategory] = useState(false);
  const [categoryError, setCategoryError] = useState('');
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [loading, setLoading] = useState(true);
  const [chipCounts, setChipCounts] = useState({ uncategorized: 0, uncleared: 0, flagged: 0 });
  const [monthFilter, setMonthFilter] = useState(initialMonthFilter ?? '');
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
  const [inlineAddOpen, setInlineAddOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);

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
    if (initialMonthFilter) {
      setMonthFilter(initialMonthFilter);
      onClearInitialMonth();
    }
  }, [initialMonthFilter, onClearInitialMonth]);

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
      if (monthFilter) params.set('month', monthFilter);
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
      if (!monthFilter && quickFilter === 'all' && !search.trim() && !accountFilter && !categoryFilter && !statusFilter && !flagFilter) {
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
  }, [monthFilter, search, quickFilter, accountFilter, categoryFilter, statusFilter, flagFilter, hideReconciled]);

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

  const dueScheduled = scheduled.filter((s) => s.is_due);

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
  const hasFilters = Boolean(monthFilter || search.trim() || quickFilter !== 'all' || accountFilter || categoryFilter || statusFilter || flagFilter);
  const unclearedNeg = unclearedSum < 0;

  const confirmCategory = async () => {
    if (!categoryPreview || savingCategory) return;
    setSavingCategory(true);
    setCategoryError('');
    try {
      const { tx, id, name } = categoryPreview;
      const undo = await updateTransactionCategory(tx, id);
      setCategoryPreview(null);
      if (!undo) return;
      onDataChanged();
      showToast(`Moved "${tx.payee || 'transaction'}" to ${name}`, async () => {
        await undo();
        onDataChanged();
      });
    } catch (error) {
      setCategoryError(error instanceof Error ? error.message : 'Could not move transaction.');
    } finally {
      setSavingCategory(false);
    }
  };

  return (
    <div
      className="money-page-surface flex flex-col h-full min-h-0 bg-money-canvas"
      onClick={() => {
        if (menuOpen) setMenuOpen(false);
        if (filtersOpen) setFiltersOpen(false);
      }}
    >
      {/* Header + Clean Balance Formula */}
      <header className="money-page-header shrink-0 bg-money-paper border-b border-money-line px-4 sm:px-5 md:px-6 py-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div>
              <h1 className="money-page-title text-lg md:text-xl font-extrabold tracking-tight text-money-ink">
                Activity
              </h1>
              <p className="text-xs text-money-muted mt-0.5">All accounts ledger</p>
            </div>
            {dueScheduled.length > 0 && (
              <span className="hidden px-2 py-0.5 text-[11px] font-bold rounded-full bg-money-danger text-white lg:inline">
                {dueScheduled.length} due
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setCategoryTargetsOpen((open) => !open)}
              disabled={compactRegister}
              aria-expanded={categoryTargetsOpen && !compactRegister}
              className="hidden min-h-9 items-center gap-1.5 rounded-lg border border-money-line bg-money-paper px-2.5 text-xs font-semibold hover:border-money-focus/55 min-[900px]:flex cursor-pointer disabled:opacity-50"
            >
              <Tags className="size-4 text-money-accent" />
              Categories
            </button>
            <button
              onClick={onAddScheduled}
              className={`min-h-9 px-3 py-1.5 rounded-lg bg-money-paper border border-money-line hover:border-money-focus text-xs font-semibold items-center gap-1.5 cursor-pointer ${scheduled.length ? 'hidden sm:flex' : 'flex'}`}
            >
              <CalendarClock className="w-3.5 h-3.5 text-money-accent" />
              Schedule
            </button>

            <div className="relative" onClick={(e) => e.stopPropagation()}>
              <button
                onClick={() => setMenuOpen((v) => !v)}
                aria-label="Register options"
                className="h-9 w-9 rounded-lg bg-money-inset border border-money-line hover:border-money-focus/50 text-money-ink-secondary flex items-center justify-center transition cursor-pointer"
              >
                <MoreHorizontal className="w-4 h-4" />
              </button>
              {menuOpen && (
                <div className="money-popover money-popover-in absolute right-0 mt-1.5 w-48 rounded-xl border border-money-line py-1 z-30 text-xs">
                  <button
                    onClick={() => {
                      setMenuOpen(false);
                      setImportOpen(true);
                    }}
                    className="w-full px-3 py-2 text-left flex items-center gap-2 hover:bg-money-inset font-medium cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5 text-money-accent" />
                    Import CSV / OFX
                  </button>
                  <button
                    onClick={() => {
                      setMenuOpen(false);
                      setSelectionMode((v) => !v);
                    }}
                    className="w-full px-3 py-2 text-left flex items-center justify-between hover:bg-money-inset font-medium cursor-pointer"
                  >
                    <span className="flex items-center gap-2">
                      <CheckSquare className="w-3.5 h-3.5 text-money-muted" />
                      Select Mode
                    </span>
                    {selectionMode && <span className="text-[10px] font-bold text-money-accent">ON</span>}
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Balanced Summary Bar: Single-line compact on iPhone (< sm), dual cards on sm+ */}
        <div className="flex flex-wrap items-end sm:items-center justify-between gap-2.5 mt-2.5 pt-2.5 border-t border-money-divider">
          <div>
            <div className="text-[10px] font-bold uppercase tracking-wider text-money-muted">
              Working Balance
            </div>
            <div
              className={`font-extrabold tabular-nums text-xl leading-tight mt-0.5 ${
                workingSum < 0
                  ? 'text-money-danger-ink'
                  : 'text-money-positive-ink'
              }`}
            >
              <HeroAmount cents={workingSum} />
            </div>
          </div>

          <div className="sm:hidden text-[11px] tabular-nums text-money-muted text-right leading-snug">
            <div>
              Cleared <strong className="text-money-ink">{formatCurrency(clearedSum)}</strong>
            </div>
            {unclearedSum !== 0 && (
              <div>
                {unclearedNeg ? '− ' : '+ '}Uncleared{' '}
                <strong className="text-money-ink-secondary">
                  {formatCurrency(Math.abs(unclearedSum))}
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
                {formatCurrency(clearedSum)}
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
                {formatCurrency(Math.abs(unclearedSum))}
              </div>
            </div>
          </div>
        </div>
      </header>

      {/* Streamlined Single Toolbar */}
      <div className="money-workspace-toolbar shrink-0 bg-money-canvas px-3 sm:px-5 md:px-6 pt-2.5 pb-1 flex flex-col items-stretch gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div className="flex flex-1 items-center justify-end gap-2 sm:flex-initial">
          <div className="relative min-w-0 flex-1 sm:w-48 md:w-56">
            <Search className="w-3.5 h-3.5 text-money-muted absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              aria-label="Search transactions"
              data-workspace-search
              placeholder="Search activity"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className={`min-h-9 w-full rounded-xl border border-money-line bg-money-paper py-1.5 pl-8 text-base outline-none focus:border-money-primary [&::-webkit-search-cancel-button]:hidden sm:text-sm ${search ? 'pr-10' : 'pr-2'}`}
            />
            {search && (
              <button
                onClick={() => setSearch('')}
                aria-label="Clear search"
                className="absolute inset-y-0 right-0 grid w-10 place-items-center text-money-muted hover:text-money-ink cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>

          <div className="relative" onClick={(e) => e.stopPropagation()}>
            <button
              onClick={() => setFiltersOpen((v) => !v)}
              aria-expanded={filtersOpen}
              className={`min-h-9 px-3 py-1.5 rounded-xl border text-xs sm:text-sm font-semibold flex items-center gap-1.5 transition cursor-pointer ${
                filtersOpen || advancedFilterCount > 0
                  ? 'bg-money-accent-soft border-money-focus/40 text-money-accent'
                  : 'bg-money-paper border-money-line text-money-ink-secondary'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>Filters</span>
              {advancedFilterCount > 0 && (
                <span className="px-1.5 py-0.2 rounded-full bg-money-primary text-white text-[10px] font-bold">
                  {advancedFilterCount}
                </span>
              )}
            </button>

            {filtersOpen && (
              <div className="money-popover money-popover-in absolute right-0 mt-1.5 w-64 rounded-xl border border-money-line p-3.5 space-y-3 z-30 text-xs">
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-money-muted mb-1">
                    Account
                  </label>
                  <select
                    value={accountFilter}
                    onChange={(e) => setAccountFilter(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-money-field dark:bg-slate-900 border border-money-line dark:border-slate-700 text-xs outline-none"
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
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-money-muted mb-1">
                    Category
                  </label>
                  <select
                    value={categoryFilter}
                    onChange={(e) => setCategoryFilter(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-money-field dark:bg-slate-900 border border-money-line dark:border-slate-700 text-xs outline-none"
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

                <div className="flex items-center justify-between pt-2.5 border-t border-slate-100 dark:border-slate-800">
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

        <div className="no-scrollbar flex min-w-0 items-center gap-2.5 overflow-x-auto sm:order-first">
          <button
            onClick={() => setInlineAddOpen((v) => !v)}
            className="hidden sm:inline-flex px-3.5 py-1.5 rounded-lg bg-money-primary hover:bg-money-primary-hover text-white text-xs font-bold items-center gap-1.5 shadow-2xs transition shrink-0 cursor-pointer"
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
                  aria-pressed={active}
                  className={`min-h-9 px-2.5 py-1 rounded-[9px] text-xs sm:min-h-0 sm:text-[11px] font-semibold whitespace-nowrap transition flex items-center gap-1 cursor-pointer ${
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
      </div>

      {monthFilter && (
        <div className="money-workspace-gutter shrink-0 px-4 pb-2">
          <button type="button" onClick={() => setMonthFilter('')} className="inline-flex min-h-9 items-center gap-2 rounded-full bg-money-accent-soft px-3 text-xs font-semibold text-money-accent dark:bg-money-primary/20 dark:text-indigo-200 cursor-pointer">
            {formatMonthLabel(monthFilter)} <X className="size-3" aria-label="Clear month filter" />
          </button>
        </div>
      )}
      {/* Scrollable Body: Scheduled + Register */}
      <div className="flex min-h-0 flex-1">
        <div className="min-w-0 flex-1 overflow-y-auto">
          <ScheduledCard
            items={scheduled}
            onAddScheduled={onAddScheduled}
            onEditScheduled={onEditScheduled}
            onMutated={async () => {
              await loadTransactions();
              onDataChanged();
            }}
          />

          <TransactionTable
            transactions={transactions}
            loading={loading}
            tabletList
            compact={categoryTargetsOpen}
            allowCategoryDrag={categoryTargetsOpen && !compactRegister}
            selectedTransactionId={selectedTransactionId}
            emptyMessage="No transactions match your filters."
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
            onEditTransaction={(transaction) => {
              setCategoryTargetsOpen(false);
              onEditTransaction(transaction);
            }}
            onToggleCleared={handleToggleCleared}
            onMutated={async () => {
              await loadTransactions();
              onDataChanged();
            }}
          />
        </div>
        {categoryTargetsOpen && !compactRegister && (
          <aside aria-label="Category drop targets" className="money-panel hidden w-56 shrink-0 overflow-y-auto border-l border-money-line bg-money-paper p-3 min-[900px]:block">
            <h2 className="text-sm font-bold">Categories</h2>
            <p className="mb-4 mt-1 text-xs text-slate-600 dark:text-slate-400">Drag a transaction onto a category. You can also edit its category in the register.</p>
            {categoryGroups.filter((group) => !group.archived).map((group) => (
              <section key={group.id} className="mb-3">
                <h3 className="px-2 text-xs font-bold text-slate-600 dark:text-slate-400">{group.name}</h3>
                {group.categories.filter((category) => !category.archived).map((category) => (
                  <div key={category.id}
                    onDragOver={(event) => {
                      if (!event.dataTransfer.types.includes(transactionDragType)) return;
                      event.preventDefault();
                      event.dataTransfer.dropEffect = 'move';
                      setDropTarget(category.id);
                    }}
                    onDragLeave={() => setDropTarget((current) => current === category.id ? null : current)}
                    onDrop={(event) => {
                      if (!event.dataTransfer.types.includes(transactionDragType)) return;
                      event.preventDefault();
                      setDropTarget(null);
                      const id = Number(event.dataTransfer.getData(transactionDragType));
                      const tx = transactions.find((row) => row.id === id);
                      if (!tx || !canCategorizeTransaction(tx) || tx.is_income || tx.category_id === category.id) return;
                      setCategoryError('');
                      setCategoryPreview({ tx, id: category.id, name: category.name });
                    }}
                    className={`rounded-lg px-2 py-2 text-sm ${dropTarget === category.id ? 'bg-money-accent-soft text-indigo-900 dark:bg-money-primary/25 dark:text-indigo-100' : ''}`}>
                    {category.name}
                  </div>
                ))}
              </section>
            ))}
          </aside>
        )}
      </div>

      <ResponsiveModal opened={categoryPreview !== null} title="Change category" onClose={() => {
        if (!savingCategory) setCategoryPreview(null);
      }}>
        {categoryPreview && (
          <div className="space-y-3 p-5">
            <p className="text-sm">
              Move <strong>{categoryPreview.tx.payee || 'this transaction'}</strong> ({formatCurrency(categoryPreview.tx.amount)}) from {categoryPreview.tx.category_name || 'Uncategorized'} to <strong>{categoryPreview.name}</strong>?
            </p>
            {categoryError && <p role="alert" className="text-sm text-money-danger-ink">{categoryError}</p>}
            <button type="button" disabled={savingCategory} onClick={() => void confirmCategory()}
              className="min-h-11 w-full rounded-xl bg-money-primary text-sm font-bold text-white disabled:opacity-50 cursor-pointer">
              {savingCategory ? 'Moving…' : 'Move transaction'}
            </button>
          </div>
        )}
      </ResponsiveModal>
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
