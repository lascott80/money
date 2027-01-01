import React, { useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
} from 'recharts';
import { AlertTriangle, CheckCircle2, Layers, Scale, TrendingUp } from 'lucide-react';
import { getSeriesColor } from '../../lib/colors';
import {
  formatCompactCurrency,
  formatCurrency,
  formatShortMonth,
} from '../../lib/format';
import type { SpendingTrendsReport } from '../../lib/types';
import { ChartAreaSkeleton, EmptyState, HeroAmount } from '../VisualPrimitives';

interface TrendTooltipEntry {
  name?: string;
  value?: number;
  color?: string;
  fill?: string;
}

function TrendTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: TrendTooltipEntry[];
  label?: string;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const nonZero = payload.filter((p) => Number(p.value ?? 0) > 0);
  if (nonZero.length === 0) return null;
  const sumCents = nonZero.reduce((s, p) => s + Math.round(Number(p.value ?? 0) * 100), 0);

  return (
    <div className="money-popover rounded-xl border border-money-line px-3 py-2 text-xs space-y-1.5 backdrop-blur-md">
      <div className="flex items-center justify-between gap-4 text-[10px] font-bold uppercase tracking-wider text-money-muted pb-1 border-b border-money-divider">
        <span>{label}</span>
        {nonZero.length > 1 && <span className="text-money-ink">{formatCurrency(sumCents)}</span>}
      </div>
      {nonZero.map((entry, idx) => (
        <div key={`${entry.name ?? idx}-${idx}`} className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-1.5 text-money-ink-secondary font-medium">
            <span
              className="size-2 rounded-full shrink-0"
              style={{ backgroundColor: entry.color || entry.fill || 'var(--money-primary)' }}
            />
            <span>{entry.name}</span>
          </span>
          <span className="font-bold tabular-nums text-money-ink">
            {formatCurrency(Math.round(Number(entry.value ?? 0) * 100))}
          </span>
        </div>
      ))}
    </div>
  );
}

export function ReflectTrendsExplorer({
  trends,
  loading,
  groupBy,
  onChangeGroupBy,
}: {
  trends: SpendingTrendsReport | null;
  loading: boolean;
  groupBy: 'group' | 'category';
  onChangeGroupBy: (mode: 'group' | 'category') => void;
}) {
  const [focusId, setFocusId] = useState<number | null>(null);

  const seriesItems = useMemo(() => {
    if (!trends) return [];
    if (groupBy === 'group') {
      return trends.groups
        .map((g) => ({
          id: g.group_id,
          name: g.group_name,
          subtitle: undefined as string | undefined,
          monthly: g.monthly,
          total_spent: g.total_spent,
          avg_spent: g.avg_spent,
          latest_spent: g.latest_spent,
          vs_avg_pct: g.vs_avg_pct,
        }))
        .sort((a, b) => b.total_spent - a.total_spent);
    }
    return trends.categories
      .map((c) => ({
        id: c.category_id,
        name: c.category_name,
        subtitle: c.group_name,
        monthly: c.monthly,
        total_spent: c.total_spent,
        avg_spent: c.avg_spent,
        latest_spent: c.latest_spent,
        vs_avg_pct: c.vs_avg_pct,
      }))
      .sort((a, b) => b.total_spent - a.total_spent);
  }, [trends, groupBy]);

  const activeFocusItem =
    focusId !== null ? seriesItems.find((s) => s.id === focusId) ?? null : null;

  const topStacked = useMemo(() => {
    if (activeFocusItem) return [activeFocusItem];
    return seriesItems.slice(0, 7);
  }, [seriesItems, activeFocusItem]);

  if (loading && !trends) {
    return (
      <section className="money-report-card rounded-2xl bg-money-paper border border-money-line p-5">
        <ChartAreaSkeleton heightClass="h-72" />
      </section>
    );
  }

  if (!trends || seriesItems.length === 0) {
    return (
      <section className="money-report-card rounded-2xl bg-money-paper border border-money-line">
        <EmptyState
          icon={<TrendingUp className="w-5 h-5" />}
          title="No multi-month spending trends yet"
          description="Record categorized spending across months to track trends and rolling averages."
        />
      </section>
    );
  }

  const hasOtherStack = !activeFocusItem && seriesItems.length > 7;
  const chartData = trends.month_list.map((m) => {
    const row: Record<string, string | number> = {
      month: m,
      label: formatShortMonth(m),
    };
    for (const item of topStacked) {
      row[`s_${item.id}`] = (item.monthly[m] ?? 0) / 100;
    }
    if (hasOtherStack) {
      const otherSum = seriesItems
        .slice(7)
        .reduce((sum, item) => sum + (item.monthly[m] ?? 0), 0);
      row.s_other = otherSum / 100;
    }
    return row;
  });

  const avgReferenceDollars = activeFocusItem
    ? activeFocusItem.avg_spent / 100
    : trends.monthly_totals.reduce((s, m) => s + m.spent, 0) /
      Math.max(1, trends.monthly_totals.length) /
      100;

  return (
    <div className="space-y-4">
      <section className="money-report-card rounded-2xl bg-money-paper border border-money-line p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-money-muted">
              <TrendingUp className="w-3.5 h-3.5 text-money-accent" />
              <span>
                {activeFocusItem
                  ? `${activeFocusItem.name} · Monthly Trend`
                  : 'Multi-Month Spending Trends'}
              </span>
            </div>
            <p className="text-xs text-money-muted mt-0.5">
              {activeFocusItem
                ? `Rolling average: ${formatCurrency(activeFocusItem.avg_spent)}/mo`
                : `Period average: ${formatCurrency(Math.round(avgReferenceDollars * 100))}/mo — tap any pill below to isolate`}
            </p>
          </div>

          <div className="flex rounded-xl bg-money-inset border border-money-line p-0.5 text-xs font-semibold">
            <button
              type="button"
              onClick={() => {
                setFocusId(null);
                onChangeGroupBy('group');
              }}
              className={`px-3 py-1 rounded-[9px] transition cursor-pointer ${
                groupBy === 'group'
                  ? 'bg-money-elevated text-money-ink shadow-2xs'
                  : 'text-money-muted hover:text-money-ink'
              }`}
            >
              By Group
            </button>
            <button
              type="button"
              onClick={() => {
                setFocusId(null);
                onChangeGroupBy('category');
              }}
              className={`px-3 py-1 rounded-[9px] transition cursor-pointer ${
                groupBy === 'category'
                  ? 'bg-money-elevated text-money-ink shadow-2xs'
                  : 'text-money-muted hover:text-money-ink'
              }`}
            >
              By Category
            </button>
          </div>
        </div>

        {/* Interactive Isolation Filter Chips */}
        <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto sm:flex-wrap pb-0.5">
          <button
            type="button"
            onClick={() => setFocusId(null)}
            className={`px-2.5 py-1 rounded-full text-xs font-bold transition cursor-pointer ${
              activeFocusItem === null
                ? 'bg-money-primary text-white shadow-2xs'
                : 'bg-money-inset border border-money-line text-money-ink-secondary hover:border-money-focus/50'
            }`}
          >
            All Stacked
          </button>
          {seriesItems.slice(0, 10).map((item) => {
            const active = activeFocusItem?.id === item.id;
            const color = getSeriesColor(item.id);
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setFocusId(active ? null : item.id)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold transition cursor-pointer ${
                  active
                    ? 'bg-money-accent-soft text-money-accent ring-1 ring-money-focus'
                    : 'bg-money-field border border-money-line text-money-ink-secondary hover:bg-money-inset'
                }`}
              >
                <span className="size-2 rounded-full shrink-0" style={{ backgroundColor: color }} />
                <span className="truncate max-w-[140px]">{item.name}</span>
              </button>
            );
          })}
        </div>

        <div className="h-72">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chartData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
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
                content={<TrendTooltip />}
              />
              {avgReferenceDollars > 0 && (
                <ReferenceLine
                  y={avgReferenceDollars}
                  stroke="var(--money-focus)"
                  strokeDasharray="4 4"
                  strokeWidth={1.5}
                />
              )}
              {topStacked.map((item, idx) => {
                const isTop = !hasOtherStack && idx === topStacked.length - 1;
                return (
                  <Bar
                    key={item.id}
                    dataKey={`s_${item.id}`}
                    name={item.name}
                    stackId="spend"
                    fill={getSeriesColor(item.id)}
                    radius={isTop ? [6, 6, 0, 0] : [0, 0, 0, 0]}
                    maxBarSize={42}
                    isAnimationActive={false}
                  />
                );
              })}
              {hasOtherStack && (
                <Bar
                  dataKey="s_other"
                  name="Other"
                  stackId="spend"
                  fill="#64748b"
                  radius={[6, 6, 0, 0]}
                  maxBarSize={42}
                  isAnimationActive={false}
                />
              )}
            </BarChart>
          </ResponsiveContainer>
        </div>
      </section>

      {/* Lifestyle Creep & Rolling Average Table */}
      <section className="money-report-card rounded-2xl bg-money-paper border border-money-line overflow-hidden">
        <div className="px-4 py-3 bg-money-inset border-b border-money-line flex items-center justify-between">
          <span className="text-[11px] font-bold uppercase tracking-wider text-money-muted flex items-center gap-1.5">
            <Layers className="w-3.5 h-3.5 text-money-accent" />
            Rolling Averages &amp; Lifestyle Creep ({trends.month_list.length}M)
          </span>
          <span className="text-[11px] text-money-muted">Tap row to isolate chart</span>
        </div>

        <div className="divide-y divide-money-divider">
          {seriesItems.map((item) => {
            const maxMonthVal = Math.max(
              1,
              ...trends.month_list.map((m) => item.monthly[m] ?? 0)
            );
            const active = activeFocusItem?.id === item.id;
            const color = getSeriesColor(item.id);
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setFocusId(active ? null : item.id)}
                className={`w-full px-4 py-3 flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 text-left transition cursor-pointer ${
                  active ? 'bg-money-accent-soft' : 'hover:bg-money-inset/55'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  <span className="size-2.5 rounded-full shrink-0" style={{ backgroundColor: color }} />
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-money-ink truncate">{item.name}</div>
                    {item.subtitle && (
                      <div className="text-[11px] text-money-muted truncate">{item.subtitle}</div>
                    )}
                  </div>
                </div>

                {/* Mini Multi-Month Sparkbars */}
                <div
                  aria-hidden="true"
                  className="hidden sm:flex items-end gap-1 h-7 w-24 md:w-28 shrink-0 px-1"
                >
                  {trends.month_list.map((m) => {
                    const val = item.monthly[m] ?? 0;
                    const hPct = val > 0 ? Math.max(16, Math.round((val / maxMonthVal) * 100)) : 6;
                    return (
                      <div
                        key={m}
                        className="flex-1 rounded-t-xs transition-all"
                        style={{
                          height: `${hPct}%`,
                          backgroundColor: val > 0 ? color : 'var(--money-line)',
                          opacity: val > 0 ? 0.85 : 0.4,
                        }}
                      />
                    );
                  })}
                </div>

                <div className="flex items-center gap-4 shrink-0 tabular-nums text-xs">
                  <div className="text-right">
                    <div className="text-[10px] uppercase tracking-wider text-money-muted font-bold">
                      Avg / Mo
                    </div>
                    <div className="font-semibold text-money-ink-secondary">
                      {formatCurrency(item.avg_spent)}
                    </div>
                  </div>

                  <div className="text-right min-w-[78px]">
                    <div className="text-[10px] uppercase tracking-wider text-money-muted font-bold">
                      Latest
                    </div>
                    <div className="font-bold text-money-ink">
                      {formatCurrency(item.latest_spent)}
                    </div>
                  </div>

                  <div className="w-16 text-right">
                    {item.vs_avg_pct !== null ? (
                      <span
                        className={`inline-block px-2 py-0.5 rounded-full text-[11px] font-bold ${
                          item.vs_avg_pct > 12
                            ? 'bg-money-danger-soft text-money-danger-ink'
                            : item.vs_avg_pct < -10
                              ? 'bg-money-positive-soft text-money-positive-ink'
                              : 'bg-money-inset text-money-muted'
                        }`}
                      >
                        {item.vs_avg_pct > 0 ? `+${item.vs_avg_pct}%` : `${item.vs_avg_pct}%`}
                      </span>
                    ) : (
                      <span className="text-money-muted">—</span>
                    )}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}

export function ReflectPlanVsReality({ trends }: { trends: SpendingTrendsReport | null }) {
  if (!trends) return null;

  const totalBudgeted = trends.monthly_totals.reduce((s, m) => s + m.budgeted, 0);
  const totalSpent = trends.monthly_totals.reduce((s, m) => s + m.spent, 0);
  const netVariance = totalBudgeted - totalSpent;

  // Use category rows for category-mode groups, and group rows for group-pool groups
  const items = [
    ...trends.groups
      .filter((g) => g.budget_mode === 'group')
      .map((g) => ({
        key: `grp:${g.group_id}`,
        id: g.group_id,
        name: g.group_name,
        subtitle: 'Group Pool',
        budgeted: g.total_budgeted,
        spent: g.total_spent,
        variance: g.variance,
        overspentMonths: g.overspent_months,
      })),
    ...trends.categories
      .filter((c) => c.group_budget_mode === 'category')
      .map((c) => ({
        key: `cat:${c.category_id}`,
        id: c.category_id,
        name: c.category_name,
        subtitle: c.group_name,
        budgeted: c.total_budgeted,
        spent: c.total_spent,
        variance: c.variance,
        overspentMonths: c.overspent_months,
      })),
  ]
    .filter((i) => i.budgeted > 0 || i.spent > 0)
    .sort((a, b) => a.variance - b.variance); // Most overspent first!

  const chronicCount = items.filter((i) => i.overspentMonths >= 2).length;

  return (
    <section className="money-report-card rounded-2xl bg-money-paper border border-money-line overflow-hidden">
      <div className="px-4 py-3 bg-money-inset border-b border-money-line flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-money-muted">
            <Scale className="w-3.5 h-3.5 text-money-accent" />
            <span>Plan vs. Reality · Budgeted vs. Actual Variance ({trends.month_list.length}M)</span>
          </div>
          <p className="text-xs text-money-muted mt-0.5">
            Highlights chronic overspenders and over-allocated envelopes to right-size your targets
          </p>
        </div>

        {chronicCount > 0 ? (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-money-danger-soft text-money-danger-ink text-xs font-bold">
            <AlertTriangle className="w-3.5 h-3.5" />
            {chronicCount} chronic overspender{chronicCount === 1 ? '' : 's'}
          </span>
        ) : (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-money-positive-soft text-money-positive-ink text-xs font-bold">
            <CheckCircle2 className="w-3.5 h-3.5" />
            No chronic overspenders
          </span>
        )}
      </div>

      {/* Summary KPI Ribbon: Hero Net Variance + 2-up on iPhone (< sm), 3-up on sm+ */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 sm:gap-3 p-3.5 sm:p-4 border-b border-money-divider bg-money-canvas/45">
        <div className="px-3 py-2 rounded-xl bg-money-paper border border-money-line">
          <div className="text-[10px] font-bold uppercase tracking-wider text-money-muted">
            Total Assigned
          </div>
          <div className="text-base sm:text-lg font-extrabold text-money-ink mt-0.5">
            <HeroAmount cents={totalBudgeted} />
          </div>
        </div>
        <div className="px-3 py-2 rounded-xl bg-money-paper border border-money-line">
          <div className="text-[10px] font-bold uppercase tracking-wider text-money-muted">
            Actual Spent
          </div>
          <div className="text-base sm:text-lg font-extrabold text-money-ink mt-0.5">
            <HeroAmount cents={totalSpent} />
          </div>
        </div>
        <div className="col-span-2 sm:col-span-1 px-3 py-2 rounded-xl bg-money-paper border border-money-line flex sm:block items-center justify-between">
          <div className="text-[10px] font-bold uppercase tracking-wider text-money-muted">
            Net Variance
          </div>
          <div
            className={`text-base sm:text-lg font-extrabold sm:mt-0.5 ${
              netVariance >= 0 ? 'text-money-positive-ink' : 'text-money-danger-ink'
            }`}
          >
            <HeroAmount cents={netVariance} showSign />
          </div>
        </div>
      </div>

      {items.length === 0 ? (
        <EmptyState
          compact
          icon={<Scale className="w-4 h-4" />}
          title="No budget variance data yet"
          description="Assign budgets and record expenses to compare your plan against actual spending."
        />
      ) : (
        <div className="divide-y divide-money-divider max-h-[420px] overflow-y-auto">
          {items.map((item) => {
            const maxBar = Math.max(1, item.budgeted, item.spent);
            const budgetPct = Math.round((item.budgeted / maxBar) * 100);
            const spentPct = Math.round((item.spent / maxBar) * 100);
            const utilPct = item.budgeted > 0 ? Math.round((item.spent / item.budgeted) * 100) : null;
            const isOver = item.variance < 0;
            const isChronic = item.overspentMonths >= 2;
            const roomToTrim =
              !isOver && item.budgeted >= 10000 && utilPct !== null && utilPct < 55;

            return (
              <div key={item.key} className="px-4 py-3 space-y-2 hover:bg-money-inset/45 transition">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0 flex items-center gap-2">
                    <span
                      className="size-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: getSeriesColor(item.id) }}
                    />
                    <span className="text-sm font-bold text-money-ink truncate">{item.name}</span>
                    <span className="text-xs text-money-muted truncate">· {item.subtitle}</span>
                    {isChronic ? (
                      <span className="px-2 py-0.5 rounded-full bg-money-danger-soft text-money-danger-ink text-[10px] font-bold">
                        Overspent {item.overspentMonths}/{trends.month_list.length} mo
                      </span>
                    ) : roomToTrim ? (
                      <span className="px-2 py-0.5 rounded-full bg-money-accent-soft text-money-accent text-[10px] font-bold">
                        {utilPct}% used · Room to trim
                      </span>
                    ) : utilPct !== null && utilPct >= 85 && utilPct <= 102 ? (
                      <span className="px-2 py-0.5 rounded-full bg-money-positive-soft text-money-positive-ink text-[10px] font-bold">
                        Right on target
                      </span>
                    ) : null}
                  </div>

                  <div className="flex items-center gap-3 text-xs tabular-nums shrink-0">
                    <span className="text-money-muted">
                      Spent <strong className="text-money-ink">{formatCurrency(item.spent)}</strong> of{' '}
                      {formatCurrency(item.budgeted)}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-full font-bold ${
                        isOver
                          ? 'bg-money-danger-soft text-money-danger-ink'
                          : 'bg-money-positive-soft text-money-positive-ink'
                      }`}
                    >
                      {formatCurrency(item.variance, { showSign: true })}
                    </span>
                  </div>
                </div>

                {/* Dual-Track Plan vs Actual Bars */}
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-[10px] text-money-muted">
                    <span className="w-12 shrink-0 font-semibold">Plan</span>
                    <div className="flex-1 h-1.5 rounded-full bg-money-inset overflow-hidden">
                      <div
                        className="h-full rounded-full bg-money-primary/65"
                        style={{ width: `${budgetPct}%` }}
                      />
                    </div>
                  </div>
                  <div className="flex items-center gap-2 text-[10px] text-money-muted">
                    <span className="w-12 shrink-0 font-semibold">Actual</span>
                    <div className="flex-1 h-1.5 rounded-full bg-money-inset overflow-hidden">
                      <div
                        className={`h-full rounded-full ${
                          isOver ? 'bg-money-danger' : 'bg-money-positive'
                        }`}
                        style={{ width: `${spentPct}%` }}
                      />
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
