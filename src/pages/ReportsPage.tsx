import React, { useEffect, useState } from 'react';
import {
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Tooltip,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  AreaChart,
  Area,
  Legend,
} from 'recharts';
import { ChevronLeft, ChevronRight, ExternalLink } from 'lucide-react';
import { api } from '../lib/api';
import {
  formatCurrency,
  formatMonthLabel,
  formatShortMonth,
  getCurrentMonth,
  getMonthRange,
  shiftMonth,
} from '../lib/format';
import type { IncomeVsExpenseReport, NetWorthReport, SpendingReport } from '../lib/types';

interface ReportsPageProps {
  refreshKey: number;
  onFilterCategory?: (categoryId: number) => void;
}

const CHART_COLORS = [
  '#3B5EDA',
  '#1EA85C',
  '#F59E0B',
  '#7C3AED',
  '#E11D48',
  '#0EA5E9',
  '#14B8A6',
  '#F97316',
  '#6366F1',
  '#EC4899',
];

function getDaysElapsedInMonth(monthStr: string): number {
  const [y, m] = monthStr.split('-').map(Number);
  const daysInMonth = new Date(y, m, 0).getDate();
  if (monthStr === getCurrentMonth()) {
    return Math.max(1, new Date().getDate());
  }
  return daysInMonth;
}

export function ReportsPage({ refreshKey, onFilterCategory }: ReportsPageProps) {
  const [tab, setTabState] = useState<'spending' | 'cashflow' | 'networth'>(() => {
    const q = new URLSearchParams(window.location.search).get('tab');
    if (q === 'cashflow' || q === 'networth' || q === 'spending') return q;
    return 'spending';
  });

  const setTab = (next: 'spending' | 'cashflow' | 'networth') => {
    setTabState(next);
    const url = new URL(window.location.href);
    url.searchParams.set('tab', next);
    window.history.replaceState(null, '', url.pathname + url.search);
  };
  const [month, setMonth] = useState(getCurrentMonth());
  const [spendingGroupBy, setSpendingGroupBy] = useState<'group' | 'category'>('category');
  const [rangeMonths, setRangeMonths] = useState(6);

  const [spending, setSpending] = useState<SpendingReport | null>(null);
  const [cashflow, setCashflow] = useState<IncomeVsExpenseReport | null>(null);
  const [netWorth, setNetWorth] = useState<NetWorthReport | null>(null);

  useEffect(() => {
    const { start, end } = getMonthRange(month);
    api.get<SpendingReport>(`/api/reports/spending?start=${start}&end=${end}`).then(setSpending);
  }, [month, refreshKey]);

  useEffect(() => {
    api.get<IncomeVsExpenseReport>(`/api/reports/income-vs-expense?months=${rangeMonths}`).then(setCashflow);
    api.get<NetWorthReport>(`/api/reports/net-worth?months=${rangeMonths}`).then(setNetWorth);
  }, [rangeMonths, refreshKey]);

  const spendingItems =
    spendingGroupBy === 'group'
      ? (spending?.by_group || []).map((g) => ({
          id: g.group_id,
          name: g.group_name,
          subtitle: undefined as string | undefined,
          value: g.spent,
          categoryId: null as number | null,
        }))
      : (spending?.by_category || []).map((c) => ({
          id: c.category_id,
          name: c.category_name,
          subtitle: c.group_name,
          value: c.spent,
          categoryId: c.category_id,
        }));

  const isCurrentMonth = month === getCurrentMonth();
  const totalSpent = spending?.total_spent ?? 0;
  const topSpendingItem = spendingItems[0] ?? null;
  const dailyAvgSpent = Math.round(totalSpent / getDaysElapsedInMonth(month));

  // Cash flow summary KPIs
  const cfMonths = cashflow?.months || [];
  const cfTotalIncome = cfMonths.reduce((s, m) => s + m.income, 0);
  const cfTotalExpense = cfMonths.reduce((s, m) => s + m.expense, 0);
  const cfAvgIncome = cfMonths.length > 0 ? Math.round(cfTotalIncome / cfMonths.length) : 0;
  const cfAvgExpense = cfMonths.length > 0 ? Math.round(cfTotalExpense / cfMonths.length) : 0;
  const savingsRate =
    cfTotalIncome > 0 ? Math.round(((cfTotalIncome - cfTotalExpense) / cfTotalIncome) * 100) : null;

  // Net worth summary KPIs
  const nwMonths = netWorth?.months || [];
  const latestNw = nwMonths[nwMonths.length - 1] ?? null;
  const firstNw = nwMonths[0] ?? null;
  const nwDelta = latestNw && firstNw ? latestNw.net_worth - firstNw.net_worth : 0;

  return (
    <div className="flex flex-col h-full min-h-0">
      {/* Reflect Top Bar */}
      <header className="shrink-0 bg-white dark:bg-[#0F1219] border-b border-slate-200 dark:border-slate-800 px-4 md:px-6 pt-3">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3">
          <div>
            <h1 className="text-lg md:text-xl font-bold tracking-tight">Reflect</h1>
            <p className="text-xs text-slate-500">Spending breakdown, cash flow, and net worth over time</p>
          </div>
        </div>

        {/* YNAB-style underline tabs */}
        <div className="flex items-center gap-6 text-sm font-semibold overflow-x-auto">
          {(
            [
              { id: 'spending', label: 'Spending Breakdown' },
              { id: 'cashflow', label: 'Income v Expense' },
              { id: 'networth', label: 'Net Worth' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`pb-2.5 border-b-2 whitespace-nowrap transition cursor-pointer ${
                tab === t.id
                  ? 'border-[#3B5EDA] text-[#3B5EDA] dark:text-[#7A94FF] dark:border-[#7A94FF]'
                  : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </header>

      <div className="flex-1 overflow-y-auto bg-[#F7F8FA] dark:bg-[#131722] px-4 py-5 md:px-6">
        <div className="max-w-5xl mx-auto space-y-4">
          {/* Spending Report */}
          {tab === 'spending' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => setMonth((m) => shiftMonth(m, -1))}
                    className="h-8 w-8 rounded-full bg-white dark:bg-[#161B26] border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center justify-center cursor-pointer"
                    aria-label="Previous month"
                  >
                    <ChevronLeft className="w-4 h-4 text-[#3B5EDA] dark:text-[#7A94FF]" />
                  </button>
                  <span className="font-bold text-sm min-w-[144px] text-center">{formatMonthLabel(month)}</span>
                  <button
                    onClick={() => setMonth((m) => shiftMonth(m, 1))}
                    className="h-8 w-8 rounded-full bg-white dark:bg-[#161B26] border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center justify-center cursor-pointer"
                    aria-label="Next month"
                  >
                    <ChevronRight className="w-4 h-4 text-[#3B5EDA] dark:text-[#7A94FF]" />
                  </button>
                  {!isCurrentMonth && (
                    <button
                      onClick={() => setMonth(getCurrentMonth())}
                      className="ml-1 px-2.5 py-1 rounded-md text-[11px] font-semibold bg-white dark:bg-[#161B26] border border-slate-200 dark:border-slate-700 text-[#3B5EDA] dark:text-[#7A94FF] hover:border-[#3B5EDA] transition cursor-pointer"
                    >
                      Today
                    </button>
                  )}
                </div>

                <div className="flex rounded-lg bg-slate-200/80 dark:bg-slate-800 p-0.5 text-xs font-semibold">
                  <button
                    onClick={() => setSpendingGroupBy('category')}
                    className={`px-3 py-1 rounded-md transition cursor-pointer ${
                      spendingGroupBy === 'category'
                        ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-2xs'
                        : 'text-slate-500'
                    }`}
                  >
                    By Category
                  </button>
                  <button
                    onClick={() => setSpendingGroupBy('group')}
                    className={`px-3 py-1 rounded-md transition cursor-pointer ${
                      spendingGroupBy === 'group'
                        ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-2xs'
                        : 'text-slate-500'
                    }`}
                  >
                    By Group
                  </button>
                </div>
              </div>

              {/* Spending KPI Strip */}
              <div className="grid grid-cols-3 gap-3">
                <div className="p-4 rounded-xl bg-white dark:bg-[#161B26] border border-slate-200/90 dark:border-slate-800 shadow-2xs">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Total Spent
                  </div>
                  <div className="text-lg sm:text-xl font-extrabold tabular-nums mt-1 text-slate-900 dark:text-white">
                    {formatCurrency(totalSpent)}
                  </div>
                </div>
                <div className="p-4 rounded-xl bg-white dark:bg-[#161B26] border border-slate-200/90 dark:border-slate-800 shadow-2xs">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Top {spendingGroupBy === 'group' ? 'Group' : 'Category'}
                  </div>
                  <div className="text-sm sm:text-base font-bold truncate mt-1 text-slate-900 dark:text-white">
                    {topSpendingItem ? topSpendingItem.name : '—'}
                  </div>
                  {topSpendingItem && (
                    <div className="text-[11px] font-semibold text-slate-400 tabular-nums">
                      {formatCurrency(topSpendingItem.value)}
                    </div>
                  )}
                </div>
                <div className="p-4 rounded-xl bg-white dark:bg-[#161B26] border border-slate-200/90 dark:border-slate-800 shadow-2xs">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Daily Average
                  </div>
                  <div className="text-lg sm:text-xl font-extrabold tabular-nums mt-1 text-slate-900 dark:text-white">
                    {formatCurrency(dailyAvgSpent)}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="p-5 rounded-xl bg-white dark:bg-[#161B26] border border-slate-200/90 dark:border-slate-800 shadow-2xs">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-2">
                    Share of Spending
                  </div>

                  {spendingItems.length === 0 ? (
                    <div className="h-60 flex items-center justify-center text-sm text-slate-400">
                      No spending recorded for {formatMonthLabel(month)}.
                    </div>
                  ) : (
                    <div className="h-64">
                      <ResponsiveContainer width="100%" height="100%">
                        <PieChart>
                          <Pie
                            data={spendingItems}
                            dataKey="value"
                            nameKey="name"
                            innerRadius={62}
                            outerRadius={98}
                            paddingAngle={2}
                          >
                            {spendingItems.map((entry, idx) => (
                              <Cell key={entry.id} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                            ))}
                          </Pie>
                          <Tooltip formatter={(val) => formatCurrency(Number(val))} />
                        </PieChart>
                      </ResponsiveContainer>
                    </div>
                  )}
                </div>

                <div className="rounded-xl bg-white dark:bg-[#161B26] border border-slate-200/90 dark:border-slate-800 shadow-2xs overflow-hidden">
                  <div className="px-4 py-3 bg-[#F4F6FA] dark:bg-[#1A2030] border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between">
                    <span className="font-bold text-xs uppercase tracking-wider text-slate-500">
                      Breakdown
                    </span>
                    {spendingGroupBy === 'category' && onFilterCategory && spendingItems.length > 0 && (
                      <span className="text-[11px] text-slate-400">Tap row to view activity</span>
                    )}
                  </div>
                  {spendingItems.length === 0 ? (
                    <div className="p-8 text-center text-sm text-slate-400">Nothing to display.</div>
                  ) : (
                    <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-80 overflow-y-auto">
                      {spendingItems.map((item, idx) => {
                        const pctNum =
                          totalSpent > 0 ? (item.value / totalSpent) * 100 : 0;
                        const color = CHART_COLORS[idx % CHART_COLORS.length];
                        const canDrill = Boolean(item.categoryId && onFilterCategory);
                        return (
                          <div
                            key={item.id}
                            onClick={() => {
                              if (item.categoryId && onFilterCategory) {
                                onFilterCategory(item.categoryId);
                              }
                            }}
                            className={`px-4 py-2.5 space-y-1.5 ${
                              canDrill
                                ? 'hover:bg-slate-50 dark:hover:bg-slate-800/40 transition cursor-pointer'
                                : ''
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2 text-sm">
                              <div className="flex items-center gap-2.5 min-w-0">
                                <span
                                  className="h-3 w-3 rounded-full shrink-0"
                                  style={{ backgroundColor: color }}
                                />
                                <div className="min-w-0">
                                  <div className="truncate font-semibold text-slate-800 dark:text-slate-100 flex items-center gap-1">
                                    <span className="truncate">{item.name}</span>
                                    {canDrill && (
                                      <ExternalLink className="w-3 h-3 text-slate-400 shrink-0" />
                                    )}
                                  </div>
                                  {item.subtitle && (
                                    <div className="text-[11px] text-slate-400 truncate">
                                      {item.subtitle}
                                    </div>
                                  )}
                                </div>
                              </div>
                              <div className="flex items-center gap-2.5 shrink-0 tabular-nums">
                                <span className="text-xs text-slate-400">{pctNum.toFixed(1)}%</span>
                                <span className="font-bold text-slate-900 dark:text-white">
                                  {formatCurrency(item.value)}
                                </span>
                              </div>
                            </div>
                            <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                              <div
                                className="h-full rounded-full transition-all duration-300"
                                style={{ width: `${Math.min(100, pctNum)}%`, backgroundColor: color }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Income vs Expense Report */}
          {tab === 'cashflow' && (
            <div className="space-y-4">
              <div className="flex justify-end">
                <div className="inline-flex rounded-lg bg-slate-200/80 dark:bg-slate-800 p-0.5 text-xs font-semibold">
                  {[6, 12].map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setRangeMonths(m)}
                      className={`px-3 py-1 rounded-md transition cursor-pointer ${
                        rangeMonths === m
                          ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-2xs'
                          : 'text-slate-500'
                      }`}
                    >
                      Last {m}M
                    </button>
                  ))}
                </div>
              </div>

              {/* Cash Flow KPI Strip */}
              <div className="grid grid-cols-3 gap-3">
                <div className="p-4 rounded-xl bg-white dark:bg-[#161B26] border border-slate-200/90 dark:border-slate-800 shadow-2xs">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Avg Monthly Income
                  </div>
                  <div className="text-lg sm:text-xl font-extrabold tabular-nums mt-1 text-[#116A36] dark:text-emerald-400">
                    {formatCurrency(cfAvgIncome)}
                  </div>
                </div>
                <div className="p-4 rounded-xl bg-white dark:bg-[#161B26] border border-slate-200/90 dark:border-slate-800 shadow-2xs">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Avg Monthly Expense
                  </div>
                  <div className="text-lg sm:text-xl font-extrabold tabular-nums mt-1 text-slate-900 dark:text-white">
                    {formatCurrency(cfAvgExpense)}
                  </div>
                </div>
                <div className="p-4 rounded-xl bg-white dark:bg-[#161B26] border border-slate-200/90 dark:border-slate-800 shadow-2xs">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Savings Rate
                  </div>
                  <div
                    className={`text-lg sm:text-xl font-extrabold tabular-nums mt-1 ${
                      savingsRate === null
                        ? 'text-slate-400'
                        : savingsRate >= 0
                          ? 'text-[#116A36] dark:text-emerald-400'
                          : 'text-[#B91C1C] dark:text-red-400'
                    }`}
                  >
                    {savingsRate === null ? '—' : `${savingsRate}%`}
                  </div>
                </div>
              </div>

              <div className="p-5 rounded-xl bg-white dark:bg-[#161B26] border border-slate-200/90 dark:border-slate-800 shadow-2xs">
                <div className="h-72">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={cfMonths.map((m) => ({
                        ...m,
                        label: formatShortMonth(m.month),
                        incomeDollars: m.income / 100,
                        expenseDollars: m.expense / 100,
                      }))}
                    >
                      <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.15} />
                      <XAxis dataKey="label" tick={{ fontSize: 12 }} />
                      <YAxis tick={{ fontSize: 12 }} tickFormatter={(v) => `$${v}`} />
                      <Tooltip formatter={(val) => formatCurrency(Math.round(Number(val) * 100))} />
                      <Legend />
                      <Bar dataKey="incomeDollars" name="Income" fill="#1EA85C" radius={[5, 5, 0, 0]} />
                      <Bar dataKey="expenseDollars" name="Expense" fill="#E11D48" radius={[5, 5, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="rounded-xl bg-white dark:bg-[#161B26] border border-slate-200/90 dark:border-slate-800 shadow-2xs overflow-hidden">
                <div className="grid grid-cols-4 px-4 py-2.5 text-[11px] font-bold uppercase tracking-wider text-slate-500 bg-[#F4F6FA] dark:bg-[#1A2030] border-b border-slate-200/80 dark:border-slate-800">
                  <span>Month</span>
                  <span className="text-right">Income</span>
                  <span className="text-right">Expense</span>
                  <span className="text-right">Net</span>
                </div>
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {[...cfMonths].reverse().map((m) => (
                    <div key={m.month} className="grid grid-cols-4 px-4 py-2.5 text-sm tabular-nums">
                      <span className="font-semibold">{formatShortMonth(m.month)}</span>
                      <span className="text-right text-[#116A36] dark:text-emerald-400 font-medium">
                        {formatCurrency(m.income)}
                      </span>
                      <span className="text-right text-slate-600 dark:text-slate-400">
                        {formatCurrency(m.expense)}
                      </span>
                      <span
                        className={`text-right font-bold ${
                          m.net >= 0
                            ? 'text-[#116A36] dark:text-emerald-400'
                            : 'text-[#B91C1C] dark:text-red-400'
                        }`}
                      >
                        {formatCurrency(m.net, { showSign: true })}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Net Worth Report */}
          {tab === 'networth' && (
            <div className="space-y-4">
              <div className="flex justify-end">
                <div className="inline-flex rounded-lg bg-slate-200/80 dark:bg-slate-800 p-0.5 text-xs font-semibold">
                  {[6, 12, 24].map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setRangeMonths(m)}
                      className={`px-3 py-1 rounded-md transition cursor-pointer ${
                        rangeMonths === m
                          ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-2xs'
                          : 'text-slate-500'
                      }`}
                    >
                      Last {m}M
                    </button>
                  ))}
                </div>
              </div>

              {/* Net Worth KPI Strip */}
              <div className="grid grid-cols-3 gap-3">
                <div className="p-4 rounded-xl bg-white dark:bg-[#161B26] border border-slate-200/90 dark:border-slate-800 shadow-2xs">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Net Worth
                  </div>
                  <div
                    className={`text-lg sm:text-xl font-extrabold tabular-nums mt-1 ${
                      (latestNw?.net_worth ?? 0) >= 0
                        ? 'text-[#116A36] dark:text-emerald-400'
                        : 'text-[#B91C1C] dark:text-red-400'
                    }`}
                  >
                    {formatCurrency(latestNw?.net_worth ?? 0)}
                  </div>
                  {nwDelta !== 0 && (
                    <div
                      className={`text-[11px] font-semibold tabular-nums mt-0.5 ${
                        nwDelta > 0 ? 'text-[#116A36] dark:text-emerald-400' : 'text-[#B91C1C] dark:text-red-400'
                      }`}
                    >
                      {formatCurrency(nwDelta, { showSign: true })} over {rangeMonths}M
                    </div>
                  )}
                </div>
                <div className="p-4 rounded-xl bg-white dark:bg-[#161B26] border border-slate-200/90 dark:border-slate-800 shadow-2xs">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Assets
                  </div>
                  <div className="text-lg sm:text-xl font-extrabold tabular-nums mt-1 text-slate-900 dark:text-white">
                    {formatCurrency(latestNw?.assets ?? 0)}
                  </div>
                </div>
                <div className="p-4 rounded-xl bg-white dark:bg-[#161B26] border border-slate-200/90 dark:border-slate-800 shadow-2xs">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Debts
                  </div>
                  <div className="text-lg sm:text-xl font-extrabold tabular-nums mt-1 text-[#B91C1C] dark:text-red-400">
                    {formatCurrency(latestNw?.debts ?? 0)}
                  </div>
                </div>
              </div>

              <div className="p-5 rounded-xl bg-white dark:bg-[#161B26] border border-slate-200/90 dark:border-slate-800 shadow-2xs">
                <div className="h-72">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart
                      data={nwMonths.map((m) => ({
                        ...m,
                        label: formatShortMonth(m.month),
                        netWorthDollars: m.net_worth / 100,
                        assetsDollars: m.assets / 100,
                        debtsDollars: m.debts / 100,
                      }))}
                    >
                      <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.15} />
                      <XAxis dataKey="label" tick={{ fontSize: 12 }} />
                      <YAxis tick={{ fontSize: 12 }} tickFormatter={(v) => `$${v}`} />
                      <Tooltip formatter={(val) => formatCurrency(Math.round(Number(val) * 100))} />
                      <Legend />
                      <Area
                        type="monotone"
                        dataKey="netWorthDollars"
                        name="Net Worth"
                        stroke="#3B5EDA"
                        fill="#3B5EDA"
                        fillOpacity={0.15}
                        strokeWidth={2.5}
                      />
                      <Area
                        type="monotone"
                        dataKey="assetsDollars"
                        name="Assets"
                        stroke="#1EA85C"
                        fill="#1EA85C"
                        fillOpacity={0.08}
                        strokeWidth={1.5}
                      />
                      <Area
                        type="monotone"
                        dataKey="debtsDollars"
                        name="Debts"
                        stroke="#E11D48"
                        fill="#E11D48"
                        fillOpacity={0.08}
                        strokeWidth={1.5}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
