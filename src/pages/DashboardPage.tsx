import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Plus,
  Wallet,
  Landmark,
  AlertTriangle,
  CalendarClock,
  Check,
  ChevronRight,
  Target,
  TrendingUp,
  ArrowRight,
  Lock,
  Sparkles,
  PieChart,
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
  onOpenReflect: () => void;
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
  onOpenReflect,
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
        showToast(`Funded ${res.updated_count} underfunded target${res.updated_count === 1 ? '' : 's'}`, async () => {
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
        });
      }
    } finally {
      setFundingUnderfunded(false);
    }
  };

  // Key budget spotlight items (overspent first, then underfunded, then highest activity)
  const { overspentList, spotlightItems } = useMemo(() => {
    if (!budget) return { overspentList: [], spotlightItems: [] };

    type Item = {
      key: string;
      name: string;
      groupName: string;
      budgeted: number;
      activity: number;
      available: number;
      underfunded: number;
      targetAmount: number;
    };

    const all: Item[] = [];
    for (const g of budget.groups) {
      if (g.budget_mode === 'group') {
        all.push({
          key: `group:${g.id}`,
          name: g.name,
          groupName: 'Group Pool',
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
            budgeted: c.budgeted,
            activity: c.activity,
            available: c.available,
            underfunded: c.underfunded,
            targetAmount: c.target_amount,
          });
        }
      }
    }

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
  const totalSpent = budget ? Math.abs(Math.min(0, budget.summary.total_activity)) : 0;

  return (
    <div className="min-h-full bg-[#F7F8FA] dark:bg-[#111520] px-4 py-4 md:px-6 md:py-6">
      <div className="max-w-5xl mx-auto space-y-5">
        {/* Top Hero Card */}
        <div className="rounded-2xl bg-gradient-to-br from-[#1E2952] via-[#26356A] to-[#3B5EDA] text-white p-5 md:p-6 shadow-md">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="text-xs font-semibold uppercase tracking-wider text-indigo-200/80">
                {formatMonthLabel(currentMonth)} · Welcome back, {user?.display_name}
              </div>
              <div className="mt-2 flex items-baseline gap-3 flex-wrap">
                <span className="text-3xl md:text-4xl font-extrabold tabular-nums tracking-tight">
                  {budget ? formatCurrency(leftToBudget) : '—'}
                </span>
                <span
                  className={`px-2.5 py-0.5 rounded-full text-xs font-bold ${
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
                      : 'All Money Assigned'}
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
                className="px-3.5 py-2 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
              >
                <Wallet className="w-3.5 h-3.5" />
                Budget
              </button>
            </div>
          </div>

          {/* Compact KPI Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-5 pt-4 border-t border-white/15">
            <button onClick={onOpenBudget} className="text-left group cursor-pointer">
              <div className="text-[11px] text-indigo-200/80 font-medium">Spent This Month</div>
              <div className="text-base md:text-lg font-bold tabular-nums mt-0.5 group-hover:underline">
                {budget ? formatCurrency(totalSpent) : '—'}
              </div>
            </button>
            <button onClick={() => onSelectAccount(null)} className="text-left group cursor-pointer">
              <div className="text-[11px] text-indigo-200/80 font-medium">Cash & Savings</div>
              <div className="text-base md:text-lg font-bold tabular-nums mt-0.5 group-hover:underline">
                {formatCurrency(cashOnHand)}
              </div>
            </button>
            <button onClick={() => onSelectAccount(null)} className="text-left group cursor-pointer">
              <div className="text-[11px] text-indigo-200/80 font-medium">Credit Card Debt</div>
              <div
                className={`text-base md:text-lg font-bold tabular-nums mt-0.5 group-hover:underline ${
                  creditDebt > 0 ? 'text-rose-200' : 'text-emerald-200'
                }`}
              >
                {formatCurrency(creditDebt)}
              </div>
            </button>
            <button onClick={onOpenReflect} className="text-left group cursor-pointer">
              <div className="text-[11px] text-indigo-200/80 font-medium flex items-center gap-1">
                Net Worth <TrendingUp className="w-3 h-3" />
              </div>
              <div className="text-base md:text-lg font-bold tabular-nums mt-0.5 text-emerald-200 group-hover:underline">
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
                className="p-3.5 rounded-xl bg-[#FDE2E2]/80 dark:bg-red-500/15 border border-red-200 dark:border-red-500/30 text-left flex items-center justify-between gap-3 hover:brightness-95 transition cursor-pointer"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <AlertTriangle className="w-4 h-4 text-[#B91C1C] dark:text-red-400 shrink-0" />
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-[#991B1B] dark:text-red-300">
                      {overspentList.length} Overspent Categor{overspentList.length === 1 ? 'y' : 'ies'}
                    </div>
                    <div className="text-[11px] text-red-700/80 dark:text-red-300/80 truncate">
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
                className="p-3.5 rounded-xl bg-[#FEF3C7] dark:bg-amber-500/15 border border-amber-300/70 dark:border-amber-500/30 text-left flex items-center justify-between gap-3 hover:brightness-95 transition cursor-pointer"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <AlertTriangle className="w-4 h-4 text-[#9A5B04] dark:text-amber-300 shrink-0" />
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-[#9A5B04] dark:text-amber-300">
                      {budget.uncategorized.count} Uncategorized Transaction
                      {budget.uncategorized.count === 1 ? '' : 's'}
                    </div>
                    <div className="text-[11px] text-amber-800/80 dark:text-amber-300/80">
                      {formatCurrency(budget.uncategorized.amount)} needs a category this month
                    </div>
                  </div>
                </div>
                <ArrowRight className="w-4 h-4 text-[#9A5B04] dark:text-amber-300 shrink-0" />
              </button>
            )}

            {totalUnderfunded > 0 && (
              <div className="p-3.5 rounded-xl bg-white dark:bg-[#161B26] border border-amber-200 dark:border-amber-500/30 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <Target className="w-4 h-4 text-amber-500 shrink-0" />
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-slate-800 dark:text-slate-100">
                      Underfunded Targets
                    </div>
                    <div className="text-[11px] text-slate-500 tabular-nums">
                      {formatCurrency(totalUnderfunded)} needed to meet monthly goals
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
                className="p-3.5 rounded-xl bg-[#EEF2FF] dark:bg-indigo-500/15 border border-indigo-200 dark:border-indigo-500/30 text-left flex items-center justify-between gap-3 hover:brightness-95 transition cursor-pointer"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <CalendarClock className="w-4 h-4 text-[#3B5EDA] dark:text-[#8CA4FF] shrink-0" />
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-[#1E2952] dark:text-indigo-200">
                      {dueScheduled.length} Recurring Bill{dueScheduled.length === 1 ? '' : 's'} Due
                    </div>
                    <div className="text-[11px] text-indigo-700/80 dark:text-indigo-300/80 truncate">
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
          <section className="rounded-2xl bg-white dark:bg-[#161B26] border border-slate-200 dark:border-slate-800 overflow-hidden shadow-2xs">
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
                  const over = item.available < 0;
                  const under = !over && item.underfunded > 0;
                  return (
                    <button
                      key={item.key}
                      onClick={onOpenBudget}
                      className="w-full px-4 py-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/40 transition cursor-pointer"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-slate-800 dark:text-slate-100 truncate">
                            {item.name}
                          </div>
                          <div className="text-[11px] text-slate-400 truncate">
                            {item.groupName} · Spent {formatCurrency(spent)} of {formatCurrency(item.budgeted)}
                          </div>
                        </div>
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-xs font-bold tabular-nums shrink-0 ${
                            over
                              ? 'bg-[#FDE2E2] text-[#B91C1C] dark:bg-red-500/25 dark:text-red-300'
                              : under
                                ? 'bg-[#FEF0C7] text-[#9A5B04] dark:bg-amber-500/25 dark:text-amber-300'
                                : item.available > 0
                                  ? 'bg-[#D7F5E3] text-[#116A36] dark:bg-emerald-500/20 dark:text-emerald-300'
                                  : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
                          }`}
                        >
                          {formatCurrency(item.available)}
                        </span>
                      </div>
                      <div className="h-[4px] w-full rounded-full bg-slate-200/80 dark:bg-slate-800 overflow-hidden mt-2">
                        <div
                          className={`h-full rounded-full ${
                            over ? 'bg-[#E11D48]' : under ? 'bg-amber-400' : 'bg-[#1EA85C]'
                          }`}
                          style={{ width: `${over ? 100 : Math.max(8, 100 - spentPct)}%` }}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          {/* Accounts at a Glance */}
          <section className="rounded-2xl bg-white dark:bg-[#161B26] border border-slate-200 dark:border-slate-800 overflow-hidden shadow-2xs">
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
                    <div className="px-4 py-1.5 bg-slate-50/80 dark:bg-slate-900/40 flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      <span>{section.label}</span>
                      <span className="tabular-nums">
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

          {/* Upcoming / Due Scheduled Bills */}
          {upcomingBills.length > 0 && (
            <section className="rounded-2xl bg-white dark:bg-[#161B26] border border-slate-200 dark:border-slate-800 overflow-hidden shadow-2xs">
              <div className="px-4 py-3 bg-[#F4F6FA] dark:bg-[#1A2030] border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between">
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                  <CalendarClock className="w-3.5 h-3.5 text-[#3B5EDA]" />
                  Upcoming & Due Bills
                </div>
                <button
                  onClick={onOpenActivity}
                  className="text-xs font-semibold text-[#3B5EDA] dark:text-[#8CA4FF] hover:underline flex items-center gap-0.5 cursor-pointer"
                >
                  Manage <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {upcomingBills.map((item) => (
                  <div
                    key={item.id}
                    className={`px-4 py-2.5 flex items-center justify-between gap-2 ${
                      item.is_due ? 'bg-[#FEF3C7]/45 dark:bg-amber-500/10' : ''
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-sm font-semibold truncate">
                          {item.payee ||
                            (item.transfer_account_name
                              ? `Transfer: ${item.transfer_account_name}`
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
                        {item.account_name} · {item.frequency}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <span
                        className={`text-xs font-bold tabular-nums ${
                          item.amount > 0 ? 'text-[#116A36] dark:text-emerald-400' : ''
                        }`}
                      >
                        {formatCurrency(item.amount, { showSign: item.amount > 0 })}
                      </span>
                      <button
                        onClick={() => handleApproveScheduled(item)}
                        disabled={busySchedId === item.id}
                        className="px-2 py-1 rounded-md bg-[#1EA85C] hover:bg-[#178F4D] text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                      >
                        <Check className="w-3 h-3" /> Approve
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Recent Activity */}
          <section
            className={`rounded-2xl bg-white dark:bg-[#161B26] border border-slate-200 dark:border-slate-800 overflow-hidden shadow-2xs ${
              upcomingBills.length === 0 ? 'sm:col-span-2' : ''
            }`}
          >
            <div className="px-4 py-3 bg-[#F4F6FA] dark:bg-[#1A2030] border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                <PieChart className="w-3.5 h-3.5 text-[#3B5EDA]" />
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
                {recentTx.map((tx) => (
                  <div
                    key={tx.id}
                    onClick={() => onEditTransaction(tx)}
                    className="px-4 py-2.5 flex items-center justify-between gap-2 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {tx.payee ||
                          (tx.transfer_account_name
                            ? `Transfer: ${tx.transfer_account_name}`
                            : 'Untitled')}
                      </div>
                      <div className="text-[11px] text-slate-500 truncate">
                        {formatDateShort(tx.date)} · {tx.account_name} ·{' '}
                        {tx.is_split
                          ? `Split (${tx.splits.length})`
                          : tx.is_income
                            ? 'Income'
                            : tx.transfer_account_id
                              ? 'Transfer'
                              : tx.category_name || 'Needs Category'}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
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
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
