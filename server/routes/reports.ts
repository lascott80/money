import { Hono } from 'hono';
import { db } from '../db.js';
import { requireAuth } from '../auth.js';

export const reportRoutes = new Hono();
reportRoutes.use('*', requireAuth);

function getLastNMonths(n: number): string[] {
  const months: string[] = [];
  const now = new Date();
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    months.push(d.toISOString().slice(0, 7));
  }
  return months;
}

function getMonthEnd(month: string): string {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(y, m, 0));
  return d.toISOString().slice(0, 10);
}

reportRoutes.get('/reports/spending', (c) => {
  const nowMonth = new Date().toISOString().slice(0, 7);
  const start = c.req.query('start') || `${nowMonth}-01`;
  const end = c.req.query('end') || getMonthEnd(nowMonth);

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
        WHERE a.on_budget = 1 AND t.is_split = 0 AND t.category_id IS NOT NULL
          AND t.date >= ? AND t.date <= ?
        UNION ALL
        SELECT s.category_id, s.amount
        FROM transaction_splits s
        JOIN transactions t ON t.id = s.transaction_id
        JOIN accounts a ON a.id = t.account_id
        WHERE a.on_budget = 1 AND t.is_split = 1 AND s.category_id IS NOT NULL
          AND t.date >= ? AND t.date <= ?
      ) combined
      JOIN categories c ON c.id = combined.category_id
      JOIN category_groups g ON g.id = c.group_id
      GROUP BY c.id
      HAVING SUM(amount) < 0
      ORDER BY SUM(amount) ASC`
    )
    .all(start, end, start, end) as Array<{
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

  return c.json({ start, end, total_spent: totalSpent, by_group: byGroup, by_category: byCategory });
});

reportRoutes.get('/reports/income-vs-expense', (c) => {
  const count = Math.min(Math.max(Number(c.req.query('months') || 6), 1), 24);
  const months = getLastNMonths(count);
  const firstMonth = months[0];

  const incomeRows = db
    .prepare(
      `SELECT month, SUM(amount) AS total
       FROM (
         SELECT substr(t.date, 1, 7) AS month, t.amount
         FROM transactions t
         JOIN accounts a ON a.id = t.account_id
         WHERE a.on_budget = 1 AND t.is_split = 0 AND t.is_income = 1 AND substr(t.date, 1, 7) >= ?
         UNION ALL
         SELECT substr(t.date, 1, 7) AS month, s.amount
         FROM transaction_splits s
         JOIN transactions t ON t.id = s.transaction_id
         JOIN accounts a ON a.id = t.account_id
         WHERE a.on_budget = 1 AND t.is_split = 1 AND s.is_income = 1 AND substr(t.date, 1, 7) >= ?
       )
       GROUP BY month`
    )
    .all(firstMonth, firstMonth) as Array<{ month: string; total: number }>;

  const expenseRows = db
    .prepare(
      `SELECT month, SUM(amount) AS total
       FROM (
         SELECT substr(t.date, 1, 7) AS month, t.amount
         FROM transactions t
         JOIN accounts a ON a.id = t.account_id
         WHERE a.on_budget = 1 AND t.is_split = 0 AND t.category_id IS NOT NULL AND substr(t.date, 1, 7) >= ?
         UNION ALL
         SELECT substr(t.date, 1, 7) AS month, s.amount
         FROM transaction_splits s
         JOIN transactions t ON t.id = s.transaction_id
         JOIN accounts a ON a.id = t.account_id
         WHERE a.on_budget = 1 AND t.is_split = 1 AND s.category_id IS NOT NULL AND substr(t.date, 1, 7) >= ?
       )
       GROUP BY month`
    )
    .all(firstMonth, firstMonth) as Array<{ month: string; total: number }>;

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

reportRoutes.get('/reports/net-worth', (c) => {
  const count = Math.min(Math.max(Number(c.req.query('months') || 12), 1), 36);
  const months = getLastNMonths(count);

  const accounts = db.prepare('SELECT id, type FROM accounts').all() as Array<{ id: number; type: string }>;

  const stmt = db.prepare(
    `SELECT account_id, COALESCE(SUM(amount), 0) AS balance
     FROM transactions
     WHERE date <= ?
     GROUP BY account_id`
  );

  const series = months.map((m) => {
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
    };
  });

  return c.json({ months: series });
});
