import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Plus,
  Wallet,
  Landmark,
  CreditCard,
  PiggyBank,
  Banknote,
  Home,
  AlertTriangle,
  CalendarClock,
  Check,
  ChevronRight,
  Target,
  TrendingUp,
  ArrowRight,
  ArrowDownLeft,
  Lock,
  Sparkles,
  Receipt,
} from 'lucide-react';
import { useTabletWorkspace } from '../lib/useWideWorkspace';
import { getSeriesColor } from '../lib/colors';
import { BudgetProgressBar } from '../components/BudgetProgressBar';
import { AccountLogo, PayeeLogo } from '../components/BrandLogo';
import { DashboardBudgetSkeleton, EmptyState, HeroAmount } from '../components/VisualPrimitives';
import { api } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import {
  ACCOUNT_TYPE_GROUPS,
  formatCurrency,
  formatDateShort,
  formatMonthLabel,
  getCurrentMonth,
} from '../lib/format';
import { formatFrequency } from '../lib/schedule';
import type {
  Account,
  MonthlyBudgetResponse,
  ScheduledTransaction,
  Transaction,
} from '../lib/types';
import { useUndo } from '../context/UndoContext';

interface DashboardPageProps {
  accounts: Account[];
  scheduled: ScheduledTransaction[];
  refreshKey: number;
  onDataChanged: () => void;
  onQuickAdd: () => void;
  onSelectAccount: (accountId: number | null) => void;
  onEditTransaction: (tx: Transaction) => void;
  onOpenBudget: () => void;
  onOpenActivity: () => void;
  onOpenReview: () => void;
  onOpenScheduled?: () => void;
  onOpenReflect: () => void;
  onAddScheduled?: () => void;
  onEditScheduled?: (item: ScheduledTransaction) => void;
}

function getAccountIcon(type: Account['type']) {
  switch (type) {
    case 'checking':
      return <Landmark className="w-3.5 h-3.5 text-money-accent" />;
    case 'savings':
      return <PiggyBank className="w-3.5 h-3.5 text-emerald-500" />;
    case 'credit':
      return <CreditCard className="w-3.5 h-3.5 text-violet-500" />;
    case 'cash':
      return <Banknote className="w-3.5 h-3.5 text-teal-500" />;
    case 'investment':
      return <TrendingUp className="w-3.5 h-3.5 text-sky-500" />;
    case 'loan':
      return <Home className="w-3.5 h-3.5 text-money-danger-ink" />;
    default:
      return <TrendingUp className="w-3.5 h-3.5 text-amber-500" />;
  }
}

export function DashboardPage({
  accounts,
  scheduled,
  refreshKey,
  onDataChanged,
  onQuickAdd,
  onSelectAccount,
  onEditTransaction,
  onOpenBudget,
  onOpenActivity,
  onOpenReview,
  onOpenScheduled,
  onOpenReflect,
  onAddScheduled,
  onEditScheduled,
}: DashboardPageProps) {
  const { user } = useAuth();
  const { showToast } = useUndo();

  const currentMonth = getCurrentMonth();
  const [budget, setBudget] = useState<MonthlyBudgetResponse | null>(null);
  const tabletWorkspace = useTabletWorkspace();
  const [recentTx, setRecentTx] = useState<Transaction[]>([]);
  const [loading, setLoading] = useState(true);
  const [busySchedId, setBusySchedId] = useState<number | null>(null);
  const [fundingUnderfunded, setFundingUnderfunded] = useState(false);

  const loadDashboard = useCallback(async () => {
    try {
      const [bRes, txRes] = await Promise.all([
        api.get<MonthlyBudgetResponse>(`/api/budget?month=${currentMonth}`),
        api.get<{ transactions: Transaction[] }>('/api/transactions?limit=7'),
      ]);
      setBudget(bRes);
      setRecentTx(txRes.transactions);
    } finally {
      setLoading(false);
    }
  }, [currentMonth]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard, refreshKey]);

  const handleApproveScheduled = async (item: ScheduledTransaction) => {
    setBusySchedId(item.id);
    try {
      await api.post(`/api/scheduled/${item.id}/approve`);
      await loadDashboard();
      onDataChanged();
      showToast(`Entered "${item.payee || 'Scheduled transaction'}"`);
    } finally {
      setBusySchedId(null);
    }
  };

  const handleToggleCleared = async (e: React.MouseEvent, tx: Transaction) => {
    e.stopPropagation();
    if (tx.status === 'reconciled') return;
    await api.post(`/api/transactions/${tx.id}/toggle-cleared`);
    await loadDashboard();
    onDataChanged();
  };

  const handleFundUnderfunded = async () => {
    setFundingUnderfunded(true);
    try {
      const res = await api.post<{
        updated_count: number;
        previous: Array<{ target_type: 'category' | 'group'; target_id: number; budgeted: number }>;
      }>('/api/budget/auto-assign-underfunded', { month: currentMonth });
      await loadDashboard();
      onDataChanged();
      if (res.updated_count > 0) {
        showToast(
          `Funded ${res.updated_count} underfunded target${res.updated_count === 1 ? '' : 's'}`,
          async () => {
            await Promise.all(
              res.previous.map((p) =>
                api.put('/api/budget/allocation', {
                  month: currentMonth,
                  target_type: p.target_type,
                  target_id: p.target_id,
                  budgeted: p.budgeted,
                })
              )
            );
            await loadDashboard();
            onDataChanged();
          }
        );
      }
    } finally {
      setFundingUnderfunded(false);
    }
  };

  // Key budget spotlight items
  const { overspentList, spotlightItems } = useMemo(() => {
    if (!budget) return { overspentList: [], spotlightItems: [] };

    type Item = {
      key: string;
      name: string;
      groupName: string;
      dotColor: string;
      budgeted: number;
      activity: number;
      available: number;
      underfunded: number;
      targetAmount: number;
    };

    const all: Item[] = [];
    budget.groups.forEach((g) => {
      const dotColor = getSeriesColor(g.id);
      if (g.budget_mode === 'group') {
        all.push({
          key: `group:${g.id}`,
          name: g.name,
          groupName: 'Group Pool',
          dotColor,
          budgeted: g.budgeted,
          activity: g.activity,
          available: g.available,
          underfunded: g.underfunded,
          targetAmount: g.target_amount,
        });
      } else {
        for (const c of g.categories) {
          all.push({
            key: `cat:${c.id}`,
            name: c.name,
            groupName: g.name,
            dotColor,
            budgeted: c.budgeted,
            activity: c.activity,
            available: c.available,
            underfunded: c.underfunded,
            targetAmount: c.target_amount,
          });
        }
      }
    });

    const overspent = all.filter((i) => i.available < 0).sort((a, b) => a.available - b.available);

    const ranked = [...all]
      .filter((i) => i.budgeted > 0 || i.activity !== 0 || i.available !== 0 || i.underfunded > 0)
      .sort((a, b) => {
        if (a.available < 0 && b.available >= 0) return -1;
        if (b.available < 0 && a.available >= 0) return 1;
        if (a.underfunded > 0 && b.underfunded === 0) return -1;
        if (b.underfunded > 0 && a.underfunded === 0) return 1;
        return Math.abs(b.activity) - Math.abs(a.activity) || b.budgeted - a.budgeted;
      })
      .slice(0, 6);

    return { overspentList: overspent, spotlightItems: ranked };
  }, [budget]);

  const openAccounts = useMemo(() => accounts.filter((a) => a.closed === 0), [accounts]);
  const accountsByType = useMemo(
    () =>
      ACCOUNT_TYPE_GROUPS.map((g) => ({
        ...g,
        items: openAccounts.filter((a) => a.type === g.type),
      })).filter((g) => g.items.length > 0),
    [openAccounts]
  );

  const netWorth = useMemo(() => accounts.reduce((s, a) => s + a.balance, 0), [accounts]);
  const cashOnHand = useMemo(
    () =>
      openAccounts
        .filter((a) => a.type === 'checking' || a.type === 'savings' || a.type === 'cash')
        .reduce((s, a) => s + a.balance, 0),
    [openAccounts]
  );
  const creditDebt = useMemo(
    () =>
      openAccounts
        .filter((a) => a.type === 'credit')
        .reduce((s, a) => (a.balance < 0 ? s + Math.abs(a.balance) : s), 0),
    [openAccounts]
  );

  const dueScheduled = scheduled.filter((s) => s.is_due);
  const upcomingBills = [...dueScheduled, ...scheduled.filter((s) => !s.is_due)].slice(0, 5);

  const leftToBudget = budget?.summary.left_to_budget ?? 0;
  const totalUnderfunded = budget?.summary.total_underfunded ?? 0;
  const totalBudgeted = budget?.summary.total_budgeted ?? 0;
  const totalSpent = budget ? Math.abs(Math.min(0, budget.summary.total_activity)) : 0;
  const spentPacePct = totalBudgeted > 0 ? Math.min(100, (totalSpent / totalBudgeted) * 100) : 0;
  const overBudgetPace = totalBudgeted > 0 && totalSpent > totalBudgeted;

  const calendarPacePct = useMemo(() => {
    const now = new Date();
    const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
    return Math.min(100, Math.max(0, (now.getDate() / daysInMonth) * 100));
  }, []);

  const hasOverspent = overspentList.length > 0;
  const hasUncategorized = Boolean(budget && budget.uncategorized.count > 0);
  const hasUnderfunded = totalUnderfunded > 0;
  const hasDueScheduled = dueScheduled.length > 0;
  const alertCount =
    Number(hasOverspent) +
    Number(hasUncategorized) +
    Number(hasUnderfunded) +
    Number(hasDueScheduled);

  const balanceSummary = (
    <section aria-label="Monthly spending and balances" className="money-home-summary">
      <h2 className="money-desktop-only mb-2 text-base font-bold tracking-tight">
        Monthly spending & balances
      </h2>
      <div className="grid grid-cols-2 min-[700px]:grid-cols-4 gap-3 sm:gap-4 lg:gap-5">
        <button
          type="button"
          onClick={onOpenBudget}
          className="money-home-card min-w-0 rounded-2xl border border-money-line bg-money-paper px-3.5 py-3 text-left transition hover:border-money-focus/55 cursor-pointer"
        >
          <div className="text-[10px] sm:text-[11px] uppercase tracking-wider text-money-muted font-bold truncate">
            Spent This Month
          </div>
          <strong className="block text-base sm:text-lg font-extrabold tracking-tight tabular-nums mt-0.5 text-money-ink">
            {budget ? <HeroAmount cents={totalSpent} /> : '—'}
          </strong>
        </button>

        <button
          type="button"
          onClick={() => onSelectAccount(null)}
          className="money-home-card min-w-0 rounded-2xl border border-money-line bg-money-paper px-3.5 py-3 text-left transition hover:border-money-focus/55 cursor-pointer"
        >
          <div className="text-[10px] sm:text-[11px] uppercase tracking-wider text-money-muted font-bold truncate">
            Cash & Savings
          </div>
          <strong className="block text-base sm:text-lg font-extrabold tracking-tight tabular-nums mt-0.5 text-money-ink">
            <HeroAmount cents={cashOnHand} />
          </strong>
        </button>

        <button
          type="button"
          onClick={() => onSelectAccount(null)}
          className="money-home-card min-w-0 rounded-2xl border border-money-line bg-money-paper px-3.5 py-3 text-left transition hover:border-money-focus/55 cursor-pointer"
        >
          <div className="text-[10px] sm:text-[11px] uppercase tracking-wider text-money-muted font-bold truncate">
            Credit Debt
          </div>
          <strong
            className={`block text-base sm:text-lg font-extrabold tracking-tight tabular-nums mt-0.5 ${
              creditDebt > 0
                ? 'text-money-danger-ink'
                : 'text-money-ink'
            }`}
          >
            <HeroAmount cents={creditDebt} />
          </strong>
        </button>

        <button
          type="button"
          onClick={onOpenReflect}
          className="money-home-card min-w-0 rounded-2xl border border-money-line bg-money-paper px-3.5 py-3 text-left transition hover:border-money-focus/55 cursor-pointer"
        >
          <div className="text-[10px] sm:text-[11px] uppercase tracking-wider text-money-muted font-bold flex items-center gap-1 truncate">
            <span>Net Worth</span>
            <TrendingUp className="w-3 h-3 shrink-0 text-money-accent" />
          </div>
          <strong
            className={`block text-base sm:text-lg font-extrabold tracking-tight tabular-nums mt-0.5 ${
              netWorth < 0
                ? 'text-money-danger-ink'
                : netWorth > 0
                  ? 'text-money-positive-ink'
                  : 'text-money-ink'
            }`}
          >
            <HeroAmount cents={netWorth} />
          </strong>
        </button>
      </div>
    </section>
  );

  const recentActivitySection = (
    <section className="@container money-home-card rounded-2xl bg-money-paper border border-money-line overflow-hidden">
      <div className="money-home-card-heading px-4 py-3 border-b border-money-line flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-bold text-money-ink">
          <Receipt className="w-3.5 h-3.5 text-money-accent shrink-0" />
          Recent Activity
        </div>
        <button
          type="button"
          onClick={onOpenActivity}
          className="min-h-7 px-1.5 py-1 -mr-1.5 rounded-lg text-xs font-semibold text-money-accent hover:bg-money-accent-soft flex items-center gap-0.5 transition cursor-pointer"
        >
          See All <ChevronRight className="w-3.5 h-3.5" />
        </button>
      </div>

      {recentTx.length === 0 ? (
        <EmptyState
          compact
          icon={<Receipt className="w-4 h-4" />}
          title="No transactions yet"
          description="Record your first purchase or inflow to start tracking activity."
          action={
            <button
              type="button"
              onClick={onQuickAdd}
              className="px-3 py-1.5 rounded-lg bg-money-primary hover:bg-money-primary-hover text-white text-xs font-bold inline-flex items-center gap-1 transition cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Add Transaction
            </button>
          }
        />
      ) : (
        <div className="divide-y divide-money-divider">
          {recentTx.map((tx) => {
            const title =
              tx.payee ||
              (tx.transfer_account_name
                ? `Transfer: ${tx.transfer_account_name}`
                : 'Untitled');

            const needsCategory =
              !tx.category_name &&
              !tx.is_income &&
              !tx.is_split &&
              !tx.transfer_account_id &&
              tx.payee !== 'Starting Balance' &&
              tx.payee !== 'Reconciliation Balance Adjustment';

            const categoryLabel = tx.is_split
              ? `Split (${tx.splits.length})`
              : tx.is_income
                ? 'Income'
                : tx.transfer_account_id
                  ? 'Transfer'
                  : tx.payee === 'Starting Balance'
                    ? 'Opening Balance'
                    : tx.category_name || 'Needs Category';

            return (
              <div
                key={tx.id}
                onClick={() => onEditTransaction(tx)}
                className="px-4 py-2.5 flex items-center justify-between gap-3 hover:bg-money-field dark:hover:bg-slate-800/40 transition cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <PayeeLogo
                    name={title}
                    logoDomain={tx.payee_logo_domain}
                    isTransfer={!!tx.transfer_account_id}
                    size="sm"
                  />

                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {title}
                    </div>
                    <div className="mt-0.5 text-[11px] text-money-muted flex items-center gap-1 min-w-0">
                      <span className="shrink-0">{formatDateShort(tx.date)}</span>
                      <span className="shrink-0">·</span>
                      <span className="truncate">{tx.account_name}</span>
                      <span className="shrink-0">·</span>
                      <span
                        className={
                          needsCategory
                            ? 'font-semibold text-money-caution-ink shrink-0'
                            : 'truncate'
                        }
                      >
                        {categoryLabel}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <span
                    className={`text-sm font-bold tabular-nums ${
                      tx.amount > 0
                        ? 'text-money-positive-ink dark:text-emerald-300'
                        : 'text-slate-900 dark:text-slate-100'
                    }`}
                  >
                    {formatCurrency(tx.amount, { showSign: tx.amount > 0 })}
                  </span>
                  {tx.status === 'reconciled' ? (
                    <span className="inline-flex items-center justify-center h-7 w-7 -mr-1">
                      <span className="inline-flex items-center justify-center h-5 w-5 rounded-full bg-money-positive/15 text-money-positive-ink">
                        <Lock className="w-3 h-3" />
                      </span>
                    </span>
                  ) : (
                    <button
                      type="button"
                      aria-label={tx.status === 'cleared' ? 'Mark uncleared' : 'Mark cleared'}
                      onClick={(e) => handleToggleCleared(e, tx)}
                      className="inline-flex items-center justify-center h-7 w-7 -mr-1 rounded-full cursor-pointer"
                    >
                      <span
                        className={`inline-flex items-center justify-center h-5 w-5 rounded-full text-[10px] font-extrabold transition ${
                          tx.status === 'cleared'
                            ? 'bg-money-positive text-white'
                            : 'border border-slate-300 dark:border-slate-600 text-money-muted hover:border-money-focus'
                        }`}
                      >
                        C
                      </span>
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );

  const upcomingSection = (
    <section className="@container money-home-card rounded-2xl bg-money-paper border border-money-line overflow-hidden">
      <div className="money-home-card-heading px-4 py-3 border-b border-money-line flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0 text-sm font-bold text-money-ink">
          <CalendarClock className="w-3.5 h-3.5 text-money-accent shrink-0" />
          <span className="truncate">
            <span className="hidden @[380px]:inline">Upcoming </span>Bills & Paychecks
          </span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {onAddScheduled && (
            <button
              type="button"
              onClick={onAddScheduled}
              className="min-h-7 px-2.5 py-1 rounded-lg bg-money-accent-soft text-money-accent text-[11px] font-bold flex items-center gap-0.5 hover:brightness-95 transition cursor-pointer"
            >
              <Plus className="w-3 h-3" /> Add
            </button>
          )}
          <button
            type="button"
            onClick={onOpenScheduled || onOpenActivity}
            className="min-h-7 px-1.5 py-1 -mr-1.5 rounded-lg text-xs font-semibold text-money-accent hover:bg-money-accent-soft flex items-center gap-0.5 transition cursor-pointer"
          >
            All <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
      {upcomingBills.length === 0 ? (
        <EmptyState
          compact
          icon={<CalendarClock className="w-4 h-4" />}
          title="No scheduled bills or paychecks"
          description="Set up recurring expenses and income to forecast upcoming cash flow."
          action={
            onAddScheduled ? (
              <button
                type="button"
                onClick={onAddScheduled}
                className="px-3 py-1.5 rounded-lg bg-money-accent-soft text-money-accent text-xs font-bold inline-flex items-center gap-1 hover:brightness-95 transition cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> Schedule a Bill or Paycheck
              </button>
            ) : undefined
          }
        />
      ) : (
        <div className="divide-y divide-money-divider">
          {upcomingBills.map((item) => {
            const isTransfer = Boolean(item.transfer_account_id);
            const isPaycheck = !isTransfer && (item.is_income === 1 || item.amount > 0);
            const title =
              item.payee ||
              (item.transfer_account_name
                ? `Transfer: ${item.transfer_account_name}`
                : isPaycheck
                  ? 'Paycheck'
                  : 'Scheduled');

            return (
              <div
                key={item.id}
                onClick={() => onEditScheduled?.(item)}
                className={`px-4 py-2.5 flex items-center justify-between gap-3 transition ${
                  onEditScheduled ? 'cursor-pointer hover:bg-money-field dark:hover:bg-slate-800/40' : ''
                } ${item.is_due ? 'bg-money-caution-soft/45 dark:bg-money-caution/10' : ''}`}
              >
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  {isPaycheck && !item.payee ? (
                    <div className="h-7 w-7 rounded-lg flex items-center justify-center shrink-0 bg-money-positive-soft dark:bg-money-positive/20 text-money-positive-ink">
                      <ArrowDownLeft className="w-3.5 h-3.5" />
                    </div>
                  ) : (
                    <PayeeLogo
                      name={title}
                      logoDomain={item.payee_logo_domain}
                      isTransfer={isTransfer}
                      size="sm"
                    />
                  )}

                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {title}
                    </div>
                    <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-money-muted min-w-0">
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase leading-none shrink-0 ${
                          item.is_due
                            ? 'bg-money-caution-soft text-money-caution-ink dark:bg-money-caution/25'
                            : 'bg-money-inset dark:bg-slate-800 text-slate-600 dark:text-slate-300 ring-1 ring-inset ring-money-line/80 dark:ring-slate-700'
                        }`}
                      >
                        {item.is_due ? 'Due' : formatDateShort(item.next_date)}
                      </span>
                      <span className="truncate">
                        {item.account_name} · {formatFrequency(item.frequency, true)}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex flex-col items-end gap-1 @[420px]:flex-row @[420px]:items-center @[420px]:gap-2.5 shrink-0">
                  <span
                    className={`text-[13px] font-bold tabular-nums leading-tight ${
                      item.amount > 0
                        ? 'text-money-positive-ink dark:text-emerald-300'
                        : 'text-slate-900 dark:text-slate-100'
                    }`}
                  >
                    {item.amount > 0
                      ? `+${formatCurrency(item.amount)}`
                      : `−${formatCurrency(Math.abs(item.amount))}`}
                  </span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleApproveScheduled(item);
                    }}
                    disabled={busySchedId === item.id}
                    className={`min-h-7 px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 transition cursor-pointer disabled:opacity-60 ${
                      item.is_due
                        ? 'bg-money-positive hover:bg-money-positive-hover text-white shadow-2xs'
                        : 'bg-money-accent-soft dark:bg-money-primary/20 text-money-accent hover:brightness-95'
                    }`}
                  >
                    <Check className="w-3 h-3" /> {item.is_due ? 'Approve' : 'Enter'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );

  const budgetSnapshotSection = (
    <section className="money-home-card rounded-2xl bg-money-paper border border-money-line overflow-hidden">
      <div className="money-home-card-heading px-4 py-3 border-b border-money-line flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-bold text-money-ink">
          <Wallet className="w-3.5 h-3.5 text-money-accent shrink-0" />
          Budget Snapshot
        </div>
        <button
          type="button"
          onClick={onOpenBudget}
          className="min-h-7 px-1.5 py-1 -mr-1.5 rounded-lg text-xs font-semibold text-money-accent hover:bg-money-accent-soft flex items-center gap-0.5 transition cursor-pointer"
        >
          Full Budget <ChevronRight className="w-3.5 h-3.5" />
        </button>
      </div>

      {loading && !budget ? (
        <DashboardBudgetSkeleton />
      ) : spotlightItems.length === 0 ? (
        <EmptyState
          compact
          icon={<Wallet className="w-4 h-4" />}
          title="No budget activity yet"
          description="Assign dollars to your categories to track your monthly spending pace."
          action={
            <button
              type="button"
              onClick={onOpenBudget}
              className="px-3 py-1.5 rounded-lg bg-money-accent-soft text-money-accent text-xs font-bold cursor-pointer"
            >
              Assign Your Budget
            </button>
          }
        />
      ) : (
        <div className="divide-y divide-money-divider">
          {spotlightItems.map((item) => {
            const spent = item.activity < 0 ? Math.abs(item.activity) : 0;
            const pool = Math.max(item.budgeted, item.available + spent);
            const spentPct = pool > 0 ? Math.min(100, (spent / pool) * 100) : 0;
            const over = item.available < 0;
            const under = !over && item.underfunded > 0;
            const warn = !over && !under && item.available > 0 && pool > 0 && spentPct >= 85;
            return (
              <button
                key={item.key}
                type="button"
                onClick={onOpenBudget}
                className="w-full px-4 py-2.5 text-left hover:bg-money-field dark:hover:bg-slate-800/40 transition cursor-pointer"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate flex items-center gap-1.5">
                      <span
                        className="h-2 w-2 rounded-full shrink-0"
                        style={{ backgroundColor: item.dotColor }}
                      />
                      <span className="truncate">{item.name}</span>
                    </div>
                    <div className="text-[11px] text-money-muted truncate pl-3.5">
                      {item.groupName} · Spent {formatCurrency(spent)} of {formatCurrency(item.budgeted)}
                    </div>
                  </div>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-xs font-bold tabular-nums shrink-0 ${
                      over
                        ? 'bg-money-danger-soft text-money-danger-ink'
                        : under || warn
                          ? 'bg-money-caution-soft text-money-caution-ink'
                          : item.available > 0
                            ? 'bg-money-positive-soft text-money-positive-ink'
                            : 'bg-money-inset text-money-muted ring-1 ring-inset ring-money-line/70'
                    }`}
                  >
                    {formatCurrency(item.available)}
                  </span>
                </div>
                <BudgetProgressBar
                  budgeted={item.budgeted}
                  activity={item.activity}
                  available={item.available}
                  targetAmount={item.targetAmount}
                  underfunded={item.underfunded}
                  pacePct={calendarPacePct}
                  showWhenEmpty
                  showLabel={false}
                  className="mt-1.5"
                />
              </button>
            );
          })}
        </div>
      )}
    </section>
  );

  const accountsSection = (
    <section className="money-home-card rounded-2xl bg-money-paper border border-money-line overflow-hidden">
      <div className="money-home-card-heading px-4 py-3 border-b border-money-line flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-bold text-money-ink">
          <Landmark className="w-3.5 h-3.5 text-money-accent shrink-0" />
          Accounts
        </div>
        <button
          type="button"
          onClick={() => onSelectAccount(null)}
          className="min-h-7 px-1.5 py-1 -mr-1.5 rounded-lg text-xs font-semibold text-money-accent hover:bg-money-accent-soft flex items-center gap-0.5 transition cursor-pointer"
        >
          All Accounts <ChevronRight className="w-3.5 h-3.5" />
        </button>
      </div>

      {accountsByType.length === 0 ? (
        <EmptyState
          compact
          icon={<Landmark className="w-4 h-4" />}
          title="No accounts yet"
          description="Open Accounts to add your checking, savings, or credit cards."
        />
      ) : (
        <div className="divide-y divide-money-divider">
          {accountsByType.map((section) => (
            <div key={section.type}>
              <div className="px-4 py-1.5 bg-money-field/90 dark:bg-slate-900/40 flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-money-muted">
                <span className="flex items-center gap-1.5">
                  {getAccountIcon(section.type)}
                  {section.label}
                </span>
                <span className="tabular-nums text-money-muted dark:text-slate-400">
                  {formatCurrency(section.items.reduce((s, a) => s + a.balance, 0))}
                </span>
              </div>
              {section.items.map((acc) => (
                <button
                  key={acc.id}
                  type="button"
                  onClick={() => onSelectAccount(acc.id)}
                  className="w-full px-4 py-2.5 flex items-center justify-between gap-2.5 hover:bg-money-field dark:hover:bg-slate-800/40 transition cursor-pointer text-left"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <AccountLogo
                      name={acc.name}
                      type={acc.type}
                      logoDomain={acc.logo_domain}
                      size="sm"
                    />
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {acc.name}
                      </div>
                      {acc.uncleared_balance !== 0 && (
                        <div className="text-[11px] text-money-muted tabular-nums">
                          {formatCurrency(acc.uncleared_balance)} uncleared
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span
                      className={`text-sm font-bold tabular-nums ${
                        acc.balance < 0
                          ? 'text-money-danger-ink dark:text-rose-300'
                          : 'text-slate-900 dark:text-slate-100'
                      }`}
                    >
                      {formatCurrency(acc.balance)}
                    </span>
                    <ChevronRight className="w-3.5 h-3.5 text-money-muted" />
                  </div>
                </button>
              ))}
            </div>
          ))}
        </div>
      )}
    </section>
  );

  return (
    <div className="money-page-surface min-h-full bg-money-canvas px-4 py-4 sm:px-5 sm:py-5 md:px-6 md:py-6">
      <div className="money-desktop-home max-w-5xl lg:max-w-6xl mx-auto space-y-4 sm:space-y-5">
        <div className="money-desktop-only money-home-heading">
          <h1 className="money-page-title">Home</h1>
          <button
            type="button"
            onClick={onQuickAdd}
            className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-money-primary px-3.5 text-sm font-semibold text-white hover:bg-money-primary-hover cursor-pointer"
          >
            <Plus className="size-4" />
            Add Transaction
          </button>
        </div>

        {/* Elevated Hero Card with Quick Actions & Monthly Spending Pace */}
        <div className="money-home-hero rounded-2xl bg-linear-to-br from-[#10192b] via-[#182844] to-[#254270] text-white p-4 sm:p-5 md:p-6 shadow-md shadow-slate-900/10 ring-1 ring-white/10">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-indigo-100/90">
                <span className="px-2 py-0.5 rounded-full bg-white/12 text-white text-[11px] font-bold">
                  {formatMonthLabel(currentMonth)}
                </span>
                <span className="hidden sm:inline">Welcome back, {user?.display_name}</span>
              </div>

              <button
                type="button"
                onClick={onOpenBudget}
                className="mt-2.5 flex flex-col items-start gap-1.5 sm:flex-row sm:items-center sm:gap-3 text-left cursor-pointer group"
              >
                <span className="money-home-amount text-3xl sm:text-4xl font-extrabold tabular-nums tracking-tight leading-none group-hover:text-indigo-50 transition">
                  {budget ? <HeroAmount cents={leftToBudget} /> : '—'}
                </span>
                <span
                  className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase tracking-wide ring-1 ring-inset ${
                    leftToBudget > 0
                      ? 'bg-emerald-400/20 text-emerald-200 ring-emerald-300/25'
                      : leftToBudget < 0
                        ? 'bg-rose-400/25 text-rose-200 ring-rose-300/25'
                        : 'bg-white/15 text-indigo-100 ring-white/15'
                  }`}
                >
                  {leftToBudget > 0
                    ? 'Ready to Assign'
                    : leftToBudget < 0
                      ? 'Overbudgeted'
                      : 'All Assigned'}
                </span>
              </button>
            </div>

            <div className="money-desktop-hide hidden min-[700px]:flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={onQuickAdd}
                className="min-h-10 px-3.5 py-2 rounded-xl bg-white text-money-navy hover:bg-money-accent-soft text-xs font-bold flex items-center gap-1.5 shadow-sm transition cursor-pointer"
              >
                <Plus className="w-4 h-4 stroke-[2.5]" />
                Add Transaction
              </button>
              <button
                type="button"
                onClick={onOpenBudget}
                className="min-h-10 px-3.5 py-2 rounded-xl bg-white/14 hover:bg-white/24 ring-1 ring-inset ring-white/15 text-white text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
              >
                <Wallet className="w-3.5 h-3.5" />
                Budget
              </button>
            </div>
          </div>

          {/* Monthly Budget Spending Pace Bar with Today Calendar Marker */}
          {budget && totalBudgeted > 0 && (
            <div className="mt-4 pt-3.5 border-t border-white/12">
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[11px] sm:text-xs text-indigo-100/90">
                <span className="font-medium flex flex-wrap items-center gap-1.5">
                  <span>
                    Monthly Budget Pace · <strong className="tabular-nums">{Math.round(spentPacePct)}%</strong> spent
                  </span>
                  <span className="text-indigo-200/80 text-[11px] tabular-nums">
                    ({Math.round(calendarPacePct)}% of month elapsed ·{' '}
                    {spentPacePct <= calendarPacePct + 2 ? 'On pace' : 'Ahead of pace'})
                  </span>
                </span>
                <span className="tabular-nums text-indigo-200 font-medium">
                  {formatCurrency(totalSpent)} of {formatCurrency(totalBudgeted)}
                </span>
              </div>
              <div
                title={`Today marker: ${Math.round(calendarPacePct)}% through ${formatMonthLabel(currentMonth)}`}
                className="relative h-1.5 sm:h-2 w-full rounded-full bg-white/15"
              >
                <div className="h-full w-full rounded-full overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      overBudgetPace
                        ? 'bg-rose-400'
                        : spentPacePct >= 85
                          ? 'bg-amber-300'
                          : 'bg-emerald-300'
                    }`}
                    style={{ width: `${spentPacePct}%` }}
                  />
                </div>
                <span
                  aria-hidden="true"
                  style={{ left: `${calendarPacePct}%` }}
                  className="pointer-events-none absolute -top-1 -bottom-1 w-[2.5px] -translate-x-1/2 rounded-full bg-white shadow-[0_0_4px_rgba(0,0,0,0.5)]"
                />
              </div>
            </div>
          )}
        </div>

        {tabletWorkspace && balanceSummary}

        {/* Action Needed Alerts (only shown when relevant) */}
        {alertCount > 0 && (
          <section aria-labelledby="needs-attention">
            <div className="mb-2 flex items-center justify-between gap-2">
              <h2 id="needs-attention" className="text-base font-bold tracking-tight">
                Needs attention
              </h2>
              <button
                type="button"
                onClick={onOpenReview}
                className="inline-flex items-center gap-0.5 rounded-lg px-2 py-1.5 -mr-2 text-xs font-semibold text-money-accent hover:bg-money-accent-soft dark:hover:bg-money-primary/10 transition cursor-pointer"
              >
                Open Review <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
            <div
              className={`grid grid-cols-1 gap-2.5 ${
                alertCount > 1 ? 'min-[700px]:grid-cols-2 sm:gap-4 lg:gap-5' : ''
              }`}
            >
              {hasOverspent && (
                <button
                  type="button"
                  onClick={onOpenBudget}
                  className="money-card p-3.5 rounded-2xl bg-money-paper border border-money-danger/25 border-l-4 border-l-money-danger text-left flex items-center justify-between gap-3 hover:bg-money-danger-soft/40 transition cursor-pointer"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="h-8 w-8 rounded-lg bg-money-danger-soft dark:bg-money-danger/20 text-money-danger-ink flex items-center justify-center shrink-0">
                      <AlertTriangle className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-money-danger-ink">
                        {overspentList.length} Overspent Categor{overspentList.length === 1 ? 'y' : 'ies'}
                      </div>
                      <div className="text-[11px] text-money-muted dark:text-slate-400 truncate">
                        {overspentList.map((o) => `${o.name} (${formatCurrency(o.available)})`).join(', ')}
                      </div>
                    </div>
                  </div>
                  <ArrowRight className="w-4 h-4 text-money-danger-ink shrink-0" />
                </button>
              )}

              {hasUncategorized && budget && (
                <button
                  type="button"
                  onClick={onOpenActivity}
                  className="money-card p-3.5 rounded-2xl bg-money-paper border border-money-caution/25 border-l-4 border-l-amber-400 text-left flex items-center justify-between gap-3 hover:bg-money-caution-soft/40 transition cursor-pointer"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="h-8 w-8 rounded-lg bg-money-caution-soft dark:bg-money-caution/20 text-money-caution-ink flex items-center justify-center shrink-0">
                      <AlertTriangle className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                        {budget.uncategorized.count} Needs Category
                      </div>
                      <div className="text-[11px] text-money-muted dark:text-slate-400">
                        {formatCurrency(budget.uncategorized.amount)} uncategorized this month
                      </div>
                    </div>
                  </div>
                  <ArrowRight className="w-4 h-4 text-money-caution-ink shrink-0" />
                </button>
              )}

              {hasUnderfunded && (
                <div className="money-card p-3.5 rounded-2xl bg-money-paper border border-money-caution/25 border-l-4 border-l-amber-400 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="h-8 w-8 rounded-lg bg-money-caution-soft dark:bg-money-caution/20 text-money-caution-ink flex items-center justify-center shrink-0">
                      <Target className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                        Underfunded Targets
                      </div>
                      <div className="text-[11px] text-money-muted tabular-nums">
                        {formatCurrency(totalUnderfunded)} needed for monthly goals
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleFundUnderfunded}
                    disabled={fundingUnderfunded}
                    className="min-h-8 px-2.5 py-1.5 rounded-lg bg-money-caution-soft dark:bg-money-caution/20 text-money-caution-ink text-xs font-bold flex items-center gap-1 shrink-0 hover:brightness-95 cursor-pointer"
                  >
                    <Sparkles className="w-3 h-3" />
                    {fundingUnderfunded ? 'Funding...' : 'Fund All'}
                  </button>
                </div>
              )}

              {hasDueScheduled && (
                <button
                  type="button"
                  onClick={onOpenScheduled || onOpenActivity}
                  className="money-card p-3.5 rounded-2xl bg-money-paper border border-money-focus/25 border-l-4 border-l-money-focus text-left flex items-center justify-between gap-3 hover:bg-money-accent-soft/40 transition cursor-pointer"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="h-8 w-8 rounded-lg bg-money-accent-soft dark:bg-money-primary/20 text-money-accent flex items-center justify-center shrink-0">
                      <CalendarClock className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                        {dueScheduled.length} Recurring Bill{dueScheduled.length === 1 ? '' : 's'} Due
                      </div>
                      <div className="text-[11px] text-money-muted truncate">
                        Review scheduled transactions
                      </div>
                    </div>
                  </div>
                  <ArrowRight className="w-4 h-4 text-money-accent shrink-0" />
                </button>
              )}
            </div>
          </section>
        )}

        {/* Two Independent Balanced Columns on iPad & Desktop, Priority-Ordered Stack on Mobile */}
        <div className="money-home-main grid grid-cols-1 gap-4 min-[700px]:grid-cols-2 min-[700px]:items-start lg:gap-5">
          <div className="contents min-[700px]:flex min-[700px]:flex-col gap-4 lg:gap-5">
            <div className="order-1 min-[700px]:order-none">{recentActivitySection}</div>
            <div className="order-4 min-[700px]:order-none">{accountsSection}</div>
          </div>

          <div className="contents min-[700px]:flex min-[700px]:flex-col gap-4 lg:gap-5">
            <div className="order-2 min-[700px]:order-none">{upcomingSection}</div>
            <div className="order-3 min-[700px]:order-none">{budgetSnapshotSection}</div>
          </div>
        </div>

        {!tabletWorkspace && balanceSummary}
      </div>
    </div>
  );
}
