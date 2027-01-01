import React from 'react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
} from 'recharts';
import { Flame, CalendarCheck2, TrendingDown, TrendingUp } from 'lucide-react';
import {
  formatCompactCurrency,
  formatCurrency,
  formatDateShort,
  formatMonthLabel,
  getTodayISO,
} from '../../lib/format';
import type { SpendingPaceReport, SpendingReport } from '../../lib/types';
import { ChartAreaSkeleton } from '../VisualPrimitives';

interface PaceTooltipEntry {
  dataKey?: string;
  name?: string;
  value?: number | null;
  color?: string;
}

function PaceTooltip({
  active,
  payload,
  label,
  month,
}: {
  active?: boolean;
  payload?: PaceTooltipEntry[];
  label?: number | string;
  month: string;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const visible = payload.filter((p) => p.value != null);
  if (visible.length === 0) return null;
  const dayStr = String(label).padStart(2, '0');
  return (
    <div className="money-popover rounded-xl border border-money-line px-3 py-2 text-xs space-y-1.5 backdrop-blur-md">
      <div className="text-[10px] font-bold uppercase tracking-wider text-money-muted pb-1 border-b border-money-divider">
        {formatDateShort(`${month}-${dayStr}`)} (Day {label})
      </div>
      {visible.map((entry, idx) => (
        <div key={`${entry.dataKey ?? idx}`} className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-1.5 text-money-ink-secondary font-medium">
            <span
              className="size-2 rounded-full shrink-0"
              style={{ backgroundColor: entry.color || 'var(--money-primary)' }}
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

export function ReflectBurnCurve({
  pace,
  loading,
}: {
  pace: SpendingPaceReport | null;
  loading: boolean;
}) {
  if (loading && !pace) {
    return (
      <section className="money-report-card rounded-2xl bg-money-paper border border-money-line p-5">
        <ChartAreaSkeleton heightClass="h-56" />
      </section>
    );
  }

  if (!pace) return null;

  const hasBaseline = pace.baseline_month_end > 0;
  const underPace = pace.pace_delta <= 0;
  const chartData = pace.days.map((d) => ({
    day: d.day,
    actualDollars: d.actual_cumulative !== null ? d.actual_cumulative / 100 : null,
    baselineDollars: hasBaseline ? d.baseline_cumulative / 100 : null,
  }));
  const budgetDollars = pace.budget_total > 0 ? pace.budget_total / 100 : null;
  const overBudgetProjected =
    pace.budget_total > 0 && pace.projected_spend > pace.budget_total;

  return (
    <section className="money-report-card rounded-2xl bg-money-paper border border-money-line p-4 sm:p-5 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-money-muted">
            <Flame className="w-3.5 h-3.5 text-money-accent" />
            <span>Cumulative Spending Pace · {formatMonthLabel(pace.month)}</span>
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
            {hasBaseline && pace.comparison_day > 0 ? (
              <span
                className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full font-bold tabular-nums ${
                  underPace
                    ? 'bg-money-positive-soft text-money-positive-ink'
                    : 'bg-money-caution-soft text-money-caution-ink'
                }`}
              >
                {underPace ? (
                  <TrendingDown className="w-3.5 h-3.5" />
                ) : (
                  <TrendingUp className="w-3.5 h-3.5" />
                )}
                {formatCurrency(Math.abs(pace.pace_delta))}{' '}
                {underPace ? 'under usual pace' : 'ahead of usual pace'} (Day {pace.comparison_day})
              </span>
            ) : (
              <span className="text-money-muted">
                Cumulative daily outflows through Day {pace.comparison_day || pace.days_in_month}
              </span>
            )}

            {pace.comparison_day > 0 && pace.comparison_day < pace.days_in_month && (
              <span
                className={`px-2.5 py-0.5 rounded-full font-semibold tabular-nums ${
                  overBudgetProjected
                    ? 'bg-money-danger-soft text-money-danger-ink'
                    : 'bg-money-inset border border-money-line text-money-ink-secondary'
                }`}
              >
                Projected Month-End: <strong>{formatCurrency(pace.projected_spend)}</strong>
                {pace.budget_total > 0 && ` of ${formatCurrency(pace.budget_total)} budgeted`}
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold">
          <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-money-accent-soft text-money-accent">
            <span className="size-2 rounded-full bg-money-primary" />
            Actual
          </span>
          {hasBaseline && (
            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-money-inset border border-money-line text-money-muted">
              <span className="w-3 border-t-2 border-dashed border-money-muted" />
              {pace.prior_months_used > 0
                ? `${pace.prior_months_used}M Avg Pace`
                : 'Target Pace'}
            </span>
          )}
          {budgetDollars !== null && (
            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-money-positive-soft text-money-positive-ink">
              <span className="w-3 border-t-2 border-dashed border-money-positive" />
              Budget ({formatCompactCurrency(pace.budget_total)})
            </span>
          )}
        </div>
      </div>

      <div className="h-56">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={chartData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
            <defs>
              <linearGradient id="moneyBurnGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--money-primary)" stopOpacity={0.28} />
                <stop offset="100%" stopColor="var(--money-primary)" stopOpacity={0.02} />
              </linearGradient>
            </defs>
            <CartesianGrid
              strokeDasharray="3 4"
              vertical={false}
              stroke="var(--money-line)"
              strokeOpacity={0.7}
            />
            <XAxis
              dataKey="day"
              axisLine={false}
              tickLine={false}
              tick={{ fontSize: 11, fill: 'var(--money-muted)' }}
              tickFormatter={(d) => `${d}`}
              minTickGap={14}
            />
            <YAxis
              axisLine={false}
              tickLine={false}
              width={54}
              tick={{ fontSize: 11, fill: 'var(--money-muted)' }}
              tickFormatter={(v) => formatCompactCurrency(Math.round(Number(v) * 100))}
            />
            <Tooltip content={<PaceTooltip month={pace.month} />} />
            {budgetDollars !== null && (
              <ReferenceLine
                y={budgetDollars}
                stroke="var(--money-positive)"
                strokeDasharray="4 4"
                strokeWidth={1.5}
              />
            )}
            {hasBaseline && (
              <Area
                type="monotone"
                dataKey="baselineDollars"
                name={
                  pace.prior_months_used > 0
                    ? `${pace.prior_months_used}M Avg Pace`
                    : 'Target Pace'
                }
                stroke="var(--money-muted)"
                strokeDasharray="4 4"
                strokeWidth={1.75}
                fill="none"
                isAnimationActive={false}
              />
            )}
            <Area
              type="monotone"
              dataKey="actualDollars"
              name="Actual Spent"
              stroke="var(--money-primary)"
              strokeWidth={2.5}
              fill="url(#moneyBurnGrad)"
              connectNulls={false}
              activeDot={{ r: 4.5, strokeWidth: 2, stroke: 'var(--money-paper)' }}
              isAnimationActive={false}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </section>
  );
}

export function ReflectDailyHeatmap({
  month,
  daily,
  stats,
  selectedDate,
  onSelectDate,
}: {
  month: string;
  daily: NonNullable<SpendingReport['daily']>;
  stats: SpendingReport['heatmap_stats'];
  selectedDate: string | null;
  onSelectDate: (date: string | null) => void;
}) {
  const [y, m] = month.split('-').map(Number);
  const firstWeekday = new Date(y, m - 1, 1).getDay();
  const daysInMonth = new Date(y, m, 0).getDate();
  const todayISO = getTodayISO();

  const dailyMap = new Map(daily.map((d) => [d.date, d]));
  const avgSpend = Math.max(100, stats?.avg_spend_day ?? 0);

  const cells: Array<string | null> = [];
  for (let i = 0; i < firstWeekday; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) {
    cells.push(`${month}-${String(d).padStart(2, '0')}`);
  }

  const getHeatClass = (spent: number, isFuture: boolean) => {
    if (isFuture) {
      return 'bg-money-field/40 text-money-muted/50 border-money-divider/60';
    }
    if (spent <= 0) {
      return 'bg-money-positive-soft/75 text-money-positive-ink border-money-positive/25 hover:brightness-97';
    }
    if (spent <= avgSpend * 0.65) {
      return 'bg-money-accent-soft/55 text-money-ink border-money-focus/20 hover:bg-money-accent-soft';
    }
    if (spent <= avgSpend * 1.4) {
      return 'bg-money-accent-soft text-money-accent border-money-focus/35 hover:brightness-97';
    }
    if (spent <= avgSpend * 2.4) {
      return 'bg-money-caution-soft text-money-caution-ink border-money-caution/35 hover:brightness-97';
    }
    return 'bg-money-danger-soft text-money-danger-ink border-money-danger/35 hover:brightness-97';
  };

  return (
    <section className="money-report-card rounded-2xl bg-money-paper border border-money-line p-4 sm:p-5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-money-muted">
            <CalendarCheck2 className="w-3.5 h-3.5 text-money-accent" />
            <span>Daily Spending Heatmap &amp; No-Spend Streak</span>
          </div>
          {stats && (
            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
              <span className="px-2.5 py-0.5 rounded-full bg-money-positive-soft text-money-positive-ink font-bold tabular-nums">
                {stats.no_spend_days} no-spend day{stats.no_spend_days === 1 ? '' : 's'}
              </span>
              {stats.longest_no_spend_streak > 0 && (
                <span className="px-2.5 py-0.5 rounded-full bg-money-inset border border-money-line text-money-ink-secondary font-semibold tabular-nums">
                  Best streak: {stats.longest_no_spend_streak}d
                </span>
              )}
              {stats.max_day_date && stats.max_day_spent > 0 && (
                <span className="text-money-muted tabular-nums">
                  Peak: {formatDateShort(stats.max_day_date)} ({formatCurrency(stats.max_day_spent)})
                </span>
              )}
            </div>
          )}
        </div>

        <div className="hidden sm:flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-money-muted">
          <span className="inline-flex items-center gap-1">
            <span className="size-2.5 rounded-xs bg-money-positive-soft border border-money-positive/30" />
            $0 Day
          </span>
          <span>·</span>
          <span className="inline-flex items-center gap-1">
            <span className="size-2.5 rounded-xs bg-money-accent-soft border border-money-focus/30" />
            Normal
          </span>
          <span>·</span>
          <span className="inline-flex items-center gap-1">
            <span className="size-2.5 rounded-xs bg-money-caution-soft border border-money-caution/35" />
            High
          </span>
          <span>·</span>
          <span className="inline-flex items-center gap-1">
            <span className="size-2.5 rounded-xs bg-money-danger-soft border border-money-danger/35" />
            Spike
          </span>
        </div>
      </div>

      <div className="grid grid-cols-7 gap-1 sm:gap-1.5 text-center text-[10px] font-bold uppercase tracking-wider text-money-muted pt-1">
        {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
          <span key={d}>{d}</span>
        ))}
      </div>

      <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
        {cells.map((dt, idx) => {
          if (!dt) {
            return <div key={`empty-${idx}`} className="h-11.5 sm:h-15 rounded-lg sm:rounded-xl bg-transparent" />;
          }
          const dayNum = Number(dt.slice(8, 10));
          const entry = dailyMap.get(dt);
          const spent = entry?.spent ?? 0;
          const isFuture = dt > todayISO;
          const isSelected = selectedDate === dt;
          const isToday = dt === todayISO;

          return (
            <button
              key={dt}
              type="button"
              disabled={isFuture}
              onClick={() => onSelectDate(isSelected ? null : dt)}
              title={
                isFuture
                  ? formatDateShort(dt)
                  : spent > 0
                    ? `${formatDateShort(dt)}: ${formatCurrency(spent)} (${entry?.tx_count ?? 1} tx)`
                    : `${formatDateShort(dt)}: No spending ($0)`
              }
              className={`h-11.5 sm:h-15 p-1 sm:p-1.5 rounded-lg sm:rounded-xl border text-left flex flex-col justify-between transition ${
                isFuture ? 'cursor-default' : 'cursor-pointer'
              } ${getHeatClass(spent, isFuture)} ${
                isSelected ? 'ring-2 ring-money-focus ring-offset-1 ring-offset-money-paper' : ''
              }`}
            >
              <div className="flex items-center justify-between gap-1">
                <span
                  className={`text-[11px] font-extrabold tabular-nums leading-none ${
                    isToday ? 'underline decoration-2 underline-offset-2' : ''
                  }`}
                >
                  {dayNum}
                </span>
                {!isFuture && spent === 0 && (
                  <span className="size-1.5 rounded-full bg-money-positive shrink-0" />
                )}
              </div>
              <div className="text-[10px] sm:text-[11px] font-bold tabular-nums truncate leading-tight">
                {isFuture ? '' : spent > 0 ? formatCompactCurrency(spent) : '$0'}
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}
