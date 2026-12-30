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
  ArrowLeftRight,
  ArrowDownLeft,
  Lock,
  Sparkles,
  Receipt,
} from 'lucide-react';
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
  onOpenScheduled?: () => void;
  onOpenReflect: () => void;
  onAddScheduled?: () => void;
  onEditScheduled?: (item: ScheduledTransaction) => void;
}

const GROUP_DOT_COLORS = [
  '#3B5EDA',
  '#1EA85C',
  '#F59E0B',
  '#8B5CF6',
  '#EC4899',
  '#0EA5E9',
  '#14B8A6',
  '#F97316',
];

function getAccountIcon(type: Account['type']) {
  switch (type) {
    case 'checking':
      return <Landmark className="w-3.5 h-3.5 text-[#3B5EDA]" />;
    case 'savings':
      return <PiggyBank className="w-3.5 h-3.5 text-emerald-500" />;
    case 'credit':
      return <CreditCard className="w-3.5 h-3.5 text-violet-500" />;
    case 'cash':
      return <Banknote className="w-3.5 h-3.5 text-teal-500" />;
    case 'investment':
      return <TrendingUp className="w-3.5 h-3.5 text-sky-500" />;
    case 'loan':
      return <Home className="w-3.5 h-3.5 text-rose-500" />;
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
  onOpenScheduled,
  onOpenReflect,
  onAddScheduled,
  onEditScheduled,
}: DashboardPageProps) {
  const { user } = useAuth();
  const { showToast } = useUndo();

  const currentMonth = getCurrentMonth();
  const [budget, setBudget] = useState<MonthlyBudgetResponse | null>(null);
  const [recentTx, setRecentTx] = useState<Transaction[]>([]);
  const [loading, setLoading] = useState(true);
  const [busySchedId, setBusySchedId] = useState<number | null>(null);
  const [fundingUnderfunded, setFundingUnderfunded] = useState(false);

  const loadDashboard = useCallback(async () => {
    try {
      const [bRes, txRes] = await Promise.all([
        api.get<MonthlyBudgetResponse>(`/api/budget?month=${currentMonth}`),
        api.get<{ transactions: Transaction[] }>('/api/transactions?limit=8'),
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

  // Consistent group color map matching BudgetPage & TransactionTable
  const groupColorByName = useMemo(() => {
    const m = new Map<string, string>();
    budget?.groups.forEach((g, idx) => {
      m.set(g.name, GROUP_DOT_COLORS[idx % GROUP_DOT_COLORS.length]);
    });
    return m;
  }, [budget]);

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
    budget.groups.forEach((g, gIdx) => {
      const dotColor = GROUP_DOT_COLORS[gIdx % GROUP_DOT_COLORS.length];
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

  return (
    <div className="min-h-full bg-[#F7F8FA] dark:bg-[#111520] px-4 py-4 sm:px-5 md:px-6 md:py-6">
      <div className="max-w-5xl mx-auto space-y-4 sm:space-y-5">
        {/* Elevated Hero Card with Monthly Spending Pace */}
        <div className="rounded-2xl bg-gradient-to-br from-[#1E2952] via-[#25346B] to-[#3B5EDA] text-white p-5 sm:p-6 shadow-md">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 text-xs font-semibold text-indigo-200/85">
                <span className="px-2 py-0.5 rounded-full bg-white/12 text-white text-[11px] font-bold">
                  {formatMonthLabel(currentMonth)}
                </span>
                <span>Welcome back, {user?.display_name}</span>
              </div>

              <div className="mt-3 flex items-baseline gap-3 flex-wrap">
                <span className="text-3xl sm:text-4xl font-extrabold tabular-nums tracking-tight leading-none">
                  {budget ? formatCurrency(leftToBudget) : '—'}
                </span>
                <span
                  className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase tracking-wide ${
                    leftToBudget > 0
                      ? 'bg-emerald-400/20 text-emerald-200'
                      : leftToBudget < 0
                        ? 'bg-rose-400/25 text-rose-200'
                        : 'bg-white/15 text-indigo-100'
                  }`}
                >
                  {leftToBudget > 0
                    ? 'Ready to Assign'
                    : leftToBudget < 0
                      ? 'Overbudgeted'
                      : 'All Assigned'}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={onQuickAdd}
                className="px-3.5 py-2 rounded-xl bg-white text-[#1E2952] hover:bg-indigo-50 text-xs font-bold flex items-center gap-1.5 shadow-sm transition cursor-pointer"
              >
                <Plus className="w-4 h-4 stroke-[2.5]" />
                Add Transaction
              </button>
              <button
                onClick={onOpenBudget}
                className="px-3.5 py-2 rounded-xl bg-white/14 hover:bg-white/24 text-white text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
              >
                <Wallet className="w-3.5 h-3.5" />
                Budget
              </button>
            </div>
          </div>

          {/* Monthly Budget Spending Pace Bar */}
          {budget && totalBudgeted > 0 && (
            <div className="mt-4 pt-3.5 border-t border-white/12">
              <div className="flex items-center justify-between text-[11px] text-indigo-100/90 mb-1.5">
                <span className="font-medium">
                  Monthly Budget Pace · <strong className="tabular-nums">{Math.round(spentPacePct)}%</strong> spent
                </span>
                <span className="tabular-nums text-indigo-200">
                  {formatCurrency(totalSpent)} of {formatCurrency(totalBudgeted)}
                </span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-white/15 overflow-hidden">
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
            </div>
          )}

          {/* Compact 4-KPI Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-3 mt-4 pt-3.5 border-t border-white/12">
            <button
              onClick={onOpenBudget}
              className="text-left p-2 -m-1 rounded-xl hover:bg-white/8 transition cursor-pointer"
            >
              <div className="text-[10px] uppercase tracking-wider text-indigo-200/80 font-bold">
                Spent This Month
              </div>
              <div className="text-base sm:text-lg font-bold tabular-nums mt-0.5">
                {budget ? formatCurrency(totalSpent) : '—'}
              </div>
            </button>

            <button
              onClick={() => onSelectAccount(null)}
              className="text-left p-2 -m-1 rounded-xl hover:bg-white/8 transition cursor-pointer"
            >
              <div className="text-[10px] uppercase tracking-wider text-indigo-200/80 font-bold">
                Cash & Savings
              </div>
              <div className="text-base sm:text-lg font-bold tabular-nums mt-0.5">
                {formatCurrency(cashOnHand)}
              </div>
            </button>

            <button
              onClick={() => onSelectAccount(null)}
              className="text-left p-2 -m-1 rounded-xl hover:bg-white/8 transition cursor-pointer"
            >
              <div className="text-[10px] uppercase tracking-wider text-indigo-200/80 font-bold">
                Credit Debt
              </div>
              <div
                className={`text-base sm:text-lg font-bold tabular-nums mt-0.5 ${
                  creditDebt > 0 ? 'text-rose-200' : 'text-emerald-200'
                }`}
              >
                {formatCurrency(creditDebt)}
              </div>
            </button>

            <button
              onClick={onOpenReflect}
              className="text-left p-2 -m-1 rounded-xl hover:bg-white/8 transition cursor-pointer"
            >
              <div className="text-[10px] uppercase tracking-wider text-indigo-200/80 font-bold flex items-center gap-1">
                Net Worth <TrendingUp className="w-3 h-3" />
              </div>
              <div
                className={`text-base sm:text-lg font-bold tabular-nums mt-0.5 ${
                  netWorth < 0 ? 'text-rose-200' : 'text-emerald-200'
                }`}
              >
                {formatCurrency(netWorth)}
              </div>
            </button>
          </div>
        </div>

        {/* Action Needed Alerts (only shown when relevant) */}
        {(overspentList.length > 0 ||
          (budget && budget.uncategorized.count > 0) ||
          dueScheduled.length > 0 ||
          totalUnderfunded > 0) && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {overspentList.length > 0 && (
              <button
                onClick={onOpenBudget}
                className="p-3.5 rounded-xl bg-white dark:bg-[#161B26] border border-red-200 dark:border-red-500/35 border-l-4 border-l-[#E11D48] text-left flex items-center justify-between gap-3 hover:bg-red-50/40 dark:hover:bg-red-500/10 transition cursor-pointer shadow-2xs"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="h-8 w-8 rounded-lg bg-[#FDE2E2] dark:bg-red-500/20 text-[#B91C1C] dark:text-red-300 flex items-center justify-center shrink-0">
                    <AlertTriangle className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-[#991B1B] dark:text-red-300">
                      {overspentList.length} Overspent Categor{overspentList.length === 1 ? 'y' : 'ies'}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {overspentList.map((o) => `${o.name} (${formatCurrency(o.available)})`).join(', ')}
                    </div>
                  </div>
                </div>
                <ArrowRight className="w-4 h-4 text-[#B91C1C] dark:text-red-400 shrink-0" />
              </button>
            )}

            {budget && budget.uncategorized.count > 0 && (
              <button
                onClick={onOpenActivity}
                className="p-3.5 rounded-xl bg-white dark:bg-[#161B26] border border-amber-200 dark:border-amber-500/35 border-l-4 border-l-amber-400 text-left flex items-center justify-between gap-3 hover:bg-amber-50/40 dark:hover:bg-amber-500/10 transition cursor-pointer shadow-2xs"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="h-8 w-8 rounded-lg bg-[#FEF0C7] dark:bg-amber-500/20 text-[#9A5B04] dark:text-amber-300 flex items-center justify-center shrink-0">
                    <AlertTriangle className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                      {budget.uncategorized.count} Needs Category
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      {formatCurrency(budget.uncategorized.amount)} uncategorized this month
                    </div>
                  </div>
                </div>
                <ArrowRight className="w-4 h-4 text-amber-600 dark:text-amber-300 shrink-0" />
              </button>
            )}

            {totalUnderfunded > 0 && (
              <div className="p-3.5 rounded-xl bg-white dark:bg-[#161B26] border border-amber-200 dark:border-amber-500/35 border-l-4 border-l-amber-400 flex items-center justify-between gap-3 shadow-2xs">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="h-8 w-8 rounded-lg bg-[#FEF0C7] dark:bg-amber-500/20 text-[#9A5B04] dark:text-amber-300 flex items-center justify-center shrink-0">
                    <Target className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                      Underfunded Targets
                    </div>
                    <div className="text-[11px] text-slate-500 tabular-nums">
                      {formatCurrency(totalUnderfunded)} needed for monthly goals
                    </div>
                  </div>
                </div>
                <button
                  onClick={handleFundUnderfunded}
                  disabled={fundingUnderfunded}
                  className="px-2.5 py-1.5 rounded-lg bg-[#FEF0C7] dark:bg-amber-500/20 text-[#9A5B04] dark:text-amber-300 text-xs font-bold flex items-center gap-1 shrink-0 hover:brightness-95 cursor-pointer"
                >
                  <Sparkles className="w-3 h-3" />
                  {fundingUnderfunded ? 'Funding...' : 'Fund All'}
                </button>
              </div>
            )}

            {dueScheduled.length > 0 && (
              <button
                onClick={onOpenActivity}
                className="p-3.5 rounded-xl bg-white dark:bg-[#161B26] border border-indigo-200 dark:border-indigo-500/35 border-l-4 border-l-[#3B5EDA] text-left flex items-center justify-between gap-3 hover:bg-indigo-50/40 dark:hover:bg-indigo-500/10 transition cursor-pointer shadow-2xs"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="h-8 w-8 rounded-lg bg-[#EEF2FF] dark:bg-indigo-500/20 text-[#3B5EDA] dark:text-[#8CA4FF] flex items-center justify-center shrink-0">
                    <CalendarClock className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                      {dueScheduled.length} Recurring Bill{dueScheduled.length === 1 ? '' : 's'} Due
                    </div>
                    <div className="text-[11px] text-slate-500 truncate">
                      Approve below or in All Accounts
                    </div>
                  </div>
                </div>
                <ArrowRight className="w-4 h-4 text-[#3B5EDA] dark:text-[#8CA4FF] shrink-0" />
              </button>
            )}
          </div>
        )}

        {/* Main 2-Column Responsive Dashboard Grid (1-col iPhone, 2-col iPad/Desktop) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-5">
          {/* Budget Snapshot */}
          <section className="rounded-2xl bg-white dark:bg-[#161B26] border border-slate-200/90 dark:border-slate-800 overflow-hidden shadow-2xs">
            <div className="px-4 py-3 bg-[#F4F6FA] dark:bg-[#1A2030] border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                <Wallet className="w-3.5 h-3.5 text-[#3B5EDA]" />
                Budget Snapshot
              </div>
              <button
                onClick={onOpenBudget}
                className="text-xs font-semibold text-[#3B5EDA] dark:text-[#8CA4FF] hover:underline flex items-center gap-0.5 cursor-pointer"
              >
                Full Budget <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {loading && !budget ? (
              <div className="p-6 text-center text-xs text-slate-400">Loading budget...</div>
            ) : spotlightItems.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-400">
                No budget activity yet this month.{' '}
                <button onClick={onOpenBudget} className="text-[#3B5EDA] font-semibold underline cursor-pointer">
                  Assign your budget
                </button>
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {spotlightItems.map((item) => {
                  const spent = item.activity < 0 ? Math.abs(item.activity) : 0;
                  const pool = Math.max(item.budgeted, item.available + spent);
                  const spentPct = pool > 0 ? Math.min(100, (spent / pool) * 100) : 0;
                  const remainingPct = Math.max(0, 100 - spentPct);
                  const over = item.available < 0;
                  const under = !over && item.underfunded > 0;
                  const warn = !over && !under && pool > 0 && spentPct >= 85;
                  return (
                    <button
                      key={item.key}
                      onClick={onOpenBudget}
                      className="w-full px-4 py-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/40 transition cursor-pointer"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-slate-800 dark:text-slate-100 truncate flex items-center gap-1.5">
                            <span
                              className="h-2 w-2 rounded-full shrink-0"
                              style={{ backgroundColor: item.dotColor }}
                            />
                            <span className="truncate">{item.name}</span>
                          </div>
                          <div className="text-[11px] text-slate-400 truncate pl-3.5">
                            {item.groupName} · Spent {formatCurrency(spent)} of {formatCurrency(item.budgeted)}
                          </div>
                        </div>
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-xs font-bold tabular-nums shrink-0 ${
                            over
                              ? 'bg-[#FDE2E2] text-[#B91C1C] dark:bg-red-500/25 dark:text-red-300'
                              : under || warn
                                ? 'bg-[#FEF0C7] text-[#9A5B04] dark:bg-amber-500/25 dark:text-amber-300'
                                : item.available > 0
                                  ? 'bg-[#D7F5E3] text-[#116A36] dark:bg-emerald-500/20 dark:text-emerald-300'
                                  : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
                          }`}
                        >
                          {formatCurrency(item.available)}
                        </span>
                      </div>
                      <div className="h-[4px] w-full rounded-full bg-slate-200/80 dark:bg-slate-800 overflow-hidden mt-2 flex">
                        {over ? (
                          <div className="h-full w-full bg-[#E11D48]" />
                        ) : under ? (
                          <div
                            className="h-full bg-amber-400"
                            style={{
                              width: `${item.targetAmount > 0 ? Math.min(100, (item.budgeted / item.targetAmount) * 100) : 0}%`,
                            }}
                          />
                        ) : (
                          <>
                            {spentPct > 0 && (
                              <div
                                className={`h-full ynab-bar-spent ${warn ? 'bg-amber-400/70' : 'bg-emerald-400/65'}`}
                                style={{ width: `${spentPct}%` }}
                              />
                            )}
                            {remainingPct > 0 && (
                              <div
                                className={`h-full ${warn ? 'bg-amber-500' : 'bg-[#1EA85C]'}`}
                                style={{ width: `${remainingPct}%` }}
                              />
                            )}
                          </>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          {/* Accounts at a Glance */}
          <section className="rounded-2xl bg-white dark:bg-[#161B26] border border-slate-200/90 dark:border-slate-800 overflow-hidden shadow-2xs">
            <div className="px-4 py-3 bg-[#F4F6FA] dark:bg-[#1A2030] border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                <Landmark className="w-3.5 h-3.5 text-[#3B5EDA]" />
                Accounts
              </div>
              <button
                onClick={() => onSelectAccount(null)}
                className="text-xs font-semibold text-[#3B5EDA] dark:text-[#8CA4FF] hover:underline flex items-center gap-0.5 cursor-pointer"
              >
                All Accounts <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {accountsByType.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-400">
                No accounts yet. Open Accounts to add your first checking or credit card account.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {accountsByType.map((section) => (
                  <div key={section.type}>
                    <div className="px-4 py-1.5 bg-slate-50/90 dark:bg-slate-900/40 flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      <span className="flex items-center gap-1.5">
                        {getAccountIcon(section.type)}
                        {section.label}
                      </span>
                      <span className="tabular-nums text-slate-500 dark:text-slate-400">
                        {formatCurrency(section.items.reduce((s, a) => s + a.balance, 0))}
                      </span>
                    </div>
                    {section.items.map((acc) => (
                      <button
                        key={acc.id}
                        onClick={() => onSelectAccount(acc.id)}
                        className="w-full px-4 py-2.5 flex items-center justify-between gap-2 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition cursor-pointer text-left"
                      >
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-slate-800 dark:text-slate-100 truncate">
                            {acc.name}
                          </div>
                          {acc.uncleared_balance !== 0 && (
                            <div className="text-[11px] text-slate-400 tabular-nums">
                              {formatCurrency(acc.uncleared_balance)} uncleared
                            </div>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <span
                            className={`text-sm font-bold tabular-nums ${
                              acc.balance < 0 ? 'text-[#B91C1C] dark:text-red-400' : ''
                            }`}
                          >
                            {formatCurrency(acc.balance)}
                          </span>
                          <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                        </div>
                      </button>
                    ))}
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Upcoming / Due Scheduled Bills & Paychecks */}
          <section className="rounded-2xl bg-white dark:bg-[#161B26] border border-slate-200/90 dark:border-slate-800 overflow-hidden shadow-2xs">
            <div className="px-4 py-3 bg-[#F4F6FA] dark:bg-[#1A2030] border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                <CalendarClock className="w-3.5 h-3.5 text-[#3B5EDA]" />
                Upcoming Bills & Paychecks
              </div>
              <div className="flex items-center gap-2">
                {onAddScheduled && (
                  <button
                    onClick={onAddScheduled}
                    className="px-2 py-0.5 rounded-md bg-[#EEF2FF] dark:bg-indigo-500/20 text-[#3B5EDA] dark:text-[#8CA4FF] text-[11px] font-bold flex items-center gap-0.5 hover:brightness-95 transition cursor-pointer"
                  >
                    <Plus className="w-3 h-3" /> Add
                  </button>
                )}
                <button
                  onClick={onOpenScheduled || onOpenActivity}
                  className="text-xs font-semibold text-[#3B5EDA] dark:text-[#8CA4FF] hover:underline flex items-center gap-0.5 cursor-pointer"
                >
                  All <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
            {upcomingBills.length === 0 ? (
              <div className="p-6 text-center space-y-2.5">
                <div className="text-xs text-slate-400">
                  No scheduled bills or paychecks yet.
                </div>
                {onAddScheduled && (
                  <button
                    onClick={onAddScheduled}
                    className="px-3 py-1.5 rounded-lg bg-[#EEF2FF] dark:bg-indigo-500/20 text-[#3B5EDA] dark:text-[#8CA4FF] text-xs font-bold inline-flex items-center gap-1 hover:brightness-95 transition cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" /> Schedule a Bill or Paycheck
                  </button>
                )}
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {upcomingBills.map((item) => {
                  const isPaycheck = item.is_income === 1 || (!item.transfer_account_id && item.amount > 0);
                  return (
                    <div
                      key={item.id}
                      onClick={() => onEditScheduled?.(item)}
                      className={`px-4 py-2.5 flex items-center justify-between gap-2 transition ${
                        onEditScheduled ? 'cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40' : ''
                      } ${item.is_due ? 'bg-[#FEF3C7]/45 dark:bg-amber-500/10' : ''}`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className={`h-7 w-7 rounded-full flex items-center justify-center shrink-0 ${
                            isPaycheck
                              ? 'bg-[#D7F5E3] dark:bg-emerald-500/20 text-[#116A36] dark:text-emerald-300'
                              : 'bg-[#EEF2FF] dark:bg-indigo-500/20 text-[#3B5EDA] dark:text-[#8CA4FF]'
                          }`}
                        >
                          {isPaycheck ? (
                            <ArrowDownLeft className="w-3.5 h-3.5" />
                          ) : (
                            <CalendarClock className="w-3.5 h-3.5" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="text-sm font-semibold truncate">
                              {item.payee ||
                                (item.transfer_account_name
                                  ? `Transfer: ${item.transfer_account_name}`
                                  : isPaycheck
                                    ? 'Paycheck'
                                    : 'Scheduled')}
                            </span>
                            <span
                              className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase shrink-0 ${
                                item.is_due
                                  ? 'bg-[#FEF0C7] text-[#9A5B04] dark:bg-amber-500/25 dark:text-amber-300'
                                  : 'bg-slate-100 dark:bg-slate-800 text-slate-500'
                              }`}
                            >
                              {item.is_due ? 'Due' : formatDateShort(item.next_date)}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-500 truncate">
                            {item.account_name} · {formatFrequency(item.frequency, true)}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <span
                          className={`text-xs font-bold tabular-nums ${
                            item.amount > 0 ? 'text-[#116A36] dark:text-emerald-400' : ''
                          }`}
                        >
                          {item.amount > 0
                            ? `+${formatCurrency(item.amount)}`
                            : `−${formatCurrency(Math.abs(item.amount))}`}
                        </span>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            handleApproveScheduled(item);
                          }}
                          disabled={busySchedId === item.id}
                          className={`px-2 py-1 rounded-md text-[11px] font-bold flex items-center gap-1 cursor-pointer ${
                            item.is_due
                              ? 'bg-[#1EA85C] hover:bg-[#178F4D] text-white'
                              : 'bg-[#EEF2FF] dark:bg-indigo-500/20 text-[#3B5EDA] dark:text-[#8CA4FF]'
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

          {/* Recent Activity (with matching Payee Avatars & Color Dots) */}
          <section className="rounded-2xl bg-white dark:bg-[#161B26] border border-slate-200/90 dark:border-slate-800 overflow-hidden shadow-2xs">
            <div className="px-4 py-3 bg-[#F4F6FA] dark:bg-[#1A2030] border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                <Receipt className="w-3.5 h-3.5 text-[#3B5EDA]" />
                Recent Activity
              </div>
              <button
                onClick={onOpenActivity}
                className="text-xs font-semibold text-[#3B5EDA] dark:text-[#8CA4FF] hover:underline flex items-center gap-0.5 cursor-pointer"
              >
                See All <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {recentTx.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-400">
                No transactions yet. Tap <strong>Add Transaction</strong> to record your first one.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {recentTx.map((tx) => {
                  const title =
                    tx.payee ||
                    (tx.transfer_account_name
                      ? `Transfer: ${tx.transfer_account_name}`
                      : 'Untitled');
                  const initial = (title.trim()[0] || '?').toUpperCase();
                  const dotColor = tx.group_name ? groupColorByName.get(tx.group_name) : undefined;

                  return (
                    <div
                      key={tx.id}
                      onClick={() => onEditTransaction(tx)}
                      className="px-4 py-2.5 flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition cursor-pointer"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        {tx.transfer_account_id ? (
                          <div className="h-8 w-8 rounded-full bg-slate-100 dark:bg-slate-800 text-[#3B5EDA] dark:text-[#8CA4FF] flex items-center justify-center shrink-0">
                            <ArrowLeftRight className="w-3.5 h-3.5" />
                          </div>
                        ) : tx.is_income || tx.amount > 0 ? (
                          <div className="h-8 w-8 rounded-full bg-[#D7F5E3] dark:bg-emerald-500/20 text-[#116A36] dark:text-emerald-300 flex items-center justify-center shrink-0">
                            <ArrowDownLeft className="w-3.5 h-3.5" />
                          </div>
                        ) : (
                          <div
                            className="h-8 w-8 rounded-full flex items-center justify-center text-xs font-extrabold text-white shrink-0"
                            style={{ backgroundColor: dotColor || '#475569' }}
                          >
                            {initial}
                          </div>
                        )}

                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                            {title}
                          </div>
                          <div className="text-[11px] text-slate-500 truncate flex items-center gap-1.5">
                            <span>{formatDateShort(tx.date)}</span>
                            <span>·</span>
                            <span className="truncate">{tx.account_name}</span>
                            <span>·</span>
                            <span
                              className={
                                !tx.category_name &&
                                !tx.is_income &&
                                !tx.is_split &&
                                !tx.transfer_account_id &&
                                tx.payee !== 'Starting Balance' &&
                                tx.payee !== 'Reconciliation Balance Adjustment'
                                  ? 'font-semibold text-[#9A5B04] dark:text-amber-300'
                                  : ''
                              }
                            >
                              {tx.is_split
                                ? `Split (${tx.splits.length})`
                                : tx.is_income
                                  ? 'Income'
                                  : tx.transfer_account_id
                                    ? 'Transfer'
                                    : tx.payee === 'Starting Balance'
                                      ? 'Opening Balance'
                                      : tx.category_name || 'Needs Category'}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2.5 shrink-0">
                        <span
                          className={`text-sm font-bold tabular-nums ${
                            tx.amount > 0 ? 'text-[#116A36] dark:text-emerald-400' : ''
                          }`}
                        >
                          {formatCurrency(tx.amount, { showSign: tx.amount > 0 })}
                        </span>
                        {tx.status === 'reconciled' ? (
                          <span className="inline-flex items-center justify-center h-5 w-5 rounded-full bg-[#1EA85C]/15 text-[#148044] dark:text-emerald-400">
                            <Lock className="w-3 h-3" />
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={(e) => handleToggleCleared(e, tx)}
                            className={`inline-flex items-center justify-center h-5 w-5 rounded-full text-[10px] font-extrabold cursor-pointer ${
                              tx.status === 'cleared'
                                ? 'bg-[#1EA85C] text-white'
                                : 'border border-slate-300 dark:border-slate-600 text-slate-400'
                            }`}
                          >
                            C
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
