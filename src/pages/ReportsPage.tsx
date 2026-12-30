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
import { ChevronLeft, ChevronRight } from 'lucide-react';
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

export function ReportsPage({ refreshKey }: ReportsPageProps) {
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
  const [spendingGroupBy, setSpendingGroupBy] = useState<'group' | 'category'>('group');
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
      ? (spending?.by_group || []).map((g) => ({ id: g.group_id, name: g.group_name, value: g.spent }))
      : (spending?.by_category || []).map((c) => ({
          id: c.category_id,
          name: `${c.category_name} (${c.group_name})`,
          value: c.spent,
        }));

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
        <div className="flex items-center gap-6 text-sm font-semibold">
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
              className={`pb-2.5 border-b-2 transition cursor-pointer ${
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
                    className="h-8 w-8 rounded-full bg-white dark:bg-[#161B26] border border-slate-200 dark:border-slate-700 flex items-center justify-center cursor-pointer"
                  >
                    <ChevronLeft className="w-4 h-4 text-[#3B5EDA] dark:text-[#7A94FF]" />
                  </button>
                  <span className="font-bold text-sm min-w-[144px] text-center">{formatMonthLabel(month)}</span>
                  <button
                    onClick={() => setMonth((m) => shiftMonth(m, 1))}
                    className="h-8 w-8 rounded-full bg-white dark:bg-[#161B26] border border-slate-200 dark:border-slate-700 flex items-center justify-center cursor-pointer"
                  >
                    <ChevronRight className="w-4 h-4 text-[#3B5EDA] dark:text-[#7A94FF]" />
                  </button>
                </div>

                <div className="flex rounded-lg bg-slate-200/80 dark:bg-slate-800 p-0.5 text-xs font-semibold">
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
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="p-5 rounded-xl bg-white dark:bg-[#161B26] border border-slate-200 dark:border-slate-800">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    Total Spending
                  </div>
                  <div className="text-2xl font-extrabold tabular-nums mt-0.5 mb-3">
                    {formatCurrency(spending?.total_spent ?? 0)}
                  </div>

                  {spendingItems.length === 0 ? (
                    <div className="h-56 flex items-center justify-center text-sm text-slate-400">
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

                <div className="rounded-xl bg-white dark:bg-[#161B26] border border-slate-200 dark:border-slate-800 overflow-hidden">
                  <div className="px-4 py-3 bg-[#F4F6FA] dark:bg-[#1A2030] border-b border-slate-200/80 dark:border-slate-800 font-bold text-xs uppercase tracking-wider text-slate-500">
                    Breakdown
                  </div>
                  {spendingItems.length === 0 ? (
                    <div className="p-6 text-center text-sm text-slate-400">Nothing to display.</div>
                  ) : (
                    <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-80 overflow-y-auto">
                      {spendingItems.map((item, idx) => {
                        const pct =
                          spending && spending.total_spent > 0
                            ? ((item.value / spending.total_spent) * 100).toFixed(1)
                            : '0.0';
                        return (
                          <div key={item.id} className="px-4 py-2.5 flex items-center justify-between gap-2 text-sm">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <span
                                className="h-3 w-3 rounded-full shrink-0"
                                style={{ backgroundColor: CHART_COLORS[idx % CHART_COLORS.length] }}
                              />
                              <span className="truncate font-medium">{item.name}</span>
                            </div>
                            <div className="flex items-center gap-3 shrink-0 tabular-nums">
                              <span className="text-xs text-slate-400">{pct}%</span>
                              <span className="font-bold">{formatCurrency(item.value)}</span>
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
                <select
                  value={rangeMonths}
                  onChange={(e) => setRangeMonths(Number(e.target.value))}
                  className="px-3 py-1.5 rounded-lg bg-white dark:bg-[#161B26] border border-slate-200 dark:border-slate-700 text-xs font-semibold outline-none"
                >
                  <option value={6}>Last 6 Months</option>
                  <option value={12}>Last 12 Months</option>
                </select>
              </div>

              <div className="p-5 rounded-xl bg-white dark:bg-[#161B26] border border-slate-200 dark:border-slate-800">
                <div className="h-72">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={(cashflow?.months || []).map((m) => ({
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

              <div className="rounded-xl bg-white dark:bg-[#161B26] border border-slate-200 dark:border-slate-800 overflow-hidden">
                <div className="grid grid-cols-4 px-4 py-2.5 text-[11px] font-bold uppercase tracking-wider text-slate-500 bg-[#F4F6FA] dark:bg-[#1A2030] border-b border-slate-200/80 dark:border-slate-800">
                  <span>Month</span>
                  <span className="text-right">Income</span>
                  <span className="text-right">Expense</span>
                  <span className="text-right">Net</span>
                </div>
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {[...(cashflow?.months || [])].reverse().map((m) => (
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
                <select
                  value={rangeMonths}
                  onChange={(e) => setRangeMonths(Number(e.target.value))}
                  className="px-3 py-1.5 rounded-lg bg-white dark:bg-[#161B26] border border-slate-200 dark:border-slate-700 text-xs font-semibold outline-none"
                >
                  <option value={6}>Last 6 Months</option>
                  <option value={12}>Last 12 Months</option>
                  <option value={24}>Last 24 Months</option>
                </select>
              </div>

              <div className="p-5 rounded-xl bg-white dark:bg-[#161B26] border border-slate-200 dark:border-slate-800">
                <div className="h-72">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart
                      data={(netWorth?.months || []).map((m) => ({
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
