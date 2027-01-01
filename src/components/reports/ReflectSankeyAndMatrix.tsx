import React, { useState } from 'react';
import { ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown, GitFork, Table2 } from 'lucide-react';
import { getSeriesColor } from '../../lib/colors';
import {
  formatCompactCurrency,
  formatCurrency,
  formatMonthLabel,
  formatShortMonth,
} from '../../lib/format';
import type { CashFlowDetailReport } from '../../lib/types';
import { EmptyState } from '../VisualPrimitives';

export function ReflectCashFlowSankey({
  sankey,
  monthList,
  selectedSankeyMonth,
  onSelectSankeyMonth,
}: {
  sankey: CashFlowDetailReport['sankey'];
  monthList: string[];
  selectedSankeyMonth: string;
  onSelectSankeyMonth: (m: string) => void;
}) {
  const [hoverKey, setHoverKey] = useState<string | null>(null);

  const leftNodes: Array<{ key: string; label: string; amount: number; color: string }> = [
    ...sankey.inflows.map((inf, idx) => ({
      key: `in:${inf.name}`,
      label: inf.name,
      amount: inf.amount,
      color: idx === 0 ? '#16a34a' : '#0d9488',
    })),
    ...(sankey.from_reserves > 0
      ? [
          {
            key: 'in:__reserves__',
            label: 'From Cash Reserves',
            amount: sankey.from_reserves,
            color: '#d97706',
          },
        ]
      : []),
  ];

  // Cap right nodes to top 7 + "Other Groups" + Net Savings so SVG labels stay spacious
  const topOutflows = sankey.outflows.slice(0, 7);
  const otherOutflowSum = sankey.outflows.slice(7).reduce((s, o) => s + o.amount, 0);
  const rightNodes: Array<{ key: string; label: string; amount: number; color: string }> = [
    ...topOutflows.map((out) => ({
      key: `out:${out.group_id}`,
      label: out.name,
      amount: out.amount,
      color: getSeriesColor(out.group_id),
    })),
    ...(otherOutflowSum > 0
      ? [
          {
            key: 'out:__other__',
            label: 'Other Categories',
            amount: otherOutflowSum,
            color: '#64748b',
          },
        ]
      : []),
    ...(sankey.net_savings > 0
      ? [
          {
            key: 'out:__savings__',
            label: 'Net Savings',
            amount: sankey.net_savings,
            color: '#16a34a',
          },
        ]
      : []),
  ];

  const poolTotal = Math.max(
    leftNodes.reduce((s, n) => s + n.amount, 0),
    rightNodes.reduce((s, n) => s + n.amount, 0)
  );

  const svgW = 840;
  const svgH = 310;
  const padY = 20;
  const usableH = svgH - padY * 2;
  const nodeW = 14;
  const leftX = 188;
  const midX = 413;
  const rightX = 638;

  const layoutColumn = (
    nodes: Array<{ key: string; label: string; amount: number; color: string }>
  ) => {
    const gap = nodes.length > 1 ? Math.min(12, Math.floor(60 / (nodes.length - 1))) : 0;
    const totalGap = gap * Math.max(0, nodes.length - 1);
    const scaleH = Math.max(60, usableH - totalGap);
    let curY = padY;
    return nodes.map((n) => {
      const rawH = poolTotal > 0 ? (n.amount / poolTotal) * scaleH : 0;
      const h = Math.max(8, rawH);
      const item = { ...n, y: curY, h };
      curY += h + gap;
      return item;
    });
  };

  const leftPositioned = layoutColumn(leftNodes);
  const rightPositioned = layoutColumn(rightNodes);

  const leftTotalH =
    leftPositioned.length > 0
      ? leftPositioned[leftPositioned.length - 1].y +
        leftPositioned[leftPositioned.length - 1].h -
        leftPositioned[0].y
      : usableH;
  const rightTotalH =
    rightPositioned.length > 0
      ? rightPositioned[rightPositioned.length - 1].y +
        rightPositioned[rightPositioned.length - 1].h -
        rightPositioned[0].y
      : usableH;

  const hubH = Math.max(48, Math.min(usableH, Math.round((leftTotalH + rightTotalH) * 0.42)));
  const hubY = Math.round((svgH - hubH) / 2);

  // Compute ribbon attachment slices on the center hub
  let hubLeftCursor = hubY;
  const leftRibbons = leftPositioned.map((ln) => {
    const sliceH = poolTotal > 0 ? (ln.amount / poolTotal) * hubH : 0;
    const r = {
      ...ln,
      hubY0: hubLeftCursor,
      hubY1: hubLeftCursor + sliceH,
    };
    hubLeftCursor += sliceH;
    return r;
  });

  let hubRightCursor = hubY;
  const rightRibbons = rightPositioned.map((rn) => {
    const sliceH = poolTotal > 0 ? (rn.amount / poolTotal) * hubH : 0;
    const r = {
      ...rn,
      hubY0: hubRightCursor,
      hubY1: hubRightCursor + sliceH,
    };
    hubRightCursor += sliceH;
    return r;
  });

  const ribbonPath = (x0: number, y0Top: number, y0Bot: number, x1: number, y1Top: number, y1Bot: number) => {
    const cx = (x0 + x1) / 2;
    return `M ${x0} ${y0Top.toFixed(1)} C ${cx} ${y0Top.toFixed(1)}, ${cx} ${y1Top.toFixed(1)}, ${x1} ${y1Top.toFixed(1)} L ${x1} ${y1Bot.toFixed(1)} C ${cx} ${y1Bot.toFixed(1)}, ${cx} ${y0Bot.toFixed(1)}, ${x0} ${y0Bot.toFixed(1)} Z`;
  };

  return (
    <section className="money-report-card rounded-2xl bg-money-paper border border-money-line p-4 sm:p-5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-money-muted">
            <GitFork className="w-3.5 h-3.5 text-money-accent" />
            <span>Where Every Dollar Went · Cash-Flow Sankey</span>
          </div>
          <p className="text-xs text-money-muted mt-0.5">
            Traces inflows into category groups and net household savings
          </p>
        </div>

        <select
          aria-label="Sankey period"
          value={selectedSankeyMonth}
          onChange={(e) => onSelectSankeyMonth(e.target.value)}
          className="h-8 px-2.5 rounded-xl bg-money-inset border border-money-line text-xs font-bold text-money-ink outline-none focus:border-money-focus cursor-pointer"
        >
          <option value="all">Full Selected Range ({monthList.length}M)</option>
          {[...monthList].reverse().map((m) => (
            <option key={m} value={m}>
              {formatMonthLabel(m)}
            </option>
          ))}
        </select>
      </div>

      {poolTotal <= 0 ? (
        <EmptyState
          compact
          icon={<GitFork className="w-4 h-4" />}
          title="No cash flow in this window"
          description="Record inflows or categorized expenses to visualize your household cash flow."
        />
      ) : (
        <>
          {/* Vertical iPhone Cash-Flow Waterfall (< 640px) — zero horizontal scrolling needed */}
          <div className="sm:hidden space-y-2.5">
            <div className="rounded-xl bg-money-inset/75 border border-money-line p-3 space-y-2">
              <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-money-muted">
                <span>Inflows</span>
                <span className="tabular-nums text-money-positive-ink">
                  {formatCurrency(leftNodes.reduce((s, n) => s + n.amount, 0))}
                </span>
              </div>
              {leftNodes.map((n) => {
                const pct = poolTotal > 0 ? Math.round((n.amount / poolTotal) * 100) : 0;
                return (
                  <div key={n.key} className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-money-ink truncate">{n.label}</span>
                      <span className="tabular-nums font-bold text-money-ink shrink-0">
                        {formatCurrency(n.amount)}{' '}
                        <span className="text-[10px] font-medium text-money-muted">({pct}%)</span>
                      </span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-money-paper overflow-hidden">
                      <div
                        className="h-full rounded-full"
                        style={{ width: `${Math.max(4, pct)}%`, backgroundColor: n.color }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="flex items-center justify-center gap-2 py-0.5 text-[11px] font-extrabold uppercase tracking-wider text-money-accent">
              <span className="h-px flex-1 bg-money-line" />
              <span className="px-2.5 py-0.5 rounded-full bg-money-accent-soft border border-money-focus/25 tabular-nums">
                ↓ Cash Pool {formatCurrency(poolTotal)} ↓
              </span>
              <span className="h-px flex-1 bg-money-line" />
            </div>

            <div className="rounded-xl bg-money-inset/75 border border-money-line p-3 space-y-2">
              <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-money-muted">
                <span>Where It Went</span>
                <span className="tabular-nums text-money-ink">{formatCurrency(poolTotal)}</span>
              </div>
              {rightNodes.map((n) => {
                const pct = poolTotal > 0 ? Math.round((n.amount / poolTotal) * 100) : 0;
                return (
                  <div key={n.key} className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="inline-flex items-center gap-1.5 font-semibold text-money-ink truncate">
                        <span
                          className="size-2 rounded-full shrink-0"
                          style={{ backgroundColor: n.color }}
                        />
                        <span className="truncate">{n.label}</span>
                      </span>
                      <span className="tabular-nums font-bold text-money-ink shrink-0">
                        {formatCurrency(n.amount)}{' '}
                        <span className="text-[10px] font-medium text-money-muted">({pct}%)</span>
                      </span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-money-paper overflow-hidden">
                      <div
                        className="h-full rounded-full"
                        style={{ width: `${Math.max(4, pct)}%`, backgroundColor: n.color }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Wide Interactive SVG Sankey on iPad & Desktop (sm+) */}
          <div className="hidden sm:block w-full overflow-x-auto">
          <svg
            viewBox={`0 0 ${svgW} ${svgH}`}
            role="img"
            aria-label="Cash flow Sankey diagram"
            className="w-full min-w-[580px] h-auto select-none"
          >
            {/* Left -> Center Ribbons */}
            {leftRibbons.map((r) => {
              const dimmed = hoverKey !== null && hoverKey !== r.key;
              return (
                <path
                  key={r.key}
                  d={ribbonPath(leftX + nodeW, r.y, r.y + r.h, midX, r.hubY0, r.hubY1)}
                  fill={r.color}
                  fillOpacity={dimmed ? 0.1 : hoverKey === r.key ? 0.44 : 0.25}
                  onMouseEnter={() => setHoverKey(r.key)}
                  onMouseLeave={() => setHoverKey(null)}
                  className="transition-opacity duration-150 cursor-pointer"
                />
              );
            })}

            {/* Center -> Right Ribbons */}
            {rightRibbons.map((r) => {
              const dimmed = hoverKey !== null && hoverKey !== r.key;
              return (
                <path
                  key={r.key}
                  d={ribbonPath(midX + nodeW, r.hubY0, r.hubY1, rightX, r.y, r.y + r.h)}
                  fill={r.color}
                  fillOpacity={dimmed ? 0.1 : hoverKey === r.key ? 0.46 : 0.28}
                  onMouseEnter={() => setHoverKey(r.key)}
                  onMouseLeave={() => setHoverKey(null)}
                  className="transition-opacity duration-150 cursor-pointer"
                />
              );
            })}

            {/* Center Hub Node */}
            <rect
              x={midX}
              y={hubY}
              width={nodeW}
              height={hubH}
              rx={5}
              fill="var(--money-primary)"
            />
            <text
              x={midX + nodeW / 2}
              y={Math.max(12, hubY - 16)}
              textAnchor="middle"
              fill="var(--money-muted)"
              fontSize="10"
              fontWeight="700"
            >
              CASH POOL
            </text>
            <text
              x={midX + nodeW / 2}
              y={Math.max(23, hubY - 4)}
              textAnchor="middle"
              fill="var(--money-ink)"
              fontSize="12"
              fontWeight="800"
            >
              {formatCompactCurrency(poolTotal)}
            </text>

            {/* Left Nodes + Labels */}
            {leftPositioned.map((n) => {
              const pct = poolTotal > 0 ? Math.round((n.amount / poolTotal) * 100) : 0;
              return (
                <g
                  key={n.key}
                  onMouseEnter={() => setHoverKey(n.key)}
                  onMouseLeave={() => setHoverKey(null)}
                  className="cursor-pointer"
                >
                  <rect x={leftX} y={n.y} width={nodeW} height={n.h} rx={4} fill={n.color} />
                  <text
                    x={leftX - 8}
                    y={n.y + n.h / 2 - 2}
                    textAnchor="end"
                    fill="var(--money-ink)"
                    fontSize="11.5"
                    fontWeight="700"
                  >
                    {n.label.length > 22 ? `${n.label.slice(0, 21)}…` : n.label}
                  </text>
                  <text
                    x={leftX - 8}
                    y={n.y + n.h / 2 + 11}
                    textAnchor="end"
                    fill="var(--money-muted)"
                    fontSize="10.5"
                    fontWeight="600"
                  >
                    {formatCurrency(n.amount)} ({pct}%)
                  </text>
                </g>
              );
            })}

            {/* Right Nodes + Labels */}
            {rightPositioned.map((n) => {
              const pct = poolTotal > 0 ? Math.round((n.amount / poolTotal) * 100) : 0;
              return (
                <g
                  key={n.key}
                  onMouseEnter={() => setHoverKey(n.key)}
                  onMouseLeave={() => setHoverKey(null)}
                  className="cursor-pointer"
                >
                  <rect x={rightX} y={n.y} width={nodeW} height={n.h} rx={4} fill={n.color} />
                  <text
                    x={rightX + nodeW + 8}
                    y={n.y + n.h / 2 - 2}
                    textAnchor="start"
                    fill="var(--money-ink)"
                    fontSize="11.5"
                    fontWeight="700"
                  >
                    {n.label.length > 22 ? `${n.label.slice(0, 21)}…` : n.label}
                  </text>
                  <text
                    x={rightX + nodeW + 8}
                    y={n.y + n.h / 2 + 11}
                    textAnchor="start"
                    fill="var(--money-muted)"
                    fontSize="10.5"
                    fontWeight="600"
                  >
                    {formatCurrency(n.amount)} ({pct}%)
                  </text>
                </g>
              );
            })}
          </svg>
          </div>
        </>
      )}
    </section>
  );
}

export function ReflectCashFlowMatrix({
  detail,
  onSelectMonth,
  onSelectCategory,
}: {
  detail: CashFlowDetailReport;
  onSelectMonth: (month: string) => void;
  onSelectCategory?: (categoryId: number, month: string) => void;
}) {
  const [inflowsExpanded, setInflowsExpanded] = useState(true);
  const [collapsedGroups, setCollapsedGroups] = useState<Record<number, boolean>>({});

  const allCollapsed =
    detail.expense_groups.length > 0 &&
    detail.expense_groups.every((g) => collapsedGroups[g.group_id]);

  const toggleAll = () => {
    if (allCollapsed) {
      setCollapsedGroups({});
    } else {
      const next: Record<number, boolean> = {};
      for (const g of detail.expense_groups) next[g.group_id] = true;
      setCollapsedGroups(next);
    }
  };

  const totalIncome = detail.months.reduce((s, m) => s + m.income, 0);
  const totalExpense = detail.months.reduce((s, m) => s + m.expense, 0);
  const totalNet = totalIncome - totalExpense;
  const monthCount = Math.max(1, detail.month_list.length);
  const avgIncome = Math.round(totalIncome / monthCount);
  const avgExpense = Math.round(totalExpense / monthCount);
  const avgNet = Math.round(totalNet / monthCount);
  const totalSavingsRate = totalIncome > 0 ? Math.round((totalNet / totalIncome) * 100) : null;

  return (
    <section className="money-report-card rounded-2xl bg-money-paper border border-money-line overflow-hidden">
      <div className="px-4 py-3 bg-money-inset border-b border-money-line flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-money-muted">
          <Table2 className="w-3.5 h-3.5 text-money-accent" />
          <span>Income &amp; Expense P&amp;L Matrix</span>
        </div>
        {detail.expense_groups.length > 0 && (
          <button
            type="button"
            onClick={toggleAll}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-money-paper border border-money-line text-[11px] font-semibold text-money-ink-secondary hover:border-money-focus/50 cursor-pointer"
          >
            {allCollapsed ? (
              <>
                <ChevronsUpDown className="w-3 h-3" /> Expand Categories
              </>
            ) : (
              <>
                <ChevronsDownUp className="w-3 h-3" /> Collapse Groups
              </>
            )}
          </button>
        )}
      </div>

      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-xs tabular-nums">
          <thead>
            <tr className="bg-money-inset/80 border-b border-money-line text-[11px] font-bold uppercase tracking-wider text-money-muted">
              <th className="sticky left-0 z-10 bg-money-inset py-2.5 pl-4 pr-3 text-left min-w-[180px]">
                Category / Source
              </th>
              {detail.month_list.map((m) => (
                <th key={m} className="py-2.5 px-3 text-right min-w-[96px]">
                  <button
                    type="button"
                    onClick={() => onSelectMonth(m)}
                    className="hover:text-money-accent hover:underline cursor-pointer"
                  >
                    {formatShortMonth(m)}
                  </button>
                </th>
              ))}
              <th className="py-2.5 px-3 text-right min-w-[96px] bg-money-inset/95 border-l border-money-line">
                Avg / Mo
              </th>
              <th className="py-2.5 pl-3 pr-4 text-right min-w-[104px] bg-money-inset/95">
                Total
              </th>
            </tr>
          </thead>

          <tbody className="divide-y divide-money-divider">
            {/* Inflows Section Header */}
            <tr
              onClick={() => setInflowsExpanded((v) => !v)}
              className="bg-money-positive-soft/35 hover:bg-money-positive-soft/55 cursor-pointer font-bold"
            >
              <td className="sticky left-0 z-10 bg-money-paper py-2.5 pl-4 pr-3 text-money-positive-ink">
                <span className="inline-flex items-center gap-1.5">
                  {inflowsExpanded ? (
                    <ChevronDown className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronRight className="w-3.5 h-3.5" />
                  )}
                  Total Income
                </span>
              </td>
              {detail.months.map((m) => (
                <td key={m.month} className="py-2.5 px-3 text-right text-money-positive-ink">
                  {formatCurrency(m.income)}
                </td>
              ))}
              <td className="py-2.5 px-3 text-right text-money-positive-ink border-l border-money-divider">
                {formatCurrency(avgIncome)}
              </td>
              <td className="py-2.5 pl-3 pr-4 text-right text-money-positive-ink">
                {formatCurrency(totalIncome)}
              </td>
            </tr>

            {inflowsExpanded &&
              detail.income_sources.map((src) => (
                <tr key={src.payee} className="hover:bg-money-inset/50">
                  <td className="sticky left-0 z-10 bg-money-paper py-2 pl-8 pr-3 text-money-ink-secondary font-medium truncate max-w-[210px]">
                    {src.payee}
                  </td>
                  {detail.month_list.map((m) => {
                    const v = src.monthly[m] ?? 0;
                    return (
                      <td
                        key={m}
                        className={`py-2 px-3 text-right ${
                          v === 0 ? 'text-money-muted/50' : 'text-money-ink'
                        }`}
                      >
                        {formatCurrency(v)}
                      </td>
                    );
                  })}
                  <td className="py-2 px-3 text-right text-money-ink-secondary border-l border-money-divider">
                    {formatCurrency(src.avg)}
                  </td>
                  <td className="py-2 pl-3 pr-4 text-right font-semibold text-money-ink">
                    {formatCurrency(src.total)}
                  </td>
                </tr>
              ))}

            {/* Outflows Groups & Categories */}
            {detail.expense_groups.map((grp) => {
              const collapsed = Boolean(collapsedGroups[grp.group_id]);
              const dotColor = getSeriesColor(grp.group_id);
              return (
                <React.Fragment key={grp.group_id}>
                  <tr
                    onClick={() =>
                      setCollapsedGroups((prev) => ({
                        ...prev,
                        [grp.group_id]: !collapsed,
                      }))
                    }
                    className="bg-money-inset/55 hover:bg-money-inset cursor-pointer font-bold"
                  >
                    <td className="sticky left-0 z-10 bg-money-inset py-2.5 pl-4 pr-3 text-money-ink">
                      <span className="inline-flex items-center gap-1.5">
                        {collapsed ? (
                          <ChevronRight className="w-3.5 h-3.5 text-money-muted" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5 text-money-muted" />
                        )}
                        <span
                          className="size-2 rounded-full shrink-0"
                          style={{ backgroundColor: dotColor }}
                        />
                        <span className="truncate">{grp.group_name}</span>
                      </span>
                    </td>
                    {detail.month_list.map((m) => (
                      <td key={m} className="py-2.5 px-3 text-right text-money-ink">
                        {formatCurrency(grp.monthly[m] ?? 0)}
                      </td>
                    ))}
                    <td className="py-2.5 px-3 text-right text-money-ink-secondary border-l border-money-divider">
                      {formatCurrency(grp.avg)}
                    </td>
                    <td className="py-2.5 pl-3 pr-4 text-right text-money-ink">
                      {formatCurrency(grp.total)}
                    </td>
                  </tr>

                  {!collapsed &&
                    grp.categories.map((cat) => (
                      <tr key={cat.category_id} className="hover:bg-money-inset/45">
                        <td className="sticky left-0 z-10 bg-money-paper py-2 pl-9 pr-3 text-money-ink-secondary font-medium truncate max-w-[210px]">
                          {cat.category_name}
                        </td>
                        {detail.month_list.map((m) => {
                          const v = cat.monthly[m] ?? 0;
                          return (
                            <td key={m} className="py-2 px-3 text-right">
                              {v > 0 && onSelectCategory ? (
                                <button
                                  type="button"
                                  onClick={() => onSelectCategory(cat.category_id, m)}
                                  className="text-money-ink hover:text-money-accent hover:underline cursor-pointer"
                                >
                                  {formatCurrency(v)}
                                </button>
                              ) : (
                                <span className={v === 0 ? 'text-money-muted/45' : 'text-money-ink'}>
                                  {formatCurrency(v)}
                                </span>
                              )}
                            </td>
                          );
                        })}
                        <td className="py-2 px-3 text-right text-money-ink-secondary border-l border-money-divider">
                          {formatCurrency(cat.avg)}
                        </td>
                        <td className="py-2 pl-3 pr-4 text-right font-semibold text-money-ink">
                          {formatCurrency(cat.total)}
                        </td>
                      </tr>
                    ))}
                </React.Fragment>
              );
            })}

            {/* Total Expenses Row */}
            <tr className="bg-money-inset font-bold border-t-2 border-money-line">
              <td className="sticky left-0 z-10 bg-money-inset py-2.5 pl-4 pr-3 text-money-ink">
                Total Expenses
              </td>
              {detail.months.map((m) => (
                <td key={m.month} className="py-2.5 px-3 text-right text-money-ink">
                  {formatCurrency(m.expense)}
                </td>
              ))}
              <td className="py-2.5 px-3 text-right text-money-ink border-l border-money-line">
                {formatCurrency(avgExpense)}
              </td>
              <td className="py-2.5 pl-3 pr-4 text-right text-money-ink">
                {formatCurrency(totalExpense)}
              </td>
            </tr>

            {/* Net Cash Flow Row */}
            <tr className="bg-money-paper font-extrabold border-t border-money-line">
              <td className="sticky left-0 z-10 bg-money-paper py-3 pl-4 pr-3 text-money-ink">
                Net Cash Flow
              </td>
              {detail.months.map((m) => (
                <td
                  key={m.month}
                  className={`py-3 px-3 text-right ${
                    m.net >= 0 ? 'text-money-positive-ink' : 'text-money-danger-ink'
                  }`}
                >
                  {formatCurrency(m.net, { showSign: true })}
                </td>
              ))}
              <td
                className={`py-3 px-3 text-right border-l border-money-line ${
                  avgNet >= 0 ? 'text-money-positive-ink' : 'text-money-danger-ink'
                }`}
              >
                {formatCurrency(avgNet, { showSign: true })}
              </td>
              <td
                className={`py-3 pl-3 pr-4 text-right ${
                  totalNet >= 0 ? 'text-money-positive-ink' : 'text-money-danger-ink'
                }`}
              >
                {formatCurrency(totalNet, { showSign: true })}
              </td>
            </tr>

            {/* Savings Rate Row */}
            <tr className="bg-money-inset/50 text-[11px] font-bold text-money-muted">
              <td className="sticky left-0 z-10 bg-money-inset py-2 pl-4 pr-3">Savings Rate</td>
              {detail.months.map((m) => (
                <td
                  key={m.month}
                  className={`py-2 px-3 text-right ${
                    m.savings_rate === null
                      ? 'text-money-muted'
                      : m.savings_rate >= 0
                        ? 'text-money-positive-ink'
                        : 'text-money-danger-ink'
                  }`}
                >
                  {m.savings_rate === null ? '—' : `${m.savings_rate}%`}
                </td>
              ))}
              <td className="py-2 px-3 text-right border-l border-money-divider">
                {totalSavingsRate === null ? '—' : `${totalSavingsRate}%`}
              </td>
              <td className="py-2 pl-3 pr-4 text-right">
                {totalSavingsRate === null ? '—' : `${totalSavingsRate}%`}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  );
}
