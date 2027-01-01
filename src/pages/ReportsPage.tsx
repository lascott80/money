import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Tooltip,
  ComposedChart,
  Bar,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  AreaChart,
  Area,
} from 'recharts';
import {
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Download,
  ExternalLink,
  Hourglass,
  PieChart as PieChartIcon,
  Pin,
  Printer,
  Repeat,
  Sparkles,
  Store,
  TrendingUp,
  Users,
  X,
} from 'lucide-react';
import { getSeriesColor } from '../lib/colors';
import { api } from '../lib/api';
import {
  formatCompactCurrency,
  formatCurrency,
  formatDateShort,
  formatMonthLabel,
  formatShortMonth,
  getCurrentMonth,
  getMonthRange,
  getTodayISO,
  shiftMonth,
} from '../lib/format';
import type {
  Account,
  CashFlowDetailReport,
  IncomeVsExpenseReport,
  NetWorthReport,
  PayeesReport,
  SpendingPaceReport,
  SpendingReport,
  SpendingTrendsReport,
  Transaction,
  User,
} from '../lib/types';
import { AccountLogo, PayeeLogo } from '../components/BrandLogo';
import {
  ChartAreaSkeleton,
  EmptyState,
  HeroAmount,
  TransactionListSkeleton,
} from '../components/VisualPrimitives';
import {
  ReflectBurnCurve,
  ReflectDailyHeatmap,
} from '../components/reports/ReflectBurnAndHeatmap';
import {
  ReflectCashFlowMatrix,
  ReflectCashFlowSankey,
} from '../components/reports/ReflectSankeyAndMatrix';
import {
  ReflectPlanVsReality,
  ReflectTrendsExplorer,
} from '../components/reports/ReflectTrendsAndVariance';

type ReflectTab = 'spending' | 'trends' | 'payees' | 'cashflow' | 'networth';
type DatePreset = 'month' | '3m' | 'ytd' | '12m' | 'all' | 'custom';
type NetWorthScope = 'all' | 'liquid' | 'investments' | 'debt' | 'on_budget';

interface ReportsPageProps {
  refreshKey: number;
  accounts?: Account[];
  onFilterCategory?: (categoryId: number, month: string) => void;
  onFilterPayee?: (payeeName: string) => void;
}

interface TooltipPayloadEntry {
  name?: string;
  value?: number | string;
  color?: string;
  payload?: { id?: number; fill?: string };
}

function ReportTooltip({
  active,
  payload,
  label,
  unit = 'dollars',
}: {
  active?: boolean;
  payload?: TooltipPayloadEntry[];
  label?: string;
  unit?: 'cents' | 'dollars';
}) {
  if (!active || !payload || payload.length === 0) return null;
  return (
    <div className="money-popover rounded-xl border border-money-line px-3 py-2 text-xs space-y-1.5 backdrop-blur-md">
      {label && (
        <div className="text-[10px] font-bold uppercase tracking-wider text-money-muted pb-1 border-b border-money-divider">
          {label}
        </div>
      )}
      {payload.map((entry, idx) => {
        const raw = Number(entry.value ?? 0);
        const cents = unit === 'cents' ? Math.round(raw) : Math.round(raw * 100);
        const dotColor =
          entry.color ||
          entry.payload?.fill ||
          (entry.payload?.id !== undefined
            ? getSeriesColor(entry.payload.id)
            : 'var(--money-primary)');
        return (
          <div
            key={`${entry.name ?? idx}-${idx}`}
            className="flex items-center justify-between gap-4"
          >
            <span className="inline-flex items-center gap-1.5 text-money-ink-secondary font-medium">
              <span className="size-2 rounded-full shrink-0" style={{ backgroundColor: dotColor }} />
              <span>{entry.name}</span>
            </span>
            <span className="font-bold tabular-nums text-money-ink">{formatCurrency(cents)}</span>
          </div>
        );
      })}
    </div>
  );
}

function computeDateWindow(
  preset: DatePreset,
  month: string,
  customStart: string,
  customEnd: string
): { start: string; end: string; label: string; elapsedDays: number } {
  const todayISO = getTodayISO();
  const curMonth = getCurrentMonth();

  if (preset === 'month') {
    const { start, end } = getMonthRange(month);
    const [y, m] = month.split('-').map(Number);
    const daysInMonth = new Date(y, m, 0).getDate();
    const elapsedDays =
      month === curMonth ? Math.max(1, new Date().getDate()) : daysInMonth;
    return { start, end, label: formatMonthLabel(month), elapsedDays };
  }

  let start = `${curMonth}-01`;
  let end = todayISO;
  let label = '';

  if (preset === '3m') {
    start = `${shiftMonth(curMonth, -2)}-01`;
    end = getMonthRange(curMonth).end;
    label = 'Last 3 Months';
  } else if (preset === 'ytd') {
    start = `${curMonth.slice(0, 4)}-01-01`;
    end = getMonthRange(curMonth).end;
    label = `YTD ${curMonth.slice(0, 4)}`;
  } else if (preset === '12m') {
    start = `${shiftMonth(curMonth, -11)}-01`;
    end = getMonthRange(curMonth).end;
    label = 'Last 12 Months';
  } else if (preset === 'all') {
    start = '2000-01-01';
    end = '2099-12-31';
    label = 'All Time';
  } else {
    start = customStart || `${curMonth}-01`;
    end = customEnd || todayISO;
    if (end < start) end = start;
    label = `${formatDateShort(start)} – ${formatDateShort(end)}`;
  }

  const effectiveEnd = end > todayISO ? todayISO : end;
  const effectiveStart = start < '2015-01-01' && preset === 'all' ? todayISO : start;
  const diffDays = Math.max(
    1,
    Math.floor((Date.parse(`${effectiveEnd}T00:00:00Z`) - Date.parse(`${effectiveStart}T00:00:00Z`)) / 86400_000) + 1
  );

  return { start, end, label, elapsedDays: diffDays };
}

function downloadCsvFile(filename: string, headers: string[], rows: Array<Array<string | number>>) {
  const escapeCell = (val: string | number) => {
    const str = String(val ?? '');
    if (/[",\n]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const lines = [
    headers.map(escapeCell).join(','),
    ...rows.map((r) => r.map(escapeCell).join(',')),
  ];
  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function ReportsPage({
  refreshKey,
  accounts = [],
  onFilterCategory,
  onFilterPayee,
}: ReportsPageProps) {
  const [tab, setTabState] = useState<ReflectTab>(() => {
    const q = new URLSearchParams(window.location.search).get('tab');
    if (
      q === 'spending' ||
      q === 'trends' ||
      q === 'payees' ||
      q === 'cashflow' ||
      q === 'networth'
    ) {
      return q;
    }
    return 'spending';
  });

  const setTab = (next: ReflectTab) => {
    setTabState(next);
    const url = new URL(window.location.href);
    url.searchParams.set('tab', next);
    window.history.replaceState(null, '', url.pathname + url.search);
  };

  // Global Reflect Filters
  const [accountFilter, setAccountFilter] = useState<string>('on_budget'); // on_budget | all | tracking | acc:<id>
  const [memberFilter, setMemberFilter] = useState<string>('');
  const [householdUsers, setHouseholdUsers] = useState<User[]>([]);

  // Date Window State (Spending & Payees)
  const [datePreset, setDatePreset] = useState<DatePreset>('month');
  const [month, setMonth] = useState(getCurrentMonth());
  const [customStart, setCustomStart] = useState(`${getCurrentMonth()}-01`);
  const [customEnd, setCustomEnd] = useState(getTodayISO());

  // Multi-month Horizon State (Trends, Cash Flow, Net Worth)
  const [rangeMode, setRangeMode] = useState<'3' | '6' | '12' | '24' | 'ytd'>('6');
  const [trendsGroupBy, setTrendsGroupBy] = useState<'group' | 'category'>('group');
  const [sankeyMonth, setSankeyMonth] = useState<string>('all');
  const [nwScope, setNwScope] = useState<NetWorthScope>('all');

  // Spending Comparison & Drill-Down State
  const [baselineMonth, setBaselineMonth] = useState<string | null>(() => {
    const saved = localStorage.getItem('money_report_baseline');
    return saved && /^\d{4}-(0[1-9]|1[0-2])$/.test(saved) ? saved : null;
  });
  const [baseline, setBaseline] = useState<SpendingReport | null>(null);
  const [baselineError, setBaselineError] = useState(false);
  const [drill, setDrill] = useState<{
    groupId: number | null;
    categoryId: number | null;
    date?: string | null;
  } | null>(null);
  const [drillRows, setDrillRows] = useState<Transaction[]>([]);
  const [detailLimit, setDetailLimit] = useState(25);
  const [detailStatus, setDetailStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [spendingError, setSpendingError] = useState('');
  const [spendingGroupBy, setSpendingGroupBy] = useState<'group' | 'category'>('category');
  const detailRef = useRef<HTMLElement>(null);

  // Report Payloads
  const [spending, setSpending] = useState<SpendingReport | null>(null);
  const [pace, setPace] = useState<SpendingPaceReport | null>(null);
  const [paceLoading, setPaceLoading] = useState(false);
  const [trends, setTrends] = useState<SpendingTrendsReport | null>(null);
  const [trendsLoading, setTrendsLoading] = useState(false);
  const [payeesReport, setPayeesReport] = useState<PayeesReport | null>(null);
  const [payeesLoading, setPayeesLoading] = useState(false);
  const [cashflow, setCashflow] = useState<IncomeVsExpenseReport | null>(null);
  const [cashflowDetail, setCashflowDetail] = useState<CashFlowDetailReport | null>(null);
  const [netWorth, setNetWorth] = useState<NetWorthReport | null>(null);

  useEffect(() => {
    api
      .get<{ users: User[] }>('/api/users')
      .then((res) => setHouseholdUsers(res.users || []))
      .catch(() => {});
  }, [refreshKey]);

  const filterParamsString = useMemo(() => {
    const p = new URLSearchParams();
    if (accountFilter.startsWith('acc:')) {
      p.set('account_id', accountFilter.slice(4));
    } else {
      p.set('account_scope', accountFilter);
    }
    if (memberFilter) {
      p.set('user_id', memberFilter);
    }
    return p.toString();
  }, [accountFilter, memberFilter]);

  const dateWindow = useMemo(
    () => computeDateWindow(datePreset, month, customStart, customEnd),
    [datePreset, month, customStart, customEnd]
  );

  // Load Spending + Payees for active dateWindow
  useEffect(() => {
    let current = true;
    setSpendingError('');
    setPayeesLoading(true);

    const qs = `start=${dateWindow.start}&end=${dateWindow.end}&${filterParamsString}`;
    api
      .get<SpendingReport>(`/api/reports/spending?${qs}`)
      .then((report) => {
        if (current) setSpending(report);
      })
      .catch(() => {
        if (current) setSpendingError('Could not load spending for this period.');
      });

    api
      .get<PayeesReport>(`/api/reports/payees?${qs}`)
      .then((report) => {
        if (current) {
          setPayeesReport(report);
          setPayeesLoading(false);
        }
      })
      .catch(() => {
        if (current) setPayeesLoading(false);
      });

    return () => {
      current = false;
    };
  }, [dateWindow.start, dateWindow.end, filterParamsString, refreshKey]);

  // Load Cumulative Daily Spending Pace when in single-month mode
  useEffect(() => {
    if (datePreset !== 'month') return;
    let current = true;
    setPaceLoading(true);
    api
      .get<SpendingPaceReport>(`/api/reports/pace?month=${month}&${filterParamsString}`)
      .then((res) => {
        if (current) {
          setPace(res);
          setPaceLoading(false);
        }
      })
      .catch(() => {
        if (current) setPaceLoading(false);
      });
    return () => {
      current = false;
    };
  }, [datePreset, month, filterParamsString, refreshKey]);

  // Load Baseline Comparison Month (single-month mode)
  useEffect(() => {
    if (!baselineMonth) {
      localStorage.removeItem('money_report_baseline');
      return;
    }
    localStorage.setItem('money_report_baseline', baselineMonth);
    setBaselineError(false);
    const { start, end } = getMonthRange(baselineMonth);
    let current = true;
    api
      .get<SpendingReport>(`/api/reports/spending?start=${start}&end=${end}&${filterParamsString}`)
      .then((report) => {
        if (current) setBaseline(report);
      })
      .catch(() => {
        if (current) setBaselineError(true);
      });
    return () => {
      current = false;
    };
  }, [baselineMonth, filterParamsString, refreshKey]);

  // Load Drill-Down Transactions (Category or Heatmap Specific Date)
  const drillCategoryId = drill?.categoryId ?? null;
  const drillDate = drill?.date ?? null;
  useEffect(() => {
    if (!drillCategoryId && !drillDate) return;
    let current = true;
    setDetailStatus('loading');
    const params = new URLSearchParams({ limit: String(detailLimit) });
    if (drillCategoryId) params.set('category_id', String(drillCategoryId));
    if (drillDate) {
      params.set('start', drillDate);
      params.set('end', drillDate);
    } else if (datePreset === 'month') {
      params.set('month', month);
    } else {
      params.set('start', dateWindow.start);
      params.set('end', dateWindow.end);
    }
    if (accountFilter.startsWith('acc:')) {
      params.set('account_id', accountFilter.slice(4));
    } else if (accountFilter === 'on_budget') {
      params.set('on_budget', '1');
    }

    api
      .get<{ transactions: Transaction[] }>(`/api/transactions?${params}`)
      .then(({ transactions }) => {
        if (!current) return;
        const filtered = drillDate
          ? transactions.filter((t) => t.amount < 0 && !t.transfer_account_id)
          : transactions;
        setDrillRows(filtered);
        setDetailStatus('ready');
      })
      .catch(() => {
        if (current) setDetailStatus('error');
      });
    return () => {
      current = false;
    };
  }, [
    drillCategoryId,
    drillDate,
    datePreset,
    month,
    dateWindow.start,
    dateWindow.end,
    accountFilter,
    refreshKey,
    detailLimit,
  ]);

  // Load Multi-Month Trends, Cash Flow Detail, and Net Worth
  useEffect(() => {
    let current = true;
    setTrendsLoading(true);
    const horizonQs =
      rangeMode === 'ytd' ? 'mode=ytd' : `months=${Number(rangeMode)}`;

    api
      .get<SpendingTrendsReport>(`/api/reports/trends?${horizonQs}&${filterParamsString}`)
      .then((res) => {
        if (current) {
          setTrends(res);
          setTrendsLoading(false);
        }
      })
      .catch(() => {
        if (current) setTrendsLoading(false);
      });

    api
      .get<IncomeVsExpenseReport>(`/api/reports/income-vs-expense?${horizonQs}&${filterParamsString}`)
      .then((res) => {
        if (current) setCashflow(res);
      });

    api
      .get<CashFlowDetailReport>(
        `/api/reports/cashflow-detail?${horizonQs}&sankey_month=${sankeyMonth}&${filterParamsString}`
      )
      .then((res) => {
        if (current) setCashflowDetail(res);
      });

    return () => {
      current = false;
    };
  }, [rangeMode, sankeyMonth, filterParamsString, refreshKey]);

  useEffect(() => {
    let current = true;
    const horizonQs =
      rangeMode === 'ytd' ? 'mode=ytd' : `months=${Number(rangeMode)}`;
    api
      .get<NetWorthReport>(`/api/reports/net-worth?${horizonQs}&scope=${nwScope}`)
      .then((res) => {
        if (current) setNetWorth(res);
      });
    return () => {
      current = false;
    };
  }, [rangeMode, nwScope, refreshKey]);

  const currentSpending =
    spending?.start === dateWindow.start && spending?.end === dateWindow.end ? spending : null;
  const pinnedSpending =
    datePreset === 'month' &&
    baselineMonth &&
    baseline?.start === getMonthRange(baselineMonth).start
      ? baseline
      : null;

  const spendingItems =
    spendingGroupBy === 'group'
      ? (currentSpending?.by_group || []).map((g) => ({
          id: g.group_id,
          name: g.group_name,
          subtitle: undefined as string | undefined,
          value: g.spent,
          categoryId: null as number | null,
          groupId: g.group_id,
        }))
      : (currentSpending?.by_category || []).map((c) => ({
          id: c.category_id,
          name: c.category_name,
          subtitle: c.group_name,
          value: c.spent,
          categoryId: c.category_id,
          groupId: c.group_id,
        }));

  const isCurrentMonth = month === getCurrentMonth();
  const totalSpent = currentSpending?.total_spent ?? 0;
  const topSpendingItem = spendingItems[0] ?? null;
  const elapsedForAvg =
    currentSpending?.heatmap_stats?.elapsed_days && currentSpending.heatmap_stats.elapsed_days > 0
      ? currentSpending.heatmap_stats.elapsed_days
      : dateWindow.elapsedDays;
  const dailyAvgSpent = Math.round(totalSpent / Math.max(1, elapsedForAvg));

  const selectedCategory = currentSpending?.by_category.find(
    (entry) => entry.category_id === drillCategoryId
  );
  const selectedGroup = currentSpending?.by_group.find(
    (entry) => entry.group_id === drill?.groupId
  );
  const groupCategories =
    currentSpending?.by_category.filter((entry) => entry.group_id === drill?.groupId) ?? [];
  const pinnedCategory = pinnedSpending?.by_category.find(
    (entry) => entry.category_id === drillCategoryId
  );
  const pinnedGroup = pinnedSpending?.by_group.find(
    (entry) => entry.group_id === drill?.groupId
  );

  const selectDrill = (groupId: number | null, nextCategoryId: number | null) => {
    if (
      drill &&
      !drill.date &&
      drill.groupId === groupId &&
      drill.categoryId === nextCategoryId
    ) {
      setDrill(null);
      return;
    }
    if (nextCategoryId !== drillCategoryId) setDetailStatus('loading');
    setDetailLimit(25);
    setDrill({ groupId, categoryId: nextCategoryId, date: null });
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      requestAnimationFrame(() => {
        detailRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      });
    }
  };

  const selectHeatmapDate = (dt: string | null) => {
    if (!dt) {
      setDrill(null);
      return;
    }
    setDetailStatus('loading');
    setDetailLimit(25);
    setDrill({ groupId: null, categoryId: null, date: dt });
    requestAnimationFrame(() => {
      detailRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  };

  const showSpendingMonth = (next: string) => {
    setDrill(null);
    setDatePreset('month');
    setMonth(next);
    setTab('spending');
  };

  // Cash flow summary KPIs
  const cfMonths = cashflow?.months || [];
  const cfTotalIncome = cfMonths.reduce((s, m) => s + m.income, 0);
  const cfTotalExpense = cfMonths.reduce((s, m) => s + m.expense, 0);
  const cfAvgIncome = cfMonths.length > 0 ? Math.round(cfTotalIncome / cfMonths.length) : 0;
  const cfAvgExpense = cfMonths.length > 0 ? Math.round(cfTotalExpense / cfMonths.length) : 0;
  const savingsRate =
    cfTotalIncome > 0
      ? Math.round(((cfTotalIncome - cfTotalExpense) / cfTotalIncome) * 100)
      : null;

  // Net worth summary KPIs
  const nwMonths = netWorth?.months || [];
  const latestNw = nwMonths[nwMonths.length - 1] ?? null;
  const firstNw = nwMonths[0] ?? null;
  const nwDelta = latestNw && firstNw ? latestNw.net_worth - firstNw.net_worth : 0;

  // Automated Plain-English Insights Strip
  const automatedInsights = useMemo(() => {
    const chips: Array<{ key: string; text: string; tone: 'positive' | 'caution' | 'neutral' }> = [];

    if (
      datePreset === 'month' &&
      pace &&
      pace.baseline_month_end > 0 &&
      pace.comparison_day > 0
    ) {
      const under = pace.pace_delta <= 0;
      chips.push({
        key: 'pace',
        text: `${formatCurrency(Math.abs(pace.pace_delta))} ${
          under ? 'under' : 'ahead of'
        } usual daily pace`,
        tone: under ? 'positive' : 'caution',
      });
    }

    if (currentSpending?.heatmap_stats && currentSpending.heatmap_stats.no_spend_days > 0) {
      const hs = currentSpending.heatmap_stats;
      chips.push({
        key: 'nospend',
        text: `${hs.no_spend_days} no-spend day${hs.no_spend_days === 1 ? '' : 's'}${
          hs.longest_no_spend_streak >= 2 ? ` · ${hs.longest_no_spend_streak}d streak` : ''
        }`,
        tone: 'positive',
      });
    }

    if (payeesReport && payeesReport.top_payees.length > 0) {
      const top = payeesReport.top_payees[0];
      chips.push({
        key: 'merchant',
        text: `Top payee: ${top.payee} · ${formatCurrency(top.total_spent)} (${top.tx_count}x)`,
        tone: 'neutral',
      });
    }

    if (chips.length < 3 && savingsRate !== null) {
      chips.push({
        key: 'savings',
        text: `Savings rate: ${savingsRate}% (${
          rangeMode === 'ytd' ? 'YTD' : `${rangeMode}M`
        })`,
        tone: savingsRate >= 15 ? 'positive' : savingsRate < 0 ? 'caution' : 'neutral',
      });
    }

    if (chips.length < 3 && netWorth?.age_of_money != null) {
      chips.push({
        key: 'aom',
        text: `Age of Money: ${netWorth.age_of_money} days`,
        tone: netWorth.age_of_money >= 30 ? 'positive' : 'neutral',
      });
    }

    return chips.slice(0, 3);
  }, [datePreset, pace, currentSpending, payeesReport, savingsRate, rangeMode, netWorth]);

  const handleExportCsv = () => {
    if (tab === 'spending') {
      const items = currentSpending?.by_category || [];
      downloadCsvFile(
        `money-spending-${dateWindow.start}-to-${dateWindow.end}.csv`,
        ['Group', 'Category', 'Spent ($)', 'Share (%)'],
        items.map((c) => [
          c.group_name,
          c.category_name,
          (c.spent / 100).toFixed(2),
          totalSpent > 0 ? ((c.spent / totalSpent) * 100).toFixed(1) : '0.0',
        ])
      );
    } else if (tab === 'trends' && trends) {
      downloadCsvFile(
        `money-trends-variance-${trends.month_list.length}m.csv`,
        [
          'Group',
          'Category',
          ...trends.month_list,
          'Avg Spent ($)',
          'Total Spent ($)',
          'Total Budgeted ($)',
          'Variance ($)',
        ],
        trends.categories.map((c) => [
          c.group_name,
          c.category_name,
          ...trends.month_list.map((m) => ((c.monthly[m] ?? 0) / 100).toFixed(2)),
          (c.avg_spent / 100).toFixed(2),
          (c.total_spent / 100).toFixed(2),
          (c.total_budgeted / 100).toFixed(2),
          (c.variance / 100).toFixed(2),
        ])
      );
    } else if (tab === 'payees' && payeesReport) {
      downloadCsvFile(
        `money-payees-${payeesReport.start}-to-${payeesReport.end}.csv`,
        ['Payee', 'Total Spent ($)', 'Transactions', 'Avg Visit ($)', 'Share (%)', 'Recurring', 'Top Category'],
        payeesReport.top_payees.map((p) => [
          p.payee,
          (p.total_spent / 100).toFixed(2),
          p.tx_count,
          (p.avg_spent / 100).toFixed(2),
          p.share_pct,
          p.is_recurring ? 'Yes' : 'No',
          p.top_category_name || '',
        ])
      );
    } else if (tab === 'cashflow' && cashflowDetail) {
      const rows: Array<Array<string | number>> = [];
      for (const src of cashflowDetail.income_sources) {
        rows.push([
          'Income',
          src.payee,
          ...cashflowDetail.month_list.map((m) => ((src.monthly[m] ?? 0) / 100).toFixed(2)),
          (src.avg / 100).toFixed(2),
          (src.total / 100).toFixed(2),
        ]);
      }
      for (const grp of cashflowDetail.expense_groups) {
        for (const cat of grp.categories) {
          rows.push([
            grp.group_name,
            cat.category_name,
            ...cashflowDetail.month_list.map((m) => ((cat.monthly[m] ?? 0) / 100).toFixed(2)),
            (cat.avg / 100).toFixed(2),
            (cat.total / 100).toFixed(2),
          ]);
        }
      }
      downloadCsvFile(
        `money-cashflow-matrix-${cashflowDetail.month_list.length}m.csv`,
        ['Group / Type', 'Category / Source', ...cashflowDetail.month_list, 'Avg ($)', 'Total ($)'],
        rows
      );
    } else if (tab === 'networth') {
      downloadCsvFile(
        `money-net-worth-${nwMonths.length}m.csv`,
        ['Month', 'Assets ($)', 'Debts ($)', 'Net Worth ($)', 'Age of Money (Days)'],
        nwMonths.map((m) => [
          m.month,
          (m.assets / 100).toFixed(2),
          (m.debts / 100).toFixed(2),
          (m.net_worth / 100).toFixed(2),
          m.age_of_money ?? '',
        ])
      );
    }
  };

  const openAccounts = useMemo(() => accounts.filter((a) => a.closed === 0), [accounts]);

  return (
    <div className="flex flex-col h-full min-h-0">
      {/* Reflect Top Bar */}
      <header className="money-reflect-header money-page-header shrink-0 bg-money-paper border-b border-money-line px-4 sm:px-5 md:px-6 pt-3">
        <div className="money-reflect-title w-full flex flex-wrap items-center justify-between gap-3 pb-3">
          <div>
            <h1 className="money-page-title text-lg md:text-xl font-extrabold tracking-tight text-money-ink">
              Reflect
            </h1>
            <p className="text-xs text-money-muted mt-0.5">
              Spending pace, multi-month trends, merchant intelligence, cash-flow Sankey, and net worth
            </p>
          </div>

          {/* Global Filters & Export Actions */}
          <div className="money-print-hide flex flex-wrap items-center gap-2">
            {tab !== 'networth' && (
              <select
                aria-label="Account filter"
                value={accountFilter}
                onChange={(e) => setAccountFilter(e.target.value)}
                className="h-8 px-2.5 rounded-xl bg-money-inset border border-money-line text-xs font-semibold text-money-ink outline-none focus:border-money-focus cursor-pointer"
              >
                <option value="on_budget">On-Budget Accounts</option>
                <option value="all">All Accounts (incl. Tracking)</option>
                <option value="tracking">Tracking Accounts Only</option>
                {openAccounts.length > 0 && (
                  <optgroup label="Individual Accounts">
                    {openAccounts.map((a) => (
                      <option key={a.id} value={`acc:${a.id}`}>
                        {a.name}
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>
            )}

            {tab !== 'networth' && householdUsers.length > 1 && (
              <div className="inline-flex items-center gap-1 h-8 px-2 rounded-xl bg-money-inset border border-money-line">
                <Users className="w-3.5 h-3.5 text-money-muted shrink-0" />
                <select
                  aria-label="Household member filter"
                  value={memberFilter}
                  onChange={(e) => setMemberFilter(e.target.value)}
                  className="bg-transparent text-xs font-semibold text-money-ink outline-none cursor-pointer"
                >
                  <option value="">All Members</option>
                  {householdUsers.map((u) => (
                    <option key={u.id} value={String(u.id)}>
                      {u.display_name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <button
              type="button"
              onClick={handleExportCsv}
              title="Export active report to CSV"
              className="h-8 px-2.5 rounded-xl bg-money-paper border border-money-line hover:border-money-focus/60 text-xs font-bold text-money-ink-secondary inline-flex items-center gap-1.5 transition cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-money-accent" />
              <span className="hidden sm:inline">CSV</span>
            </button>

            <button
              type="button"
              onClick={() => window.print()}
              title="Print or save PDF snapshot"
              className="h-8 px-2.5 rounded-xl bg-money-paper border border-money-line hover:border-money-focus/60 text-xs font-bold text-money-ink-secondary inline-flex items-center gap-1.5 transition cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5 text-money-accent" />
              <span className="hidden sm:inline">Snapshot</span>
            </button>
          </div>
        </div>

        {/* 5 Reflect Views */}
        <div
          className="money-reflect-tabs no-scrollbar flex items-center gap-5 text-sm font-semibold overflow-x-auto"
          aria-label="Reflect views"
        >
          {(
            [
              { id: 'spending', label: 'Spending' },
              { id: 'trends', label: 'Trends & Variance' },
              { id: 'payees', label: 'Payees & Bills' },
              { id: 'cashflow', label: 'Cash Flow' },
              { id: 'networth', label: 'Net Worth' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              aria-pressed={tab === t.id}
              className={`pb-2.5 border-b-2 whitespace-nowrap transition cursor-pointer ${
                tab === t.id
                  ? 'border-money-focus text-money-accent'
                  : 'border-transparent text-money-muted hover:text-money-ink'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </header>

      <div className="money-page-surface money-workspace-gutter flex-1 overflow-y-auto bg-money-canvas px-4 py-4 sm:px-5 md:px-6 md:py-5">
        <div className="money-report-content max-w-[84rem] mx-auto space-y-4">
          {/* Automated Plain-English Insights Strip */}
          {automatedInsights.length > 0 && (
            <div className="no-scrollbar flex items-center gap-2 overflow-x-auto sm:flex-wrap pb-0.5">
              <span className="inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-money-muted mr-1 shrink-0">
                <Sparkles className="w-3.5 h-3.5 text-money-accent" />
                Insights
              </span>
              {automatedInsights.map((chip) => (
                <span
                  key={chip.key}
                  className={`px-2.5 py-1 rounded-full text-xs font-semibold tabular-nums border whitespace-nowrap shrink-0 ${
                    chip.tone === 'positive'
                      ? 'bg-money-positive-soft/75 border-money-positive/25 text-money-positive-ink'
                      : chip.tone === 'caution'
                        ? 'bg-money-caution-soft/75 border-money-caution/25 text-money-caution-ink'
                        : 'bg-money-paper border-money-line text-money-ink-secondary'
                  }`}
                >
                  {chip.text}
                </span>
              ))}
            </div>
          )}

          {/* Shared Date Window Bar for Spending & Payees */}
          {(tab === 'spending' || tab === 'payees') && (
            <div className="money-print-hide flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-2">
                {datePreset === 'month' && (
                  <div className="flex items-center gap-1.5 mr-1">
                    <button
                      type="button"
                      onClick={() => {
                        setDrill(null);
                        setMonth((m) => shiftMonth(m, -1));
                      }}
                      className="h-9 w-9 rounded-xl bg-money-paper border border-money-line hover:bg-money-inset flex items-center justify-center cursor-pointer"
                      aria-label="Previous month"
                    >
                      <ChevronLeft className="w-4 h-4 text-money-accent" />
                    </button>
                    <span className="font-extrabold text-sm min-w-[140px] text-center text-money-ink">
                      {formatMonthLabel(month)}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setDrill(null);
                        setMonth((m) => shiftMonth(m, 1));
                      }}
                      className="h-9 w-9 rounded-xl bg-money-paper border border-money-line hover:bg-money-inset flex items-center justify-center cursor-pointer"
                      aria-label="Next month"
                    >
                      <ChevronRight className="w-4 h-4 text-money-accent" />
                    </button>
                    {!isCurrentMonth && (
                      <button
                        type="button"
                        onClick={() => {
                          setDrill(null);
                          setMonth(getCurrentMonth());
                        }}
                        className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-money-accent-soft text-money-accent hover:brightness-95 transition cursor-pointer"
                      >
                        Today
                      </button>
                    )}
                  </div>
                )}

                <div className="no-scrollbar inline-flex items-center rounded-xl bg-money-inset border border-money-line p-0.5 text-xs font-semibold overflow-x-auto max-w-full">
                  {(
                    [
                      { id: 'month', label: 'Month' },
                      { id: '3m', label: 'Last 3M' },
                      { id: 'ytd', label: 'YTD' },
                      { id: '12m', label: 'Last 12M' },
                      { id: 'all', label: 'All Time' },
                      { id: 'custom', label: 'Custom' },
                    ] as const
                  ).map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        setDrill(null);
                        setDatePreset(p.id);
                      }}
                      className={`px-2.5 py-1 rounded-[9px] transition cursor-pointer ${
                        datePreset === p.id
                          ? 'bg-money-elevated text-money-ink shadow-2xs'
                          : 'text-money-muted hover:text-money-ink'
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>

                {datePreset === 'custom' && (
                  <div className="flex items-center gap-1.5 text-xs">
                    <input
                      type="date"
                      value={customStart}
                      onChange={(e) => setCustomStart(e.target.value)}
                      className="h-8 px-2 rounded-lg bg-money-paper border border-money-line text-xs text-money-ink"
                    />
                    <span className="text-money-muted">to</span>
                    <input
                      type="date"
                      value={customEnd}
                      onChange={(e) => setCustomEnd(e.target.value)}
                      className="h-8 px-2 rounded-lg bg-money-paper border border-money-line text-xs text-money-ink"
                    />
                  </div>
                )}
              </div>

              {tab === 'spending' && (
                <div className="flex rounded-xl bg-money-inset border border-money-line p-0.5 text-xs font-semibold">
                  <button
                    type="button"
                    onClick={() => setSpendingGroupBy('category')}
                    className={`px-3 py-1 rounded-[9px] transition cursor-pointer ${
                      spendingGroupBy === 'category'
                        ? 'bg-money-elevated text-money-ink shadow-2xs'
                        : 'text-money-muted hover:text-money-ink'
                    }`}
                  >
                    By Category
                  </button>
                  <button
                    type="button"
                    onClick={() => setSpendingGroupBy('group')}
                    className={`px-3 py-1 rounded-[9px] transition cursor-pointer ${
                      spendingGroupBy === 'group'
                        ? 'bg-money-elevated text-money-ink shadow-2xs'
                        : 'text-money-muted hover:text-money-ink'
                    }`}
                  >
                    By Group
                  </button>
                </div>
              )}
            </div>
          )}

          {/* =========================================================
              TAB 1: SPENDING BREAKDOWN + BURN CURVE + DAILY HEATMAP
             ========================================================= */}
          {tab === 'spending' && (
            <div className="space-y-4">
              {/* Touch-Friendly Comparison Bar (Single-Month Mode) */}
              {datePreset === 'month' && (
                <div className="money-print-hide money-card flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-money-line bg-money-paper px-3.5 py-2.5 text-xs">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="inline-flex items-center gap-1.5 font-bold text-money-ink-secondary mr-1">
                      <Pin className="size-3.5 text-money-accent" />
                      Compare
                    </span>
                    {(
                      [
                        { label: 'Prev Month', target: shiftMonth(month, -1) },
                        { label: '3M Ago', target: shiftMonth(month, -3) },
                        { label: '1Y Ago', target: shiftMonth(month, -12) },
                      ] as const
                    ).map((preset) => {
                      const active = baselineMonth === preset.target;
                      return (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() => {
                            if (active) {
                              setBaselineMonth(null);
                              setBaseline(null);
                            } else {
                              setBaseline(null);
                              setBaselineMonth(preset.target);
                            }
                          }}
                          className={`min-h-8 px-2.5 rounded-lg font-semibold transition cursor-pointer ${
                            active
                              ? 'bg-money-primary text-white shadow-2xs'
                              : 'bg-money-field hover:bg-money-inset border border-money-line text-money-ink-secondary'
                          }`}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                    {baselineMonth !== month && (
                      <button
                        type="button"
                        onClick={() => {
                          setBaseline(currentSpending);
                          setBaselineMonth(month);
                        }}
                        className="min-h-8 px-2.5 rounded-lg font-semibold text-money-accent hover:bg-money-accent-soft transition cursor-pointer"
                      >
                        Pin {formatShortMonth(month)}
                      </button>
                    )}
                  </div>

                  {baselineMonth && (
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="inline-flex items-center gap-1 rounded-lg bg-money-inset border border-money-line p-0.5">
                        <button
                          type="button"
                          onClick={() => {
                            setBaseline(null);
                            setBaselineMonth((m) => shiftMonth(m ?? month, -1));
                          }}
                          aria-label="Previous comparison month"
                          className="grid size-7 place-items-center rounded-md hover:bg-money-elevated text-money-accent cursor-pointer"
                        >
                          <ChevronLeft className="size-3.5" />
                        </button>
                        <span className="px-1.5 font-bold text-money-ink tabular-nums">
                          {formatMonthLabel(baselineMonth)}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setBaseline(null);
                            setBaselineMonth((m) => shiftMonth(m ?? month, 1));
                          }}
                          aria-label="Next comparison month"
                          className="grid size-7 place-items-center rounded-md hover:bg-money-elevated text-money-accent cursor-pointer"
                        >
                          <ChevronRight className="size-3.5" />
                        </button>
                      </div>

                      {baselineError && (
                        <span role="alert" className="font-semibold text-money-danger-ink">
                          Unavailable
                        </span>
                      )}
                      {pinnedSpending && currentSpending && baselineMonth !== month && (
                        <span
                          className={`px-2 py-1 rounded-lg font-bold tabular-nums ${
                            totalSpent - pinnedSpending.total_spent > 0
                              ? 'bg-money-danger-soft text-money-danger-ink'
                              : totalSpent - pinnedSpending.total_spent < 0
                                ? 'bg-money-positive-soft text-money-positive-ink'
                                : 'bg-money-inset text-money-ink-secondary'
                          }`}
                        >
                          {formatCurrency(totalSpent - pinnedSpending.total_spent, {
                            showSign: true,
                          })}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setBaselineMonth(null);
                          setBaseline(null);
                        }}
                        aria-label="Clear comparison"
                        className="grid size-8 place-items-center rounded-lg text-money-muted hover:bg-money-inset hover:text-money-ink cursor-pointer"
                      >
                        <X className="size-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              )}

              {spendingError && (
                <p role="alert" className="text-sm text-money-danger-ink">
                  {spendingError}
                </p>
              )}

              {/* KPI Strip: Hero Total Spent + 2-column Top/Daily Avg on iPhone (< sm), 3-column on sm+ */}
              <div className="money-report-metrics grid grid-cols-2 sm:grid-cols-3 gap-2.5 sm:gap-3">
                <div className="money-report-card col-span-2 sm:col-span-1 p-4 rounded-2xl bg-money-paper border border-money-line">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-money-muted">
                    Total Spent ({dateWindow.label})
                  </div>
                  <div className="text-xl sm:text-xl font-extrabold tabular-nums mt-1 text-money-ink">
                    <HeroAmount cents={totalSpent} />
                  </div>
                </div>
                <div className="money-report-card p-3.5 sm:p-4 rounded-2xl bg-money-paper border border-money-line">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-money-muted">
                    Top {spendingGroupBy === 'group' ? 'Group' : 'Category'}
                  </div>
                  <div className="text-sm sm:text-base font-bold truncate mt-1 text-money-ink">
                    {topSpendingItem ? topSpendingItem.name : '—'}
                  </div>
                  {topSpendingItem && (
                    <div className="text-[11px] font-semibold text-money-muted tabular-nums">
                      {formatCurrency(topSpendingItem.value)}
                    </div>
                  )}
                </div>
                <div className="money-report-card p-3.5 sm:p-4 rounded-2xl bg-money-paper border border-money-line">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-money-muted">
                    Daily Average
                  </div>
                  <div className="text-lg sm:text-xl font-extrabold tabular-nums mt-1 text-money-ink">
                    <HeroAmount cents={dailyAvgSpent} />
                  </div>
                </div>
              </div>

              {/* Cumulative Daily Spending Pace ("Burn Curve") in Month Mode */}
              {datePreset === 'month' && (
                <ReflectBurnCurve
                  pace={pace?.month === month ? pace : null}
                  loading={paceLoading}
                />
              )}

              {/* Share of Spending Donut + Breakdown + Drill-Down */}
              <div
                data-detail={Boolean(drill)}
                className={`money-spending-layout grid grid-cols-1 gap-4 min-[700px]:grid-cols-2 ${
                  drill ? 'lg:grid-cols-3' : ''
                }`}
              >
                <div className="money-report-card p-5 rounded-2xl bg-money-paper border border-money-line">
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-money-muted">
                      Share of Spending
                    </span>
                    {spendingItems.length > 0 && (
                      <span className="text-[11px] text-money-muted">Tap slice to inspect</span>
                    )}
                  </div>

                  {!currentSpending && !spendingError ? (
                    <ChartAreaSkeleton heightClass="h-60" />
                  ) : spendingItems.length === 0 ? (
                    <EmptyState
                      compact
                      icon={<PieChartIcon className="w-4 h-4" />}
                      title={spendingError ? 'Spending unavailable' : 'No spending recorded'}
                      description={
                        spendingError || `No category outflows were recorded in ${dateWindow.label}.`
                      }
                      className="h-60"
                    />
                  ) : (
                    <div className="money-spending-chart relative h-64">
                      {(() => {
                        const activeSlice =
                          drill !== null && !drill.date
                            ? spendingItems.find(
                                (it) =>
                                  it.categoryId === drill.categoryId &&
                                  it.groupId === drill.groupId
                              ) ?? null
                            : null;
                        const activePct =
                          activeSlice && totalSpent > 0
                            ? ((activeSlice.value / totalSpent) * 100).toFixed(1)
                            : null;
                        return (
                          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-12 text-center">
                            {activeSlice ? (
                              <>
                                <span className="inline-flex items-center gap-1 max-w-[128px] text-[11px] font-bold text-money-ink-secondary">
                                  <span
                                    className="h-2 w-2 rounded-full shrink-0"
                                    style={{ backgroundColor: getSeriesColor(activeSlice.id) }}
                                  />
                                  <span className="truncate">{activeSlice.name}</span>
                                </span>
                                <span className="mt-0.5 text-base sm:text-lg font-extrabold tabular-nums tracking-tight text-money-ink">
                                  {formatCurrency(activeSlice.value)}
                                </span>
                                {activePct && (
                                  <span className="text-[11px] font-semibold tabular-nums text-money-muted">
                                    {activePct}% of total
                                  </span>
                                )}
                              </>
                            ) : (
                              <>
                                <span className="text-[10px] font-bold uppercase tracking-wider text-money-muted">
                                  Total Spent
                                </span>
                                <span className="mt-0.5 text-base sm:text-lg font-extrabold tabular-nums tracking-tight text-money-ink">
                                  {formatCurrency(totalSpent)}
                                </span>
                                <span className="text-[11px] text-money-muted">
                                  {spendingItems.length}{' '}
                                  {spendingGroupBy === 'group'
                                    ? spendingItems.length === 1
                                      ? 'group'
                                      : 'groups'
                                    : spendingItems.length === 1
                                      ? 'category'
                                      : 'categories'}
                                </span>
                              </>
                            )}
                          </div>
                        );
                      })()}
                      <ResponsiveContainer width="100%" height="100%">
                        <PieChart>
                          <Pie
                            data={spendingItems}
                            dataKey="value"
                            nameKey="name"
                            innerRadius="55%"
                            outerRadius="80%"
                            paddingAngle={2}
                            isAnimationActive={false}
                            onClick={(_, index) => {
                              const entry = spendingItems[index];
                              if (entry) selectDrill(entry.groupId, entry.categoryId);
                            }}
                            className="cursor-pointer"
                          >
                            {spendingItems.map((entry) => {
                              const isSelected =
                                drill !== null &&
                                !drill.date &&
                                drill.categoryId === entry.categoryId &&
                                drill.groupId === entry.groupId;
                              const dimmed = drill !== null && !drill.date && !isSelected;
                              return (
                                <Cell
                                  key={entry.id}
                                  fill={getSeriesColor(entry.id)}
                                  fillOpacity={dimmed ? 0.35 : 1}
                                  strokeWidth={isSelected ? 2 : 1}
                                />
                              );
                            })}
                          </Pie>
                          <Tooltip content={<ReportTooltip unit="cents" />} />
                        </PieChart>
                      </ResponsiveContainer>
                    </div>
                  )}
                </div>

                <div className="money-report-card rounded-2xl bg-money-paper border border-money-line overflow-hidden">
                  <div className="px-4 py-3 bg-money-inset border-b border-money-line flex items-center justify-between">
                    <span className="font-bold text-xs uppercase tracking-wider text-money-muted">
                      Breakdown
                    </span>
                    {spendingItems.length > 0 && (
                      <span className="text-[11px] text-money-muted">Tap row to view activity</span>
                    )}
                  </div>
                  {!currentSpending && !spendingError ? (
                    <TransactionListSkeleton rows={4} />
                  ) : spendingItems.length === 0 ? (
                    <EmptyState
                      compact
                      icon={<PieChartIcon className="w-4 h-4" />}
                      title="Nothing to break down"
                      description="Record expenses in this period to inspect category shares."
                    />
                  ) : (
                    <div className="divide-y divide-money-divider max-h-80 overflow-y-auto">
                      {spendingItems.map((item) => {
                        const pctNum = totalSpent > 0 ? (item.value / totalSpent) * 100 : 0;
                        const color = getSeriesColor(item.id);
                        const selected =
                          drill !== null &&
                          !drill.date &&
                          drill.categoryId === item.categoryId &&
                          drill.groupId === item.groupId;
                        return (
                          <button
                            type="button"
                            key={item.id}
                            aria-pressed={selected}
                            onClick={() => selectDrill(item.groupId, item.categoryId)}
                            className="w-full px-4 py-2.5 text-left space-y-1.5 hover:bg-money-inset/60 aria-pressed:bg-money-accent-soft transition cursor-pointer"
                          >
                            <div className="flex items-center justify-between gap-2 text-sm">
                              <div className="flex items-center gap-2.5 min-w-0">
                                <span
                                  className="h-3 w-3 rounded-full shrink-0"
                                  style={{ backgroundColor: color }}
                                />
                                <div className="min-w-0">
                                  <div className="truncate font-semibold text-money-ink flex items-center gap-1">
                                    <span className="truncate">{item.name}</span>
                                    <ChevronDown
                                      aria-hidden="true"
                                      className="size-3 shrink-0 text-money-muted"
                                    />
                                  </div>
                                  {item.subtitle && (
                                    <div className="text-[11px] text-money-muted truncate">
                                      {item.subtitle}
                                    </div>
                                  )}
                                </div>
                              </div>
                              <div className="flex items-center gap-2.5 shrink-0 tabular-nums">
                                <span className="text-xs text-money-muted">{pctNum.toFixed(1)}%</span>
                                <span className="font-bold text-money-ink">
                                  {formatCurrency(item.value)}
                                </span>
                              </div>
                            </div>
                            <div className="h-1.5 w-full rounded-full bg-money-inset overflow-hidden">
                              <div
                                className="h-full rounded-full transition-all duration-300"
                                style={{
                                  width: `${Math.min(100, pctNum)}%`,
                                  backgroundColor: color,
                                }}
                              />
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {drill && (
                  <section
                    ref={detailRef}
                    className="money-panel money-spending-detail money-report-card rounded-2xl border border-money-line bg-money-paper p-4 min-[700px]:col-span-2 lg:col-span-1"
                    aria-label="Spending detail"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-money-muted">
                          {drillDate ? formatDateShort(drillDate) : dateWindow.label}
                        </p>
                        <h2 className="break-words text-base font-bold text-money-ink">
                          {drillDate
                            ? `Daily Activity · ${formatDateShort(drillDate)}`
                            : selectedCategory?.category_name ??
                              selectedGroup?.group_name ??
                              'Spending detail'}
                        </h2>
                      </div>
                      <button
                        type="button"
                        onClick={() => setDrill(null)}
                        aria-label="Close spending detail"
                        className="grid size-9 shrink-0 place-items-center rounded-lg hover:bg-money-inset cursor-pointer"
                      >
                        <X className="size-4" />
                      </button>
                    </div>

                    {!drillDate && pinnedSpending && (
                      <p className="mt-2 text-xs tabular-nums text-money-ink-secondary">
                        {formatCurrency(
                          (drillCategoryId
                            ? selectedCategory?.spent ?? 0
                            : selectedGroup?.spent ?? 0) -
                            (drillCategoryId
                              ? pinnedCategory?.spent ?? 0
                              : pinnedGroup?.spent ?? 0),
                          { showSign: true }
                        )}{' '}
                        vs. {formatMonthLabel(baselineMonth!)}
                      </p>
                    )}

                    {!drillDate &&
                      drillCategoryId &&
                      drill.groupId !== null &&
                      spendingGroupBy === 'group' && (
                        <button
                          type="button"
                          onClick={() => selectDrill(drill.groupId, null)}
                          className="mt-2 text-xs font-semibold text-money-accent cursor-pointer"
                        >
                          Back to categories
                        </button>
                      )}

                    {drillCategoryId || drillDate ? (
                      <div className="mt-3">
                        {detailStatus === 'loading' && <TransactionListSkeleton rows={3} />}
                        {detailStatus === 'error' && (
                          <p role="alert" className="text-sm text-money-danger-ink">
                            Could not load transactions.
                          </p>
                        )}
                        {detailStatus === 'ready' && (
                          <>
                            {drillRows.length === 0 && (
                              <p className="text-sm text-money-muted">
                                No transactions recorded for this selection.
                              </p>
                            )}
                            <ul className="max-h-[19rem] divide-y divide-money-divider overflow-y-auto">
                              {drillRows.map((transaction) => (
                                <li
                                  key={transaction.id}
                                  className="flex items-start justify-between gap-2 py-2 text-sm"
                                >
                                  <div className="min-w-0">
                                    <p className="truncate font-semibold text-money-ink">
                                      {transaction.payee || 'Transaction'}
                                    </p>
                                    <p className="text-xs text-money-muted">
                                      {formatDateShort(transaction.date)}
                                      {transaction.category_name
                                        ? ` · ${transaction.category_name}`
                                        : ''}
                                    </p>
                                  </div>
                                  <span className="shrink-0 font-bold tabular-nums text-money-ink">
                                    {formatCurrency(
                                      transaction.is_split && drillCategoryId
                                        ? transaction.splits
                                            .filter((s) => s.category_id === drillCategoryId)
                                            .reduce((sum, s) => sum + s.amount, 0)
                                        : transaction.amount
                                    )}
                                  </span>
                                </li>
                              ))}
                            </ul>
                            {drillRows.length === detailLimit && detailLimit < 1000 && (
                              <button
                                type="button"
                                onClick={() =>
                                  setDetailLimit((limit) => Math.min(limit + 25, 1000))
                                }
                                className="mt-2 text-sm font-semibold text-money-accent cursor-pointer"
                              >
                                Load more
                              </button>
                            )}
                          </>
                        )}
                        {onFilterCategory && drillCategoryId && datePreset === 'month' && (
                          <button
                            type="button"
                            onClick={() => onFilterCategory(drillCategoryId, month)}
                            className="mt-3 inline-flex items-center gap-1 min-h-9 text-sm font-semibold text-money-accent cursor-pointer"
                          >
                            Open in Activity <ExternalLink className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    ) : (
                      <ul className="mt-3 divide-y divide-money-divider">
                        {groupCategories.map((entry) => (
                          <li key={entry.category_id}>
                            <button
                              type="button"
                              onClick={() => selectDrill(entry.group_id, entry.category_id)}
                              className="flex min-h-10 w-full justify-between gap-2 rounded-lg px-2 py-2 text-left text-sm hover:bg-money-inset cursor-pointer"
                            >
                              <span>{entry.category_name}</span>
                              <span className="shrink-0 font-semibold tabular-nums">
                                {formatCurrency(entry.spent)}
                              </span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>
                )}
              </div>

              {/* Daily Spending Heatmap & No-Spend Streak (Month Mode) */}
              {datePreset === 'month' && currentSpending && (
                <ReflectDailyHeatmap
                  month={month}
                  daily={currentSpending.daily || []}
                  stats={currentSpending.heatmap_stats}
                  selectedDate={drillDate}
                  onSelectDate={selectHeatmapDate}
                />
              )}
            </div>
          )}

          {/* =========================================================
              TAB 2: MULTI-MONTH TRENDS & PLAN VS. REALITY VARIANCE
             ========================================================= */}
          {tab === 'trends' && (
            <div className="space-y-4">
              <div className="money-print-hide flex justify-end">
                <div className="inline-flex rounded-xl bg-money-inset border border-money-line p-0.5 text-xs font-semibold">
                  {(
                    [
                      { id: '3', label: 'Last 3M' },
                      { id: '6', label: 'Last 6M' },
                      { id: '12', label: 'Last 12M' },
                      { id: 'ytd', label: 'YTD' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setRangeMode(opt.id)}
                      className={`px-3 py-1 rounded-[9px] transition cursor-pointer ${
                        rangeMode === opt.id
                          ? 'bg-money-elevated text-money-ink shadow-2xs'
                          : 'text-money-muted hover:text-money-ink'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <ReflectTrendsExplorer
                trends={trends}
                loading={trendsLoading}
                groupBy={trendsGroupBy}
                onChangeGroupBy={setTrendsGroupBy}
              />

              <ReflectPlanVsReality trends={trends} />
            </div>
          )}

          {/* =========================================================
              TAB 3: PAYEES / MERCHANT INTELLIGENCE & FIXED VS. FLEXIBLE
             ========================================================= */}
          {tab === 'payees' && (
            <div className="space-y-4">
              {/* Fixed / Recurring vs. Discretionary Split */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className="money-report-card p-4 rounded-2xl bg-money-paper border border-money-line">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-money-muted">
                    Total Merchant Outflows ({dateWindow.label})
                  </div>
                  <div className="text-lg sm:text-xl font-extrabold mt-1 text-money-ink">
                    <HeroAmount cents={payeesReport?.total_outflow ?? 0} />
                  </div>
                  <div className="text-[11px] text-money-muted mt-0.5">
                    {payeesReport?.top_payees.length ?? 0} active payees
                  </div>
                </div>

                <div className="money-report-card p-4 rounded-2xl bg-money-paper border border-money-line">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-money-muted">
                    Fixed &amp; Recurring Bills
                  </div>
                  <div className="text-lg sm:text-xl font-extrabold mt-1 text-money-accent">
                    <HeroAmount
                      cents={payeesReport?.fixed_vs_discretionary.fixed_spent ?? 0}
                    />
                  </div>
                  <div className="text-[11px] font-semibold text-money-muted tabular-nums mt-0.5">
                    {payeesReport?.fixed_vs_discretionary.fixed_pct ?? 0}% of spend (
                    {payeesReport?.fixed_vs_discretionary.fixed_tx_count ?? 0} tx)
                  </div>
                </div>

                <div className="money-report-card p-4 rounded-2xl bg-money-paper border border-money-line">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-money-muted">
                    Flexible &amp; Discretionary
                  </div>
                  <div className="text-lg sm:text-xl font-extrabold mt-1 text-money-ink">
                    <HeroAmount
                      cents={payeesReport?.fixed_vs_discretionary.discretionary_spent ?? 0}
                    />
                  </div>
                  <div className="text-[11px] font-semibold text-money-muted tabular-nums mt-0.5">
                    {payeesReport?.fixed_vs_discretionary.discretionary_pct ?? 0}% of spend (
                    {payeesReport?.fixed_vs_discretionary.discretionary_tx_count ?? 0} tx)
                  </div>
                </div>
              </div>

              {payeesReport && payeesReport.total_outflow > 0 && (
                <div className="money-report-card px-4 py-3 rounded-2xl bg-money-paper border border-money-line space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-bold tabular-nums">
                    <span className="text-money-accent">
                      Fixed &amp; Recurring {payeesReport.fixed_vs_discretionary.fixed_pct}%
                    </span>
                    <span className="text-money-ink-secondary">
                      Flexible / Discretionary {payeesReport.fixed_vs_discretionary.discretionary_pct}%
                    </span>
                  </div>
                  <div className="h-2.5 w-full rounded-full bg-money-inset overflow-hidden flex">
                    {payeesReport.fixed_vs_discretionary.fixed_pct > 0 && (
                      <div
                        className="h-full bg-money-primary transition-all duration-300"
                        style={{ width: `${payeesReport.fixed_vs_discretionary.fixed_pct}%` }}
                      />
                    )}
                    {payeesReport.fixed_vs_discretionary.discretionary_pct > 0 && (
                      <div
                        className="h-full bg-amber-500/85 transition-all duration-300"
                        style={{
                          width: `${payeesReport.fixed_vs_discretionary.discretionary_pct}%`,
                        }}
                      />
                    )}
                  </div>
                </div>
              )}

              {/* Top Payees Leaderboard */}
              <section className="money-report-card rounded-2xl bg-money-paper border border-money-line overflow-hidden">
                <div className="px-4 py-3 bg-money-inset border-b border-money-line flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-money-muted flex items-center gap-1.5">
                    <Store className="w-3.5 h-3.5 text-money-accent" />
                    Top Payees &amp; Merchants ({dateWindow.label})
                  </span>
                  {onFilterPayee && (
                    <span className="text-[11px] text-money-muted">Tap row to open in Activity</span>
                  )}
                </div>

                {payeesLoading && !payeesReport ? (
                  <TransactionListSkeleton rows={6} />
                ) : !payeesReport || payeesReport.top_payees.length === 0 ? (
                  <EmptyState
                    icon={<Store className="w-5 h-5" />}
                    title="No merchant spending in this period"
                    description="Record purchases to see your top merchants, visit frequency, and average ticket size."
                  />
                ) : (
                  <div className="divide-y divide-money-divider">
                    {payeesReport.top_payees.map((p, idx) => {
                      const topMax = payeesReport.top_payees[0]?.total_spent || 1;
                      const barPct = Math.max(3, Math.round((p.total_spent / topMax) * 100));
                      return (
                        <div
                          key={p.payee}
                          onClick={() => onFilterPayee?.(p.payee)}
                          className={`px-4 py-3 space-y-1.5 transition ${
                            onFilterPayee ? 'hover:bg-money-inset/60 cursor-pointer' : ''
                          }`}
                        >
                          <div className="flex items-center justify-between gap-3">
                            <div className="flex items-center gap-3 min-w-0">
                              <span className="w-5 text-xs font-bold tabular-nums text-money-muted text-right shrink-0">
                                {idx + 1}
                              </span>
                              <PayeeLogo
                                name={p.payee}
                                logoDomain={p.logo_domain}
                                size="md"
                              />
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="text-sm font-bold text-money-ink truncate">
                                    {p.payee}
                                  </span>
                                  {p.is_recurring && (
                                    <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-money-accent-soft text-money-accent text-[10px] font-bold">
                                      <Repeat className="w-2.5 h-2.5" /> Recurring
                                    </span>
                                  )}
                                </div>
                                <div className="text-xs text-money-muted truncate">
                                  {p.tx_count} visit{p.tx_count === 1 ? '' : 's'} · Avg{' '}
                                  <span className="tabular-nums font-semibold">
                                    {formatCurrency(p.avg_spent)}
                                  </span>
                                  {p.top_category_name ? ` · ${p.top_category_name}` : ''}
                                </div>
                              </div>
                            </div>

                            <div className="text-right shrink-0 tabular-nums">
                              <div className="text-sm font-extrabold text-money-ink">
                                {formatCurrency(p.total_spent)}
                              </div>
                              <div className="text-[11px] font-semibold text-money-muted">
                                {p.share_pct}% of spend
                              </div>
                            </div>
                          </div>

                          <div className="pl-8">
                            <div className="h-1.5 w-full rounded-full bg-money-inset overflow-hidden">
                              <div
                                className="h-full rounded-full bg-money-primary/80 transition-all duration-300"
                                style={{ width: `${barPct}%` }}
                              />
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            </div>
          )}

          {/* =========================================================
              TAB 4: INCOME VS. EXPENSE + SANKEY + YNAB P&L MATRIX
             ========================================================= */}
          {tab === 'cashflow' && (
            <div className="space-y-4">
              <div className="money-print-hide flex justify-end">
                <div className="inline-flex rounded-xl bg-money-inset border border-money-line p-0.5 text-xs font-semibold">
                  {(
                    [
                      { id: '3', label: 'Last 3M' },
                      { id: '6', label: 'Last 6M' },
                      { id: '12', label: 'Last 12M' },
                      { id: 'ytd', label: 'YTD' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setRangeMode(opt.id)}
                      className={`px-3 py-1 rounded-[9px] transition cursor-pointer ${
                        rangeMode === opt.id
                          ? 'bg-money-elevated text-money-ink shadow-2xs'
                          : 'text-money-muted hover:text-money-ink'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Cash Flow KPI Strip: 2-column + Hero Savings Rate on iPhone (< sm), 3-column on sm+ */}
              <div className="money-report-metrics grid grid-cols-2 sm:grid-cols-3 gap-2.5 sm:gap-3">
                <div className="money-report-card p-3.5 sm:p-4 rounded-2xl bg-money-paper border border-money-line">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-money-muted">
                    Avg Monthly Income
                  </div>
                  <div className="text-lg sm:text-xl font-extrabold tabular-nums mt-1 text-money-positive-ink">
                    <HeroAmount cents={cfAvgIncome} />
                  </div>
                </div>
                <div className="money-report-card p-3.5 sm:p-4 rounded-2xl bg-money-paper border border-money-line">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-money-muted">
                    Avg Monthly Expense
                  </div>
                  <div className="text-lg sm:text-xl font-extrabold tabular-nums mt-1 text-money-ink">
                    <HeroAmount cents={cfAvgExpense} />
                  </div>
                </div>
                <div className="money-report-card col-span-2 sm:col-span-1 px-4 py-3 sm:p-4 rounded-2xl bg-money-paper border border-money-line flex sm:block items-center justify-between">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-money-muted">
                    Savings Rate
                  </div>
                  <div
                    className={`text-lg sm:text-xl font-extrabold tabular-nums sm:mt-1 ${
                      savingsRate === null
                        ? 'text-money-muted'
                        : savingsRate >= 0
                          ? 'text-money-positive-ink'
                          : 'text-money-danger-ink'
                    }`}
                  >
                    {savingsRate === null ? '—' : `${savingsRate}%`}
                  </div>
                </div>
              </div>

              {/* Cash-Flow Sankey Diagram */}
              {cashflowDetail && (
                <ReflectCashFlowSankey
                  sankey={cashflowDetail.sankey}
                  monthList={cashflowDetail.month_list}
                  selectedSankeyMonth={sankeyMonth}
                  onSelectSankeyMonth={setSankeyMonth}
                />
              )}

              {/* Monthly Income vs Expense + Net Cash Flow Line */}
              <div className="money-report-card p-5 rounded-2xl bg-money-paper border border-money-line space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-money-muted">
                    Monthly Income, Expense &amp; Net Flow
                  </span>
                  <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-money-positive-soft text-money-positive-ink">
                      <span className="size-2 rounded-full bg-money-positive" />
                      Income
                    </span>
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-money-danger-soft text-money-danger-ink">
                      <span className="size-2 rounded-full bg-money-danger" />
                      Expense
                    </span>
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-money-accent-soft text-money-accent">
                      <span className="size-2 rounded-full bg-money-primary" />
                      Net Flow
                    </span>
                  </div>
                </div>
                {!cashflow ? (
                  <ChartAreaSkeleton heightClass="h-72" />
                ) : (
                  <div className="money-trend-chart h-72">
                    <ResponsiveContainer width="100%" height="100%">
                      <ComposedChart
                        barGap={6}
                        data={cfMonths.map((m) => ({
                          ...m,
                          label: formatShortMonth(m.month),
                          incomeDollars: m.income / 100,
                          expenseDollars: m.expense / 100,
                          netDollars: m.net / 100,
                        }))}
                      >
                        <defs>
                          <linearGradient id="moneyIncomeGrad" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor="var(--money-positive)" stopOpacity={0.95} />
                            <stop offset="100%" stopColor="var(--money-positive)" stopOpacity={0.68} />
                          </linearGradient>
                          <linearGradient id="moneyExpenseGrad" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor="var(--money-danger)" stopOpacity={0.95} />
                            <stop offset="100%" stopColor="var(--money-danger)" stopOpacity={0.68} />
                          </linearGradient>
                        </defs>
                        <CartesianGrid
                          strokeDasharray="3 4"
                          vertical={false}
                          stroke="var(--money-line)"
                          strokeOpacity={0.7}
                        />
                        <XAxis
                          dataKey="label"
                          axisLine={false}
                          tickLine={false}
                          tick={{ fontSize: 11, fill: 'var(--money-muted)' }}
                        />
                        <YAxis
                          axisLine={false}
                          tickLine={false}
                          width={54}
                          tick={{ fontSize: 11, fill: 'var(--money-muted)' }}
                          tickFormatter={(v) => formatCompactCurrency(Math.round(Number(v) * 100))}
                        />
                        <Tooltip
                          cursor={{ fill: 'var(--money-inset)', opacity: 0.55 }}
                          content={<ReportTooltip unit="dollars" />}
                        />
                        <Bar
                          dataKey="incomeDollars"
                          name="Income"
                          fill="url(#moneyIncomeGrad)"
                          radius={[6, 6, 0, 0]}
                          maxBarSize={34}
                          isAnimationActive={false}
                        />
                        <Bar
                          dataKey="expenseDollars"
                          name="Expense"
                          fill="url(#moneyExpenseGrad)"
                          radius={[6, 6, 0, 0]}
                          maxBarSize={34}
                          isAnimationActive={false}
                          className="cursor-pointer"
                          onClick={(_, index) => {
                            if (cfMonths[index]) showSpendingMonth(cfMonths[index].month);
                          }}
                        />
                        <Line
                          type="monotone"
                          dataKey="netDollars"
                          name="Net Flow"
                          stroke="var(--money-primary)"
                          strokeWidth={2.25}
                          dot={{ r: 3.5, fill: 'var(--money-primary)' }}
                          isAnimationActive={false}
                        />
                      </ComposedChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>

              {/* Expandable YNAB Multi-Month Category × Month P&L Matrix */}
              {cashflowDetail && (
                <ReflectCashFlowMatrix
                  detail={cashflowDetail}
                  onSelectMonth={showSpendingMonth}
                  onSelectCategory={onFilterCategory}
                />
              )}
            </div>
          )}

          {/* =========================================================
              TAB 5: NET WORTH + SLICEABLE SCOPES + AGE OF MONEY + DRIVERS
             ========================================================= */}
          {tab === 'networth' && (
            <div className="space-y-4">
              {/* Account Scope Pills + Time Horizon */}
              <div className="money-print-hide flex flex-wrap items-center justify-between gap-2.5">
                <div className="no-scrollbar inline-flex items-center rounded-xl bg-money-inset border border-money-line p-0.5 text-xs font-semibold overflow-x-auto max-w-full">
                  {(
                    [
                      { id: 'all', label: 'All Accounts' },
                      { id: 'liquid', label: 'Liquid Cash' },
                      { id: 'investments', label: 'Investments & Assets' },
                      { id: 'debt', label: 'Debt Paydown' },
                      { id: 'on_budget', label: 'On-Budget Only' },
                    ] as const
                  ).map((sc) => (
                    <button
                      key={sc.id}
                      type="button"
                      onClick={() => setNwScope(sc.id)}
                      className={`px-2.5 py-1 rounded-[9px] transition cursor-pointer ${
                        nwScope === sc.id
                          ? 'bg-money-elevated text-money-ink shadow-2xs'
                          : 'text-money-muted hover:text-money-ink'
                      }`}
                    >
                      {sc.label}
                    </button>
                  ))}
                </div>

                <div className="inline-flex rounded-xl bg-money-inset border border-money-line p-0.5 text-xs font-semibold">
                  {(
                    [
                      { id: '6', label: 'Last 6M' },
                      { id: '12', label: 'Last 12M' },
                      { id: '24', label: 'Last 24M' },
                      { id: 'ytd', label: 'YTD' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setRangeMode(opt.id)}
                      className={`px-3 py-1 rounded-[9px] transition cursor-pointer ${
                        rangeMode === opt.id
                          ? 'bg-money-elevated text-money-ink shadow-2xs'
                          : 'text-money-muted hover:text-money-ink'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Net Worth, Age of Money & Days of Buffering 5-Card KPI Strip */}
              <div className="money-report-metrics grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
                <div className="money-report-card p-4 rounded-2xl bg-money-paper border border-money-line">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-money-muted">
                    Net Worth
                  </div>
                  <div
                    className={`text-lg sm:text-xl font-extrabold tabular-nums mt-1 ${
                      (latestNw?.net_worth ?? 0) >= 0
                        ? 'text-money-positive-ink'
                        : 'text-money-danger-ink'
                    }`}
                  >
                    <HeroAmount cents={latestNw?.net_worth ?? 0} />
                  </div>
                  {nwDelta !== 0 && (
                    <div
                      className={`text-[11px] font-semibold tabular-nums mt-0.5 ${
                        nwDelta > 0 ? 'text-money-positive-ink' : 'text-money-danger-ink'
                      }`}
                    >
                      {formatCurrency(nwDelta, { showSign: true })} over{' '}
                      {rangeMode === 'ytd' ? 'YTD' : `${rangeMode}M`}
                    </div>
                  )}
                </div>

                <div className="money-report-card p-4 rounded-2xl bg-money-paper border border-money-line">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-money-muted">
                    Assets
                  </div>
                  <div className="text-lg sm:text-xl font-extrabold tabular-nums mt-1 text-money-ink">
                    <HeroAmount cents={latestNw?.assets ?? 0} />
                  </div>
                </div>

                <div className="money-report-card p-4 rounded-2xl bg-money-paper border border-money-line">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-money-muted">
                    Debts
                  </div>
                  <div
                    className={`text-lg sm:text-xl font-extrabold tabular-nums mt-1 ${
                      (latestNw?.debts ?? 0) > 0 ? 'text-money-danger-ink' : 'text-money-muted'
                    }`}
                  >
                    <HeroAmount cents={latestNw?.debts ?? 0} />
                  </div>
                </div>

                <div className="money-report-card p-4 rounded-2xl bg-money-paper border border-money-line">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-money-muted flex items-center gap-1">
                    <Hourglass className="w-3 h-3 text-money-accent" />
                    <span>Age of Money</span>
                  </div>
                  <div className="text-lg sm:text-xl font-extrabold tabular-nums mt-1 text-money-accent">
                    {netWorth?.age_of_money != null ? `${netWorth.age_of_money}d` : '—'}
                  </div>
                  <div className="text-[11px] text-money-muted mt-0.5 truncate">
                    FIFO inflow velocity
                  </div>
                </div>

                <div className="money-report-card p-4 rounded-2xl bg-money-paper border border-money-line col-span-2 sm:col-span-1">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-money-muted">
                    Days of Buffering
                  </div>
                  <div className="text-lg sm:text-xl font-extrabold tabular-nums mt-1 text-money-accent">
                    {netWorth?.buffering?.days_of_buffering != null
                      ? `${netWorth.buffering.days_of_buffering}d`
                      : '—'}
                  </div>
                  {netWorth?.buffering && netWorth.buffering.daily_burn_rate > 0 && (
                    <div className="text-[11px] text-money-muted tabular-nums mt-0.5 truncate">
                      {formatCurrency(netWorth.buffering.liquid_cash)} @{' '}
                      {formatCurrency(netWorth.buffering.daily_burn_rate)}/d
                    </div>
                  )}
                </div>
              </div>

              {/* Stacked Assets vs. Debts Composition Strip */}
              {latestNw &&
                latestNw.assets + latestNw.debts > 0 &&
                (() => {
                  const totalGross = latestNw.assets + latestNw.debts;
                  const assetPct = Math.round((latestNw.assets / totalGross) * 100);
                  const debtPct = 100 - assetPct;
                  return (
                    <div className="money-report-card px-4 py-3 rounded-2xl bg-money-paper border border-money-line space-y-1.5">
                      <div className="flex items-center justify-between text-xs font-semibold tabular-nums">
                        <span className="text-money-positive-ink">
                          Assets {assetPct}% ({formatCurrency(latestNw.assets)})
                        </span>
                        <span className="text-money-danger-ink">
                          Debts {debtPct}% ({formatCurrency(latestNw.debts)})
                        </span>
                      </div>
                      <div className="h-2 w-full rounded-full bg-money-inset overflow-hidden flex">
                        {assetPct > 0 && (
                          <div
                            className="h-full bg-money-positive transition-all duration-300"
                            style={{ width: `${assetPct}%` }}
                          />
                        )}
                        {debtPct > 0 && (
                          <div
                            className="h-full bg-money-danger transition-all duration-300"
                            style={{ width: `${debtPct}%` }}
                          />
                        )}
                      </div>
                    </div>
                  );
                })()}

              {/* Net Worth Trajectory Area Chart */}
              <div className="money-report-card p-5 rounded-2xl bg-money-paper border border-money-line space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-money-muted">
                    Net Worth Trajectory
                  </span>
                  <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-money-accent-soft text-money-accent">
                      <span className="size-2 rounded-full bg-money-primary" />
                      Net Worth
                    </span>
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-money-positive-soft text-money-positive-ink">
                      <span className="size-2 rounded-full bg-money-positive" />
                      Assets
                    </span>
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-money-danger-soft text-money-danger-ink">
                      <span className="size-2 rounded-full bg-money-danger" />
                      Debts
                    </span>
                  </div>
                </div>
                {!netWorth ? (
                  <ChartAreaSkeleton heightClass="h-72" />
                ) : (
                  <div className="money-trend-chart h-72">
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
                        <defs>
                          <linearGradient id="moneyNetWorthGrad" x1="0" y1="0" x2="0" y2="1">
                            <stop
                              offset="0%"
                              stopColor="var(--money-primary)"
                              stopOpacity={0.28}
                            />
                            <stop
                              offset="100%"
                              stopColor="var(--money-primary)"
                              stopOpacity={0.02}
                            />
                          </linearGradient>
                          <linearGradient id="moneyAssetsGrad" x1="0" y1="0" x2="0" y2="1">
                            <stop
                              offset="0%"
                              stopColor="var(--money-positive)"
                              stopOpacity={0.18}
                            />
                            <stop
                              offset="100%"
                              stopColor="var(--money-positive)"
                              stopOpacity={0.0}
                            />
                          </linearGradient>
                          <linearGradient id="moneyDebtsGrad" x1="0" y1="0" x2="0" y2="1">
                            <stop
                              offset="0%"
                              stopColor="var(--money-danger)"
                              stopOpacity={0.16}
                            />
                            <stop
                              offset="100%"
                              stopColor="var(--money-danger)"
                              stopOpacity={0.0}
                            />
                          </linearGradient>
                        </defs>
                        <CartesianGrid
                          strokeDasharray="3 4"
                          vertical={false}
                          stroke="var(--money-line)"
                          strokeOpacity={0.7}
                        />
                        <XAxis
                          dataKey="label"
                          axisLine={false}
                          tickLine={false}
                          tick={{ fontSize: 11, fill: 'var(--money-muted)' }}
                        />
                        <YAxis
                          axisLine={false}
                          tickLine={false}
                          width={54}
                          tick={{ fontSize: 11, fill: 'var(--money-muted)' }}
                          tickFormatter={(v) => formatCompactCurrency(Math.round(Number(v) * 100))}
                        />
                        <Tooltip content={<ReportTooltip unit="dollars" />} />
                        <Area
                          type="monotone"
                          dataKey="netWorthDollars"
                          name="Net Worth"
                          stroke="var(--money-primary)"
                          fill="url(#moneyNetWorthGrad)"
                          strokeWidth={2.5}
                          activeDot={{ r: 4.5, strokeWidth: 2, stroke: 'var(--money-paper)' }}
                        />
                        <Area
                          type="monotone"
                          dataKey="assetsDollars"
                          name="Assets"
                          stroke="var(--money-positive)"
                          fill="url(#moneyAssetsGrad)"
                          strokeWidth={1.75}
                        />
                        <Area
                          type="monotone"
                          dataKey="debtsDollars"
                          name="Debts"
                          stroke="var(--money-danger)"
                          fill="url(#moneyDebtsGrad)"
                          strokeWidth={1.75}
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>

              {/* Period Net Worth Drivers Card */}
              {netWorth?.drivers && netWorth.drivers.length > 0 && (
                <section className="money-report-card rounded-2xl bg-money-paper border border-money-line overflow-hidden">
                  <div className="px-4 py-3 bg-money-inset border-b border-money-line flex items-center justify-between">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-money-muted flex items-center gap-1.5">
                      <TrendingUp className="w-3.5 h-3.5 text-money-accent" />
                      Net Worth Drivers ({rangeMode === 'ytd' ? 'YTD' : `Last ${rangeMode}M`})
                    </span>
                    <span className="text-[11px] text-money-muted">
                      Account balance change over period
                    </span>
                  </div>
                  <div className="divide-y divide-money-divider">
                    {netWorth.drivers.map((drv) => (
                      <div
                        key={drv.account_id}
                        className="px-4 py-3 flex items-center justify-between gap-3"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <AccountLogo
                            name={drv.name}
                            type={drv.type}
                            logoDomain={drv.logo_domain}
                            size="sm"
                          />
                          <div className="min-w-0">
                            <div className="text-sm font-bold text-money-ink truncate">
                              {drv.name}
                            </div>
                            <div className="text-xs text-money-muted tabular-nums">
                              {formatCurrency(drv.start_balance)} → {formatCurrency(drv.end_balance)}
                            </div>
                          </div>
                        </div>

                        <span
                          className={`px-2.5 py-0.5 rounded-full text-xs font-bold tabular-nums shrink-0 ${
                            drv.delta > 0
                              ? 'bg-money-positive-soft text-money-positive-ink'
                              : drv.delta < 0
                                ? 'bg-money-danger-soft text-money-danger-ink'
                                : 'bg-money-inset text-money-muted'
                          }`}
                        >
                          {formatCurrency(drv.delta, { showSign: true })}
                        </span>
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
