import { Hono, type Context } from 'hono';
import { db } from '../db.js';
import { requireAuth } from '../auth.js';

export const reportRoutes = new Hono();
reportRoutes.use('*', requireAuth);

function getLocalTodayISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function getLocalCurrentMonth(): string {
  return getLocalTodayISO().slice(0, 7);
}

function shiftMonthStr(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

function getLastNMonths(n: number, mode?: string): string[] {
  const curMonth = getLocalCurrentMonth();
  if (mode === 'ytd') {
    const curYear = Number(curMonth.slice(0, 4));
    const curM = Number(curMonth.slice(5, 7));
    const list: string[] = [];
    for (let m = 1; m <= curM; m++) {
      list.push(`${curYear}-${String(m).padStart(2, '0')}`);
    }
    return list.length > 0 ? list : [curMonth];
  }
  const months: string[] = [];
  for (let i = n - 1; i >= 0; i--) {
    months.push(shiftMonthStr(curMonth, -i));
  }
  return months;
}

function getDaysInMonth(month: string): number {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

function getMonthEnd(month: string): string {
  return `${month}-${String(getDaysInMonth(month)).padStart(2, '0')}`;
}

interface ReportFilters {
  sql: string;
  params: Array<number | string>;
}

function parseReportFilters(c: Context): ReportFilters {
  const clauses: string[] = [];
  const params: Array<number | string> = [];

  const accountIdRaw = c.req.query('account_id');
  const accountScope = c.req.query('account_scope') || 'on_budget';
  const userIdRaw = c.req.query('user_id');

  if (accountIdRaw && /^\d+$/.test(accountIdRaw)) {
    clauses.push('a.id = ?');
    params.push(Number(accountIdRaw));
  } else if (accountScope === 'tracking') {
    clauses.push('a.on_budget = 0');
  } else if (accountScope === 'all') {
    clauses.push('1 = 1');
  } else {
    clauses.push('a.on_budget = 1');
  }

  if (userIdRaw && /^\d+$/.test(userIdRaw)) {
    clauses.push('t.created_by = ?');
    params.push(Number(userIdRaw));
  }

  return {
    sql: clauses.join(' AND '),
    params,
  };
}

function enumerateDates(startISO: string, endISO: string, maxDays = 62): string[] {
  const startMs = Date.parse(`${startISO}T00:00:00Z`);
  const endMs = Date.parse(`${endISO}T00:00:00Z`);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs < startMs) return [];
  const count = Math.floor((endMs - startMs) / 86400_000) + 1;
  if (count > maxDays) return [];
  const dates: string[] = [];
  for (let i = 0; i < count; i++) {
    dates.push(new Date(startMs + i * 86400_000).toISOString().slice(0, 10));
  }
  return dates;
}

/**
 * Computes FIFO Age of Money (in days) at given evaluation cutoff dates (sorted ascending YYYY-MM-DD).
 * Uses chronological non-transfer inflows & outflows on open on-budget liquid accounts.
 */
function computeFifoAgeOfMoneyAtDates(cutoffDates: string[]): Map<string, number | null> {
  const result = new Map<string, number | null>();
  if (cutoffDates.length === 0) return result;

  const sortedCutoffs = [...new Set(cutoffDates)].sort();
  const maxCutoff = sortedCutoffs[sortedCutoffs.length - 1];

  const txRows = db
    .prepare(
      `SELECT t.date, t.amount, t.payee
       FROM transactions t
       JOIN accounts a ON a.id = t.account_id
       WHERE a.on_budget = 1
         AND a.type IN ('checking', 'savings', 'cash')
         AND t.transfer_account_id IS NULL
         AND t.date <= ?
       ORDER BY t.date ASC, t.id ASC`
    )
    .all(maxCutoff) as Array<{ date: string; amount: number; payee: string }>;

  const inflowQueue: Array<{ dateMs: number; remaining: number }> = [];
  let queueHead = 0;
  const recentOutflowAges: number[] = [];

  let txIdx = 0;
  for (const cutoff of sortedCutoffs) {
    while (txIdx < txRows.length && txRows[txIdx].date <= cutoff) {
      const row = txRows[txIdx++];
      const rowMs = Date.parse(`${row.date}T00:00:00Z`);
      if (!Number.isFinite(rowMs) || row.amount === 0) continue;

      if (row.amount > 0) {
        inflowQueue.push({ dateMs: rowMs, remaining: row.amount });
      } else if (row.payee !== 'Reconciliation Balance Adjustment') {
        let toConsume = Math.abs(row.amount);
        let weightedDays = 0;
        let consumedTotal = 0;

        while (toConsume > 0 && queueHead < inflowQueue.length) {
          const bucket = inflowQueue[queueHead];
          const take = Math.min(toConsume, bucket.remaining);
          const ageDays = Math.max(0, (rowMs - bucket.dateMs) / 86400_000);
          weightedDays += take * ageDays;
          consumedTotal += take;
          bucket.remaining -= take;
          toConsume -= take;
          if (bucket.remaining <= 0) {
            queueHead++;
          }
        }

        if (consumedTotal > 0) {
          recentOutflowAges.push(weightedDays / consumedTotal);
          if (recentOutflowAges.length > 10) {
            recentOutflowAges.shift();
          }
        }
      }
    }

    if (recentOutflowAges.length === 0) {
      result.set(cutoff, null);
    } else {
      const avg =
        recentOutflowAges.reduce((sum, v) => sum + v, 0) / recentOutflowAges.length;
      result.set(cutoff, Math.max(0, Math.round(avg)));
    }
  }

  return result;
}

function getBudgetTotalsByMonth(months: string[]): Map<string, number> {
  if (months.length === 0) return new Map();
  const firstM = months[0];
  const lastM = months[months.length - 1];

  const groups = db
    .prepare('SELECT id, budget_mode FROM category_groups WHERE archived = 0')
    .all() as Array<{ id: number; budget_mode: 'category' | 'group' }>;
  const groupModeMap = new Map(groups.map((g) => [g.id, g.budget_mode]));

  const cats = db
    .prepare('SELECT id, group_id FROM categories WHERE archived = 0')
    .all() as Array<{ id: number; group_id: number }>;
  const catGroupMap = new Map(cats.map((c) => [c.id, c.group_id]));

  const rows = db
    .prepare(
      `SELECT month, target_type, target_id, budgeted
       FROM monthly_budgets
       WHERE month >= ? AND month <= ?`
    )
    .all(firstM, lastM) as Array<{
    month: string;
    target_type: 'category' | 'group';
    target_id: number;
    budgeted: number;
  }>;

  const totals = new Map<string, number>();
  for (const m of months) totals.set(m, 0);

  for (const r of rows) {
    if (!totals.has(r.month)) continue;
    if (r.target_type === 'group') {
      if (groupModeMap.get(r.target_id) === 'group') {
        totals.set(r.month, (totals.get(r.month) ?? 0) + r.budgeted);
      }
    } else {
      const gId = catGroupMap.get(r.target_id);
      if (gId !== undefined && groupModeMap.get(gId) === 'category') {
        totals.set(r.month, (totals.get(r.month) ?? 0) + r.budgeted);
      }
    }
  }

  return totals;
}

// 1. Spending Breakdown + Daily Heatmap & No-Spend Streak
reportRoutes.get('/reports/spending', (c) => {
  const nowMonth = getLocalCurrentMonth();
  const start = c.req.query('start') || `${nowMonth}-01`;
  const end = c.req.query('end') || getMonthEnd(nowMonth);
  const filters = parseReportFilters(c);

  const rows = db
    .prepare(
      `SELECT
        c.id AS category_id,
        c.name AS category_name,
        g.id AS group_id,
        g.name AS group_name,
        SUM(amount) AS net_amount
      FROM (
        SELECT t.category_id, t.amount
        FROM transactions t
        JOIN accounts a ON a.id = t.account_id
        WHERE ${filters.sql} AND t.is_split = 0 AND t.category_id IS NOT NULL
          AND t.date >= ? AND t.date <= ?
        UNION ALL
        SELECT s.category_id, s.amount
        FROM transaction_splits s
        JOIN transactions t ON t.id = s.transaction_id
        JOIN accounts a ON a.id = t.account_id
        WHERE ${filters.sql} AND t.is_split = 1 AND s.category_id IS NOT NULL
          AND t.date >= ? AND t.date <= ?
      ) combined
      JOIN categories c ON c.id = combined.category_id
      JOIN category_groups g ON g.id = c.group_id
      GROUP BY c.id
      HAVING SUM(amount) < 0
      ORDER BY SUM(amount) ASC`
    )
    .all(...filters.params, start, end, ...filters.params, start, end) as Array<{
    category_id: number;
    category_name: string;
    group_id: number;
    group_name: string;
    net_amount: number;
  }>;

  const byCategory = rows.map((r) => ({
    category_id: r.category_id,
    category_name: r.category_name,
    group_id: r.group_id,
    group_name: r.group_name,
    spent: Math.abs(r.net_amount),
  }));

  const groupMap = new Map<number, { group_id: number; group_name: string; spent: number }>();
  for (const item of byCategory) {
    const existing = groupMap.get(item.group_id);
    if (existing) {
      existing.spent += item.spent;
    } else {
      groupMap.set(item.group_id, {
        group_id: item.group_id,
        group_name: item.group_name,
        spent: item.spent,
      });
    }
  }

  const byGroup = Array.from(groupMap.values()).sort((a, b) => b.spent - a.spent);
  const totalSpent = byCategory.reduce((s, r) => s + r.spent, 0);

  // Daily outflows for Calendar Heatmap
  const dailyRows = db
    .prepare(
      `SELECT
        date,
        SUM(spent) AS total_spent,
        COUNT(DISTINCT tx_id) AS tx_count
      FROM (
        SELECT t.id AS tx_id, t.date AS date, ABS(t.amount) AS spent
        FROM transactions t
        JOIN accounts a ON a.id = t.account_id
        WHERE ${filters.sql}
          AND t.is_split = 0
          AND t.category_id IS NOT NULL
          AND t.amount < 0
          AND t.date >= ? AND t.date <= ?
        UNION ALL
        SELECT t.id AS tx_id, t.date AS date, ABS(s.amount) AS spent
        FROM transaction_splits s
        JOIN transactions t ON t.id = s.transaction_id
        JOIN accounts a ON a.id = t.account_id
        WHERE ${filters.sql}
          AND t.is_split = 1
          AND s.category_id IS NOT NULL
          AND s.amount < 0
          AND t.date >= ? AND t.date <= ?
      )
      GROUP BY date
      ORDER BY date ASC`
    )
    .all(...filters.params, start, end, ...filters.params, start, end) as Array<{
    date: string;
    total_spent: number;
    tx_count: number;
  }>;

  const daily = dailyRows.map((d) => ({
    date: d.date,
    spent: d.total_spent,
    tx_count: d.tx_count,
  }));

  const dailyMap = new Map(daily.map((d) => [d.date, d]));
  const allDates = enumerateDates(start, end, 62);
  const todayISO = getLocalTodayISO();
  let heatmapStats: {
    total_days: number;
    elapsed_days: number;
    no_spend_days: number;
    longest_no_spend_streak: number;
    current_no_spend_streak: number;
    avg_spend_day: number;
    max_day_date: string | null;
    max_day_spent: number;
  } | null = null;

  if (allDates.length > 0) {
    const elapsedDates = allDates.filter((dt) => dt <= todayISO);
    let noSpendDays = 0;
    let longestStreak = 0;
    let runningStreak = 0;
    let maxDayDate: string | null = null;
    let maxDaySpent = 0;

    for (const dt of elapsedDates) {
      const entry = dailyMap.get(dt);
      const sp = entry?.spent ?? 0;
      if (sp <= 0) {
        noSpendDays++;
        runningStreak++;
        if (runningStreak > longestStreak) longestStreak = runningStreak;
      } else {
        runningStreak = 0;
        if (sp > maxDaySpent) {
          maxDaySpent = sp;
          maxDayDate = dt;
        }
      }
    }

    heatmapStats = {
      total_days: allDates.length,
      elapsed_days: elapsedDates.length,
      no_spend_days: noSpendDays,
      longest_no_spend_streak: longestStreak,
      current_no_spend_streak: runningStreak,
      avg_spend_day: elapsedDates.length > 0 ? Math.round(totalSpent / elapsedDates.length) : 0,
      max_day_date: maxDayDate,
      max_day_spent: maxDaySpent,
    };
  }

  return c.json({
    start,
    end,
    total_spent: totalSpent,
    by_group: byGroup,
    by_category: byCategory,
    daily,
    heatmap_stats: heatmapStats,
  });
});

// 2. Cumulative Daily Spending Pace ("Burn Curve")
reportRoutes.get('/reports/pace', (c) => {
  const curMonth = getLocalCurrentMonth();
  const month = c.req.query('month') || curMonth;
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
    return c.json({ error: 'Invalid month' }, 400);
  }
  const filters = parseReportFilters(c);

  const daysInMonth = getDaysInMonth(month);
  const todayISO = getLocalTodayISO();
  const comparisonDay =
    month === curMonth
      ? Math.min(daysInMonth, Number(todayISO.slice(8, 10)))
      : month < curMonth
        ? daysInMonth
        : 0;

  const queryMonthDailyOutflows = (m: string): Map<number, number> => {
    const mStart = `${m}-01`;
    const mEnd = getMonthEnd(m);
    const rows = db
      .prepare(
        `SELECT CAST(substr(date, 9, 2) AS INTEGER) AS day_num, SUM(spent) AS total_spent
         FROM (
           SELECT t.date AS date, -(t.amount) AS spent
           FROM transactions t
           JOIN accounts a ON a.id = t.account_id
           WHERE ${filters.sql}
             AND t.is_split = 0
             AND t.category_id IS NOT NULL
             AND t.date >= ? AND t.date <= ?
           UNION ALL
           SELECT t.date AS date, -(s.amount) AS spent
           FROM transaction_splits s
           JOIN transactions t ON t.id = s.transaction_id
           JOIN accounts a ON a.id = t.account_id
           WHERE ${filters.sql}
             AND t.is_split = 1
             AND s.category_id IS NOT NULL
             AND t.date >= ? AND t.date <= ?
         )
         GROUP BY day_num`
      )
      .all(...filters.params, mStart, mEnd, ...filters.params, mStart, mEnd) as Array<{
      day_num: number;
      total_spent: number;
    }>;

    const map = new Map<number, number>();
    for (const r of rows) {
      map.set(r.day_num, Math.max(0, r.total_spent));
    }
    return map;
  };

  const currentDaily = queryMonthDailyOutflows(month);

  // Average cumulative curve across up to 3 prior active months
  const priorMonths = [shiftMonthStr(month, -1), shiftMonthStr(month, -2), shiftMonthStr(month, -3)];
  const activePriorCurves: number[][] = [];

  for (const pm of priorMonths) {
    const pmDays = getDaysInMonth(pm);
    const pmDaily = queryMonthDailyOutflows(pm);
    let pmTotal = 0;
    const pmCumByDay: number[] = [0];
    for (let d = 1; d <= pmDays; d++) {
      pmTotal += pmDaily.get(d) ?? 0;
      pmCumByDay.push(pmTotal);
    }
    if (pmTotal > 0) {
      // Resample to 1..daysInMonth so month lengths (28/30/31) align cleanly
      const normalized: number[] = [];
      for (let d = 1; d <= daysInMonth; d++) {
        const mappedDay = Math.min(pmDays, Math.max(1, Math.round((d / daysInMonth) * pmDays)));
        normalized.push(pmCumByDay[mappedDay]);
      }
      activePriorCurves.push(normalized);
    }
  }

  const budgetTotal = getBudgetTotalsByMonth([month]).get(month) ?? 0;

  let runningActual = 0;
  const days: Array<{
    day: number;
    date: string;
    actual_daily: number | null;
    actual_cumulative: number | null;
    baseline_cumulative: number;
  }> = [];

  for (let d = 1; d <= daysInMonth; d++) {
    const dateStr = `${month}-${String(d).padStart(2, '0')}`;
    const baselineCum =
      activePriorCurves.length > 0
        ? Math.round(
            activePriorCurves.reduce((sum, curve) => sum + curve[d - 1], 0) /
              activePriorCurves.length
          )
        : budgetTotal > 0
          ? Math.round((budgetTotal * d) / daysInMonth)
          : 0;

    if (d <= comparisonDay) {
      const daySpend = currentDaily.get(d) ?? 0;
      runningActual += daySpend;
      days.push({
        day: d,
        date: dateStr,
        actual_daily: daySpend,
        actual_cumulative: runningActual,
        baseline_cumulative: baselineCum,
      });
    } else {
      days.push({
        day: d,
        date: dateStr,
        actual_daily: null,
        actual_cumulative: null,
        baseline_cumulative: baselineCum,
      });
    }
  }

  const spentToDate = comparisonDay > 0 ? runningActual : 0;
  const baselineToDate = comparisonDay > 0 ? days[comparisonDay - 1].baseline_cumulative : 0;
  const baselineEnd = days[daysInMonth - 1]?.baseline_cumulative ?? 0;
  const paceDelta = spentToDate - baselineToDate;

  let projectedSpend = spentToDate;
  if (month === curMonth && comparisonDay > 0 && comparisonDay < daysInMonth) {
    if (activePriorCurves.length > 0 && baselineEnd >= baselineToDate) {
      const remainingHistorical = baselineEnd - baselineToDate;
      projectedSpend = spentToDate + remainingHistorical;
    } else {
      projectedSpend = Math.round((spentToDate / comparisonDay) * daysInMonth);
    }
  }

  return c.json({
    month,
    days_in_month: daysInMonth,
    comparison_day: comparisonDay,
    budget_total: budgetTotal,
    spent_to_date: spentToDate,
    baseline_to_date: baselineToDate,
    baseline_month_end: baselineEnd,
    pace_delta: paceDelta,
    projected_spend: projectedSpend,
    prior_months_used: activePriorCurves.length,
    days,
  });
});

// 3. Multi-Month Category Trends + Plan vs. Reality (Budgeted vs. Actual Variance)
reportRoutes.get('/reports/trends', (c) => {
  const mode = c.req.query('mode');
  const count = Math.min(Math.max(Number(c.req.query('months') || 6), 2), 24);
  const monthList = getLastNMonths(count, mode);
  const firstMonth = monthList[0];
  const lastMonth = monthList[monthList.length - 1];
  const filters = parseReportFilters(c);

  const groupsMeta = db
    .prepare(
      `SELECT id, name, budget_mode, target_amount
       FROM category_groups
       WHERE archived = 0
       ORDER BY sort_order ASC, id ASC`
    )
    .all() as Array<{
    id: number;
    name: string;
    budget_mode: 'category' | 'group';
    target_amount: number;
  }>;

  const catsMeta = db
    .prepare(
      `SELECT c.id, c.name, c.group_id, c.target_amount, g.name AS group_name, g.budget_mode AS group_budget_mode
       FROM categories c
       JOIN category_groups g ON g.id = c.group_id
       WHERE c.archived = 0 AND g.archived = 0
       ORDER BY g.sort_order ASC, c.sort_order ASC, c.id ASC`
    )
    .all() as Array<{
    id: number;
    name: string;
    group_id: number;
    target_amount: number;
    group_name: string;
    group_budget_mode: 'category' | 'group';
  }>;

  const spendRows = db
    .prepare(
      `SELECT month, category_id, SUM(amount) AS net_amount
       FROM (
         SELECT substr(t.date, 1, 7) AS month, t.category_id, t.amount
         FROM transactions t
         JOIN accounts a ON a.id = t.account_id
         WHERE ${filters.sql}
           AND t.is_split = 0
           AND t.category_id IS NOT NULL
           AND substr(t.date, 1, 7) >= ? AND substr(t.date, 1, 7) <= ?
         UNION ALL
         SELECT substr(t.date, 1, 7) AS month, s.category_id, s.amount
         FROM transaction_splits s
         JOIN transactions t ON t.id = s.transaction_id
         JOIN accounts a ON a.id = t.account_id
         WHERE ${filters.sql}
           AND t.is_split = 1
           AND s.category_id IS NOT NULL
           AND substr(t.date, 1, 7) >= ? AND substr(t.date, 1, 7) <= ?
       )
       GROUP BY month, category_id`
    )
    .all(
      ...filters.params,
      firstMonth,
      lastMonth,
      ...filters.params,
      firstMonth,
      lastMonth
    ) as Array<{ month: string; category_id: number; net_amount: number }>;

  const budgetRows = db
    .prepare(
      `SELECT month, target_type, target_id, budgeted
       FROM monthly_budgets
       WHERE month >= ? AND month <= ?`
    )
    .all(firstMonth, lastMonth) as Array<{
    month: string;
    target_type: 'category' | 'group';
    target_id: number;
    budgeted: number;
  }>;

  const spendByCatMonth = new Map<string, number>();
  for (const r of spendRows) {
    const spent = r.net_amount < 0 ? Math.abs(r.net_amount) : 0;
    if (spent > 0) {
      spendByCatMonth.set(`${r.category_id}:${r.month}`, spent);
    }
  }

  const budgetByTargetMonth = new Map<string, number>();
  for (const b of budgetRows) {
    budgetByTargetMonth.set(`${b.target_type}:${b.target_id}:${b.month}`, b.budgeted);
  }

  const categories = catsMeta.map((cat) => {
    const monthly: Record<string, number> = {};
    const monthlyBudgeted: Record<string, number> = {};
    let totalSpent = 0;
    let totalBudgeted = 0;
    let overspentMonths = 0;

    for (const m of monthList) {
      const sp = spendByCatMonth.get(`${cat.id}:${m}`) ?? 0;
      const bg =
        cat.group_budget_mode === 'category'
          ? (budgetByTargetMonth.get(`category:${cat.id}:${m}`) ?? 0)
          : 0;
      monthly[m] = sp;
      monthlyBudgeted[m] = bg;
      totalSpent += sp;
      totalBudgeted += bg;
      if (cat.group_budget_mode === 'category' && sp > bg && (bg > 0 || sp > 0)) {
        overspentMonths++;
      }
    }

    const latestSpent = monthly[lastMonth] ?? 0;
    const priorMonths = monthList.slice(0, -1);
    const priorAvg =
      priorMonths.length > 0
        ? Math.round(priorMonths.reduce((s, m) => s + (monthly[m] ?? 0), 0) / priorMonths.length)
        : totalSpent;
    const avgSpent = Math.round(totalSpent / monthList.length);
    const vsAvgPct =
      priorAvg > 0 ? Math.round(((latestSpent - priorAvg) / priorAvg) * 100) : null;

    return {
      category_id: cat.id,
      category_name: cat.name,
      group_id: cat.group_id,
      group_name: cat.group_name,
      group_budget_mode: cat.group_budget_mode,
      target_amount: cat.target_amount,
      monthly,
      monthly_budgeted: monthlyBudgeted,
      total_spent: totalSpent,
      avg_spent: avgSpent,
      latest_spent: latestSpent,
      vs_avg_pct: vsAvgPct,
      total_budgeted: totalBudgeted,
      variance: totalBudgeted - totalSpent,
      overspent_months: overspentMonths,
    };
  });

  const groups = groupsMeta.map((grp) => {
    const grpCats = categories.filter((c) => c.group_id === grp.id);
    const monthly: Record<string, number> = {};
    const monthlyBudgeted: Record<string, number> = {};
    let totalSpent = 0;
    let totalBudgeted = 0;
    let overspentMonths = 0;

    for (const m of monthList) {
      const sp = grpCats.reduce((s, c) => s + (c.monthly[m] ?? 0), 0);
      const bg =
        grp.budget_mode === 'group'
          ? (budgetByTargetMonth.get(`group:${grp.id}:${m}`) ?? 0)
          : grpCats.reduce((s, c) => s + (c.monthly_budgeted[m] ?? 0), 0);
      monthly[m] = sp;
      monthlyBudgeted[m] = bg;
      totalSpent += sp;
      totalBudgeted += bg;
      if (sp > bg && (bg > 0 || sp > 0)) {
        overspentMonths++;
      }
    }

    const latestSpent = monthly[lastMonth] ?? 0;
    const priorMonths = monthList.slice(0, -1);
    const priorAvg =
      priorMonths.length > 0
        ? Math.round(priorMonths.reduce((s, m) => s + (monthly[m] ?? 0), 0) / priorMonths.length)
        : totalSpent;
    const avgSpent = Math.round(totalSpent / monthList.length);
    const vsAvgPct =
      priorAvg > 0 ? Math.round(((latestSpent - priorAvg) / priorAvg) * 100) : null;

    return {
      group_id: grp.id,
      group_name: grp.name,
      budget_mode: grp.budget_mode,
      target_amount: grp.target_amount,
      monthly,
      monthly_budgeted: monthlyBudgeted,
      total_spent: totalSpent,
      avg_spent: avgSpent,
      latest_spent: latestSpent,
      vs_avg_pct: vsAvgPct,
      total_budgeted: totalBudgeted,
      variance: totalBudgeted - totalSpent,
      overspent_months: overspentMonths,
    };
  });

  const monthlyTotals = monthList.map((m) => ({
    month: m,
    spent: groups.reduce((s, g) => s + (g.monthly[m] ?? 0), 0),
    budgeted: groups.reduce((s, g) => s + (g.monthly_budgeted[m] ?? 0), 0),
  }));

  return c.json({
    month_list: monthList,
    monthly_totals: monthlyTotals,
    groups: groups.filter((g) => g.total_spent > 0 || g.total_budgeted > 0),
    categories: categories.filter((cat) => cat.total_spent > 0 || cat.total_budgeted > 0),
  });
});

// 4. Merchant / Payee Intelligence & Fixed vs. Discretionary Split
reportRoutes.get('/reports/payees', (c) => {
  const nowMonth = getLocalCurrentMonth();
  const start = c.req.query('start') || `${nowMonth}-01`;
  const end = c.req.query('end') || getMonthEnd(nowMonth);
  const filters = parseReportFilters(c);

  const schedRows = db
    .prepare(
      `SELECT LOWER(TRIM(payee)) AS payee_key, category_id
       FROM scheduled_transactions
       WHERE active = 1 AND frequency != 'once' AND amount < 0 AND transfer_account_id IS NULL`
    )
    .all() as Array<{ payee_key: string; category_id: number | null }>;

  const recurringPayeeSet = new Set(
    schedRows.map((s) => s.payee_key).filter((k) => k.length > 0)
  );
  const recurringCatSet = new Set(
    schedRows.map((s) => s.category_id).filter((id): id is number => id !== null)
  );

  // Also detect structural fixed bill category names (mortgage, rent, insurance, internet, phone, electric, water, loan)
  const fixedKeywordRe = /\b(mortgage|rent|insurance|internet|phone|electric|water|trash|utility|utilities|daycare|tuition|hoa|loan|subscription)\b/i;

  const txRows = db
    .prepare(
      `SELECT
        t.id,
        t.date,
        TRIM(COALESCE(NULLIF(t.payee, ''), 'Unlisted Merchant')) AS payee_name,
        p.logo_domain,
        combined.category_id,
        cat.name AS category_name,
        grp.name AS group_name,
        ABS(combined.amount) AS spent
      FROM (
        SELECT t.id AS tx_id, t.category_id, t.amount
        FROM transactions t
        JOIN accounts a ON a.id = t.account_id
        WHERE ${filters.sql}
          AND t.is_split = 0
          AND t.amount < 0
          AND t.transfer_account_id IS NULL
          AND t.payee NOT IN ('Starting Balance', 'Reconciliation Balance Adjustment')
          AND t.date >= ? AND t.date <= ?
        UNION ALL
        SELECT t.id AS tx_id, s.category_id, s.amount
        FROM transaction_splits s
        JOIN transactions t ON t.id = s.transaction_id
        JOIN accounts a ON a.id = t.account_id
        WHERE ${filters.sql}
          AND t.is_split = 1
          AND s.amount < 0
          AND t.transfer_account_id IS NULL
          AND t.payee NOT IN ('Starting Balance', 'Reconciliation Balance Adjustment')
          AND t.date >= ? AND t.date <= ?
      ) combined
      JOIN transactions t ON t.id = combined.tx_id
      LEFT JOIN payees p ON LOWER(p.name) = LOWER(TRIM(t.payee))
      LEFT JOIN categories cat ON cat.id = combined.category_id
      LEFT JOIN category_groups grp ON grp.id = cat.group_id`
    )
    .all(...filters.params, start, end, ...filters.params, start, end) as Array<{
    id: number;
    date: string;
    payee_name: string;
    logo_domain: string | null;
    category_id: number | null;
    category_name: string | null;
    group_name: string | null;
    spent: number;
  }>;

  let totalOutflow = 0;
  let fixedSpent = 0;
  let discretionarySpent = 0;
  const fixedTxIds = new Set<number>();
  const discTxIds = new Set<number>();

  interface PayeeAgg {
    payee: string;
    logo_domain: string | null;
    total_spent: number;
    txIds: Set<number>;
    is_recurring: boolean;
    catCounts: Map<string, number>;
    last_date: string;
  }

  const payeeMap = new Map<string, PayeeAgg>();

  for (const row of txRows) {
    totalOutflow += row.spent;
    const pKey = row.payee_name.toLowerCase();
    const isFixed =
      recurringPayeeSet.has(pKey) ||
      (row.category_id !== null && recurringCatSet.has(row.category_id)) ||
      fixedKeywordRe.test(row.category_name || '') ||
      /\bhousing\s*&\s*bills\b/i.test(row.group_name || '');

    if (isFixed) {
      fixedSpent += row.spent;
      fixedTxIds.add(row.id);
    } else {
      discretionarySpent += row.spent;
      discTxIds.add(row.id);
    }

    let agg = payeeMap.get(pKey);
    if (!agg) {
      agg = {
        payee: row.payee_name,
        logo_domain: row.logo_domain || null,
        total_spent: 0,
        txIds: new Set<number>(),
        is_recurring: recurringPayeeSet.has(pKey),
        catCounts: new Map<string, number>(),
        last_date: row.date,
      };
      payeeMap.set(pKey, agg);
    }
    agg.total_spent += row.spent;
    agg.txIds.add(row.id);
    if (!agg.logo_domain && row.logo_domain) agg.logo_domain = row.logo_domain;
    if (row.date > agg.last_date) agg.last_date = row.date;
    if (row.category_name) {
      agg.catCounts.set(row.category_name, (agg.catCounts.get(row.category_name) ?? 0) + row.spent);
    }
  }

  const topPayees = Array.from(payeeMap.values())
    .sort((a, b) => b.total_spent - a.total_spent)
    .slice(0, 40)
    .map((agg) => {
      let topCat: string | null = null;
      let topCatSpent = -1;
      for (const [cName, cSpent] of agg.catCounts.entries()) {
        if (cSpent > topCatSpent) {
          topCatSpent = cSpent;
          topCat = cName;
        }
      }
      const txCount = Math.max(1, agg.txIds.size);
      return {
        payee: agg.payee,
        logo_domain: agg.logo_domain,
        total_spent: agg.total_spent,
        tx_count: txCount,
        avg_spent: Math.round(agg.total_spent / txCount),
        share_pct: totalOutflow > 0 ? Number(((agg.total_spent / totalOutflow) * 100).toFixed(1)) : 0,
        is_recurring: agg.is_recurring,
        top_category_name: topCat,
        last_date: agg.last_date,
      };
    });

  const fixedPct = totalOutflow > 0 ? Math.round((fixedSpent / totalOutflow) * 100) : 0;

  return c.json({
    start,
    end,
    total_outflow: totalOutflow,
    fixed_vs_discretionary: {
      fixed_spent: fixedSpent,
      discretionary_spent: discretionarySpent,
      fixed_pct: fixedPct,
      discretionary_pct: totalOutflow > 0 ? 100 - fixedPct : 0,
      fixed_tx_count: fixedTxIds.size,
      discretionary_tx_count: discTxIds.size,
    },
    top_payees: topPayees,
  });
});

// 5. Monthly Income vs Expense Summary
reportRoutes.get('/reports/income-vs-expense', (c) => {
  const mode = c.req.query('mode');
  const count = Math.min(Math.max(Number(c.req.query('months') || 6), 1), 24);
  const months = getLastNMonths(count, mode);
  const firstMonth = months[0];
  const lastMonth = months[months.length - 1];
  const filters = parseReportFilters(c);

  const incomeRows = db
    .prepare(
      `SELECT month, SUM(amount) AS total
       FROM (
         SELECT substr(t.date, 1, 7) AS month, t.amount
         FROM transactions t
         JOIN accounts a ON a.id = t.account_id
         WHERE ${filters.sql} AND t.is_split = 0 AND t.is_income = 1
           AND substr(t.date, 1, 7) >= ? AND substr(t.date, 1, 7) <= ?
         UNION ALL
         SELECT substr(t.date, 1, 7) AS month, s.amount
         FROM transaction_splits s
         JOIN transactions t ON t.id = s.transaction_id
         JOIN accounts a ON a.id = t.account_id
         WHERE ${filters.sql} AND t.is_split = 1 AND s.is_income = 1
           AND substr(t.date, 1, 7) >= ? AND substr(t.date, 1, 7) <= ?
       )
       GROUP BY month`
    )
    .all(
      ...filters.params,
      firstMonth,
      lastMonth,
      ...filters.params,
      firstMonth,
      lastMonth
    ) as Array<{ month: string; total: number }>;

  const expenseRows = db
    .prepare(
      `SELECT month, SUM(amount) AS total
       FROM (
         SELECT substr(t.date, 1, 7) AS month, t.amount
         FROM transactions t
         JOIN accounts a ON a.id = t.account_id
         WHERE ${filters.sql} AND t.is_split = 0 AND t.category_id IS NOT NULL
           AND substr(t.date, 1, 7) >= ? AND substr(t.date, 1, 7) <= ?
         UNION ALL
         SELECT substr(t.date, 1, 7) AS month, s.amount
         FROM transaction_splits s
         JOIN transactions t ON t.id = s.transaction_id
         JOIN accounts a ON a.id = t.account_id
         WHERE ${filters.sql} AND t.is_split = 1 AND s.category_id IS NOT NULL
           AND substr(t.date, 1, 7) >= ? AND substr(t.date, 1, 7) <= ?
       )
       GROUP BY month`
    )
    .all(
      ...filters.params,
      firstMonth,
      lastMonth,
      ...filters.params,
      firstMonth,
      lastMonth
    ) as Array<{ month: string; total: number }>;

  const incMap = new Map(incomeRows.map((r) => [r.month, r.total]));
  const expMap = new Map(expenseRows.map((r) => [r.month, r.total]));

  const series = months.map((m) => {
    const income = incMap.get(m) ?? 0;
    const rawExpense = expMap.get(m) ?? 0;
    const expense = rawExpense < 0 ? Math.abs(rawExpense) : 0;
    return {
      month: m,
      income,
      expense,
      net: income + rawExpense,
    };
  });

  return c.json({ months: series });
});

// 6. Detailed Cash-Flow Sankey + Expandable YNAB Category × Month P&L Matrix
reportRoutes.get('/reports/cashflow-detail', (c) => {
  const mode = c.req.query('mode');
  const count = Math.min(Math.max(Number(c.req.query('months') || 6), 1), 24);
  const monthList = getLastNMonths(count, mode);
  const firstMonth = monthList[0];
  const lastMonth = monthList[monthList.length - 1];
  const sankeyMonth = c.req.query('sankey_month') || 'all';
  const filters = parseReportFilters(c);

  const incomeByPayeeRows = db
    .prepare(
      `SELECT
        month,
        TRIM(COALESCE(NULLIF(payee, ''), 'Income')) AS source_name,
        SUM(amount) AS total
       FROM (
         SELECT substr(t.date, 1, 7) AS month, t.payee AS payee, t.amount AS amount
         FROM transactions t
         JOIN accounts a ON a.id = t.account_id
         WHERE ${filters.sql} AND t.is_split = 0 AND t.is_income = 1
           AND substr(t.date, 1, 7) >= ? AND substr(t.date, 1, 7) <= ?
         UNION ALL
         SELECT substr(t.date, 1, 7) AS month, t.payee AS payee, s.amount AS amount
         FROM transaction_splits s
         JOIN transactions t ON t.id = s.transaction_id
         JOIN accounts a ON a.id = t.account_id
         WHERE ${filters.sql} AND t.is_split = 1 AND s.is_income = 1
           AND substr(t.date, 1, 7) >= ? AND substr(t.date, 1, 7) <= ?
       )
       GROUP BY month, source_name
       HAVING SUM(amount) > 0`
    )
    .all(
      ...filters.params,
      firstMonth,
      lastMonth,
      ...filters.params,
      firstMonth,
      lastMonth
    ) as Array<{ month: string; source_name: string; total: number }>;

  const expenseCatRows = db
    .prepare(
      `SELECT
        month,
        c.id AS category_id,
        c.name AS category_name,
        g.id AS group_id,
        g.name AS group_name,
        g.sort_order AS group_sort,
        c.sort_order AS cat_sort,
        SUM(amount) AS net_amount
       FROM (
         SELECT substr(t.date, 1, 7) AS month, t.category_id, t.amount
         FROM transactions t
         JOIN accounts a ON a.id = t.account_id
         WHERE ${filters.sql} AND t.is_split = 0 AND t.category_id IS NOT NULL
           AND substr(t.date, 1, 7) >= ? AND substr(t.date, 1, 7) <= ?
         UNION ALL
         SELECT substr(t.date, 1, 7) AS month, s.category_id, s.amount
         FROM transaction_splits s
         JOIN transactions t ON t.id = s.transaction_id
         JOIN accounts a ON a.id = t.account_id
         WHERE ${filters.sql} AND t.is_split = 1 AND s.category_id IS NOT NULL
           AND substr(t.date, 1, 7) >= ? AND substr(t.date, 1, 7) <= ?
       ) combined
       JOIN categories c ON c.id = combined.category_id
       JOIN category_groups g ON g.id = c.group_id
       GROUP BY month, c.id`
    )
    .all(
      ...filters.params,
      firstMonth,
      lastMonth,
      ...filters.params,
      firstMonth,
      lastMonth
    ) as Array<{
    month: string;
    category_id: number;
    category_name: string;
    group_id: number;
    group_name: string;
    group_sort: number;
    cat_sort: number;
    net_amount: number;
  }>;

  // Build income sources matrix
  const sourceAgg = new Map<string, Record<string, number>>();
  for (const r of incomeByPayeeRows) {
    let rec = sourceAgg.get(r.source_name);
    if (!rec) {
      rec = {};
      sourceAgg.set(r.source_name, rec);
    }
    rec[r.month] = (rec[r.month] ?? 0) + r.total;
  }

  const incomeSources = Array.from(sourceAgg.entries())
    .map(([payee, monthlyMap]) => {
      const monthly: Record<string, number> = {};
      let total = 0;
      for (const m of monthList) {
        const val = monthlyMap[m] ?? 0;
        monthly[m] = val;
        total += val;
      }
      return {
        payee,
        monthly,
        total,
        avg: Math.round(total / monthList.length),
      };
    })
    .filter((s) => s.total > 0)
    .sort((a, b) => b.total - a.total);

  // Build expense groups & categories matrix
  interface CatBuilder {
    category_id: number;
    category_name: string;
    cat_sort: number;
    monthly: Record<string, number>;
  }
  interface GrpBuilder {
    group_id: number;
    group_name: string;
    group_sort: number;
    cats: Map<number, CatBuilder>;
  }

  const grpMap = new Map<number, GrpBuilder>();
  for (const r of expenseCatRows) {
    const spent = r.net_amount < 0 ? Math.abs(r.net_amount) : 0;
    if (spent <= 0) continue;
    let grp = grpMap.get(r.group_id);
    if (!grp) {
      grp = {
        group_id: r.group_id,
        group_name: r.group_name,
        group_sort: r.group_sort,
        cats: new Map(),
      };
      grpMap.set(r.group_id, grp);
    }
    let cat = grp.cats.get(r.category_id);
    if (!cat) {
      cat = {
        category_id: r.category_id,
        category_name: r.category_name,
        cat_sort: r.cat_sort,
        monthly: {},
      };
      grp.cats.set(r.category_id, cat);
    }
    cat.monthly[r.month] = (cat.monthly[r.month] ?? 0) + spent;
  }

  const expenseGroups = Array.from(grpMap.values())
    .sort((a, b) => a.group_sort - b.group_sort || a.group_id - b.group_id)
    .map((grp) => {
      const categories = Array.from(grp.cats.values())
        .sort((a, b) => a.cat_sort - b.cat_sort || a.category_id - b.category_id)
        .map((cat) => {
          const monthly: Record<string, number> = {};
          let total = 0;
          for (const m of monthList) {
            const v = cat.monthly[m] ?? 0;
            monthly[m] = v;
            total += v;
          }
          return {
            category_id: cat.category_id,
            category_name: cat.category_name,
            monthly,
            total,
            avg: Math.round(total / monthList.length),
          };
        })
        .filter((cItem) => cItem.total > 0);

      const monthly: Record<string, number> = {};
      let total = 0;
      for (const m of monthList) {
        const v = categories.reduce((s, cItem) => s + (cItem.monthly[m] ?? 0), 0);
        monthly[m] = v;
        total += v;
      }

      return {
        group_id: grp.group_id,
        group_name: grp.group_name,
        monthly,
        total,
        avg: Math.round(total / monthList.length),
        categories,
      };
    })
    .filter((g) => g.total > 0);

  const months = monthList.map((m) => {
    const inc = incomeSources.reduce((s, src) => s + (src.monthly[m] ?? 0), 0);
    const exp = expenseGroups.reduce((s, grp) => s + (grp.monthly[m] ?? 0), 0);
    const net = inc - exp;
    const savingsRate = inc > 0 ? Math.round((net / inc) * 100) : null;
    return {
      month: m,
      income: inc,
      expense: exp,
      net,
      savings_rate: savingsRate,
    };
  });

  // Sankey flow data (either for a single month in monthList or across all months in range)
  const targetMonths =
    sankeyMonth !== 'all' && monthList.includes(sankeyMonth) ? [sankeyMonth] : monthList;

  const rawInflows = incomeSources
    .map((src) => ({
      name: src.payee,
      amount: targetMonths.reduce((s, m) => s + (src.monthly[m] ?? 0), 0),
    }))
    .filter((i) => i.amount > 0)
    .sort((a, b) => b.amount - a.amount);

  const topInflows = rawInflows.slice(0, 5);
  const restInflowAmt = rawInflows.slice(5).reduce((s, i) => s + i.amount, 0);
  if (restInflowAmt > 0) {
    topInflows.push({ name: 'Other Income', amount: restInflowAmt });
  }

  const outflows = expenseGroups
    .map((grp) => ({
      group_id: grp.group_id,
      name: grp.group_name,
      amount: targetMonths.reduce((s, m) => s + (grp.monthly[m] ?? 0), 0),
    }))
    .filter((o) => o.amount > 0)
    .sort((a, b) => b.amount - a.amount);

  const totalSankeyIncome = topInflows.reduce((s, i) => s + i.amount, 0);
  const totalSankeyExpense = outflows.reduce((s, o) => s + o.amount, 0);
  const netSavings = Math.max(0, totalSankeyIncome - totalSankeyExpense);
  const fromReserves = Math.max(0, totalSankeyExpense - totalSankeyIncome);

  return c.json({
    month_list: monthList,
    months,
    income_sources: incomeSources,
    expense_groups: expenseGroups,
    sankey: {
      sankey_month: sankeyMonth,
      total_income: totalSankeyIncome,
      total_expense: totalSankeyExpense,
      net_savings: netSavings,
      from_reserves: fromReserves,
      inflows: topInflows,
      outflows,
    },
  });
});

// 7. Net Worth + Sliceable Account Scopes + Drivers + FIFO Age of Money
reportRoutes.get('/reports/net-worth', (c) => {
  const mode = c.req.query('mode');
  const count = Math.min(Math.max(Number(c.req.query('months') || 12), 1), 36);
  const scope = c.req.query('scope') || 'all'; // all | liquid | investments | debt | on_budget
  const months = getLastNMonths(count, mode);

  const allAccounts = db
    .prepare(
      `SELECT id, name, type, logo_domain, on_budget, closed
       FROM accounts
       ORDER BY sort_order ASC, id ASC`
    )
    .all() as Array<{
    id: number;
    name: string;
    type: string;
    logo_domain: string;
    on_budget: number;
    closed: number;
  }>;

  const accounts = allAccounts.filter((acc) => {
    if (scope === 'liquid') {
      return acc.type === 'checking' || acc.type === 'savings' || acc.type === 'cash';
    }
    if (scope === 'investments') {
      return acc.type === 'investment' || acc.type === 'asset';
    }
    if (scope === 'debt') {
      return acc.type === 'credit' || acc.type === 'loan';
    }
    if (scope === 'on_budget') {
      return acc.on_budget === 1;
    }
    return true;
  });

  const stmt = db.prepare(
    `SELECT account_id, COALESCE(SUM(amount), 0) AS balance
     FROM transactions
     WHERE date <= ?
     GROUP BY account_id`
  );

  // Precompute FIFO Age of Money at each month-end and today
  const todayISO = getLocalTodayISO();
  const monthEndCutoffs = months.map((m) => {
    const mEnd = getMonthEnd(m);
    return mEnd > todayISO ? todayISO : mEnd;
  });
  const aomMap = computeFifoAgeOfMoneyAtDates([...monthEndCutoffs, todayISO]);

  const series = months.map((m, idx) => {
    const endDate = getMonthEnd(m);
    const balances = stmt.all(endDate) as Array<{ account_id: number; balance: number }>;
    const balMap = new Map(balances.map((b) => [b.account_id, b.balance]));

    let assets = 0;
    let debts = 0;
    for (const acc of accounts) {
      const bal = balMap.get(acc.id) ?? 0;
      if (bal >= 0) {
        assets += bal;
      } else {
        debts += Math.abs(bal);
      }
    }

    return {
      month: m,
      assets,
      debts,
      net_worth: assets - debts,
      age_of_money: aomMap.get(monthEndCutoffs[idx]) ?? null,
    };
  });

  // Compute Account-level Net Worth Drivers across the selected window
  const baselineDate = getMonthEnd(shiftMonthStr(months[0], -1));
  const latestDate = getMonthEnd(months[months.length - 1]);
  const startBalRows = stmt.all(baselineDate) as Array<{ account_id: number; balance: number }>;
  const endBalRows = stmt.all(latestDate) as Array<{ account_id: number; balance: number }>;
  const startBalMap = new Map(startBalRows.map((r) => [r.account_id, r.balance]));
  const endBalMap = new Map(endBalRows.map((r) => [r.account_id, r.balance]));

  const drivers = accounts
    .map((acc) => {
      const startBal = startBalMap.get(acc.id) ?? 0;
      const endBal = endBalMap.get(acc.id) ?? 0;
      return {
        account_id: acc.id,
        name: acc.name,
        type: acc.type,
        logo_domain: acc.logo_domain || null,
        on_budget: acc.on_budget,
        start_balance: startBal,
        end_balance: endBal,
        delta: endBal - startBal,
      };
    })
    .filter((d) => d.start_balance !== 0 || d.end_balance !== 0 || d.delta !== 0)
    .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));

  // Compute Cash Runway / Days of Buffering
  const liquidRow = db
    .prepare(
      `SELECT COALESCE(SUM(t.amount), 0) AS cash
       FROM accounts a
       LEFT JOIN transactions t ON t.account_id = a.id
       WHERE a.closed = 0 AND a.type IN ('checking', 'savings', 'cash')`
    )
    .get() as { cash: number };

  const ninetyDaysAgo = new Date(Date.now() - 90 * 86400_000).toISOString().slice(0, 10);
  const burnRow = db
    .prepare(
      `SELECT COALESCE(SUM(ABS(t.amount)), 0) AS outflow, MIN(t.date) AS min_date
       FROM transactions t
       JOIN accounts a ON a.id = t.account_id
       WHERE a.on_budget = 1
         AND t.amount < 0
         AND t.transfer_account_id IS NULL
         AND t.payee NOT IN ('Starting Balance', 'Reconciliation Balance Adjustment')
         AND t.date >= ?`
    )
    .get(ninetyDaysAgo) as { outflow: number; min_date: string | null };

  let windowDays = 90;
  if (burnRow.min_date) {
    const elapsed = Math.ceil(
      (Date.now() - new Date(`${burnRow.min_date}T00:00:00Z`).getTime()) / 86400_000
    );
    windowDays = Math.min(90, Math.max(7, elapsed));
  }
  const liquidCash = Math.max(0, liquidRow.cash);
  const dailyBurnRate = burnRow.outflow > 0 ? Math.round(burnRow.outflow / windowDays) : 0;
  const daysOfBuffering =
    dailyBurnRate > 0 ? Math.round(liquidCash / dailyBurnRate) : null;

  return c.json({
    months: series,
    age_of_money: aomMap.get(todayISO) ?? null,
    drivers,
    buffering: {
      liquid_cash: liquidCash,
      daily_burn_rate: dailyBurnRate,
      days_of_buffering: daysOfBuffering,
    },
  });
});
