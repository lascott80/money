import { Hono } from 'hono';
import { db } from '../db.js';
import { requireAuth } from '../auth.js';

export const budgetRoutes = new Hono();
budgetRoutes.use('*', requireAuth);

function getPreviousMonth(month: string): string {
  const [yStr, mStr] = month.split('-');
  let y = Number(yStr);
  let m = Number(mStr) - 1;
  if (m < 1) {
    m = 12;
    y -= 1;
  }
  return `${y}-${String(m).padStart(2, '0')}`;
}

function isValidMonth(month: string): boolean {
  return /^\d{4}-\d{2}$/.test(month);
}

type TargetMode = 'monthly_set_aside' | 'monthly_refill' | 'balance_by_date';

function normalizeTargetMode(mode?: string): TargetMode {
  if (mode === 'monthly_refill' || mode === 'balance_by_date') return mode;
  return 'monthly_set_aside';
}

function computeTargetRequirement(
  targetAmount: number,
  rawType: string | undefined,
  targetMonth: string | undefined,
  currentMonth: string,
  carryover: number,
  budgeted: number
): { monthlyNeeded: number; underfunded: number } {
  if (!targetAmount || targetAmount <= 0) {
    return { monthlyNeeded: 0, underfunded: 0 };
  }
  const tType = normalizeTargetMode(rawType);
  if (tType === 'monthly_refill') {
    const needed = Math.max(0, targetAmount - Math.max(0, carryover));
    return { monthlyNeeded: needed, underfunded: Math.max(0, needed - budgeted) };
  }
  if (tType === 'balance_by_date' && targetMonth && isValidMonth(targetMonth)) {
    const [cy, cm] = currentMonth.split('-').map(Number);
    const [ty, tm] = targetMonth.split('-').map(Number);
    const monthsLeft = Math.max(1, (ty - cy) * 12 + (tm - cm) + 1);
    const remainingTotal = Math.max(0, targetAmount - Math.max(0, carryover));
    const needed = Math.ceil(remainingTotal / monthsLeft);
    return { monthlyNeeded: needed, underfunded: Math.max(0, needed - budgeted) };
  }
  return {
    monthlyNeeded: targetAmount,
    underfunded: Math.max(0, targetAmount - budgeted),
  };
}

function isCcPaymentsEnabled(): boolean {
  const row = db
    .prepare("SELECT value FROM app_settings WHERE key = 'cc_payment_envelopes'")
    .get() as { value: string } | undefined;
  return row ? row.value === '1' : true;
}

budgetRoutes.get('/budget', (c) => {
  const month = c.req.query('month') || new Date().toISOString().slice(0, 7);
  if (!isValidMonth(month)) {
    return c.json({ error: 'Invalid month format (expected YYYY-MM)' }, 400);
  }

  const incomeRow = db
    .prepare('SELECT budgeted, notes FROM monthly_income_budgets WHERE month = ?')
    .get(month) as { budgeted: number; notes: string } | undefined;

  const budgetedIncome = incomeRow?.budgeted ?? 0;
  const incomeNotes = incomeRow?.notes ?? '';

  // Actual income for the month
  const nonSplitIncome = db
    .prepare(
      `SELECT COALESCE(SUM(t.amount), 0) AS total
       FROM transactions t
       JOIN accounts a ON a.id = t.account_id
       WHERE a.on_budget = 1
         AND t.is_split = 0
         AND t.is_income = 1
         AND substr(t.date, 1, 7) = ?`
    )
    .get(month) as { total: number };

  const splitIncome = db
    .prepare(
      `SELECT COALESCE(SUM(s.amount), 0) AS total
       FROM transaction_splits s
       JOIN transactions t ON t.id = s.transaction_id
       JOIN accounts a ON a.id = t.account_id
       WHERE a.on_budget = 1
         AND t.is_split = 1
         AND s.is_income = 1
         AND substr(t.date, 1, 7) = ?`
    )
    .get(month) as { total: number };

  const actualIncome = nonSplitIncome.total + splitIncome.total;

  // Activity by category for the current month
  const activityRows = db
    .prepare(
      `SELECT category_id, SUM(amount) AS activity
       FROM (
         SELECT t.category_id, t.amount
         FROM transactions t
         JOIN accounts a ON a.id = t.account_id
         WHERE a.on_budget = 1
           AND t.is_split = 0
           AND t.category_id IS NOT NULL
           AND substr(t.date, 1, 7) = ?
         UNION ALL
         SELECT s.category_id, s.amount
         FROM transaction_splits s
         JOIN transactions t ON t.id = s.transaction_id
         JOIN accounts a ON a.id = t.account_id
         WHERE a.on_budget = 1
           AND t.is_split = 1
           AND s.category_id IS NOT NULL
           AND substr(t.date, 1, 7) = ?
       )
       GROUP BY category_id`
    )
    .all(month, month) as Array<{ category_id: number; activity: number }>;

  const activityByCategory = new Map<number, number>();
  for (const row of activityRows) {
    activityByCategory.set(row.category_id, row.activity);
  }

  // Prior activity & budgets for rollover (sinking fund) categories/groups
  const priorActivityRows = db
    .prepare(
      `SELECT category_id, SUM(amount) AS activity
       FROM (
         SELECT t.category_id, t.amount
         FROM transactions t
         JOIN accounts a ON a.id = t.account_id
         WHERE a.on_budget = 1
           AND t.is_split = 0
           AND t.category_id IS NOT NULL
           AND substr(t.date, 1, 7) < ?
         UNION ALL
         SELECT s.category_id, s.amount
         FROM transaction_splits s
         JOIN transactions t ON t.id = s.transaction_id
         JOIN accounts a ON a.id = t.account_id
         WHERE a.on_budget = 1
           AND t.is_split = 1
           AND s.category_id IS NOT NULL
           AND substr(t.date, 1, 7) < ?
       )
       GROUP BY category_id`
    )
    .all(month, month) as Array<{ category_id: number; activity: number }>;

  const priorActivityByCat = new Map<number, number>();
  for (const row of priorActivityRows) {
    priorActivityByCat.set(row.category_id, row.activity);
  }

  const priorBudgetRows = db
    .prepare(
      `SELECT target_type, target_id, COALESCE(SUM(budgeted), 0) AS total
       FROM monthly_budgets
       WHERE month < ?
       GROUP BY target_type, target_id`
    )
    .all(month) as Array<{ target_type: 'category' | 'group'; target_id: number; total: number }>;

  const priorGroupBudgets = new Map<number, number>();
  const priorCategoryBudgets = new Map<number, number>();
  for (const row of priorBudgetRows) {
    if (row.target_type === 'group') {
      priorGroupBudgets.set(row.target_id, row.total);
    } else {
      priorCategoryBudgets.set(row.target_id, row.total);
    }
  }

  // Uncategorized activity on on-budget accounts
  const uncategorizedRow = db
    .prepare(
      `SELECT COALESCE(SUM(t.amount), 0) AS total, COUNT(*) AS count
       FROM transactions t
       JOIN accounts a ON a.id = t.account_id
       LEFT JOIN accounts ta ON ta.id = t.transfer_account_id
       WHERE a.on_budget = 1
         AND t.is_split = 0
         AND t.is_income = 0
         AND t.category_id IS NULL
         AND t.payee NOT IN ('Starting Balance', 'Reconciliation Balance Adjustment')
         AND NOT (t.transfer_account_id IS NOT NULL AND ta.on_budget = 1)
         AND substr(t.date, 1, 7) = ?`
    )
    .get(month) as { total: number; count: number };

  // Monthly budget allocations for this month
  const budgetRows = db
    .prepare('SELECT target_type, target_id, budgeted FROM monthly_budgets WHERE month = ?')
    .all(month) as Array<{ target_type: 'category' | 'group'; target_id: number; budgeted: number }>;

  const groupBudgets = new Map<number, number>();
  const categoryBudgets = new Map<number, number>();
  for (const row of budgetRows) {
    if (row.target_type === 'group') {
      groupBudgets.set(row.target_id, row.budgeted);
    } else {
      categoryBudgets.set(row.target_id, row.budgeted);
    }
  }

  const groupsRaw = db
    .prepare('SELECT * FROM category_groups WHERE archived = 0 ORDER BY sort_order ASC, id ASC')
    .all() as Array<{
    id: number;
    name: string;
    budget_mode: 'category' | 'group';
    sort_order: number;
    archived: number;
    target_amount: number;
    target_type: string;
    target_month: string;
    rollover: number;
    notes: string;
  }>;

  const categoriesRaw = db
    .prepare('SELECT * FROM categories WHERE archived = 0 ORDER BY sort_order ASC, id ASC')
    .all() as Array<{
    id: number;
    group_id: number;
    name: string;
    sort_order: number;
    archived: number;
    target_amount: number;
    target_type: string;
    target_month: string;
    rollover: number;
    notes: string;
  }>;

  const catsByGroup = new Map<number, typeof categoriesRaw>();
  for (const cat of categoriesRaw) {
    const arr = catsByGroup.get(cat.group_id) || [];
    arr.push(cat);
    catsByGroup.set(cat.group_id, arr);
  }

  let totalBudgeted = 0;
  let totalActivity = 0;
  let totalUnderfunded = 0;

  const groups = groupsRaw.map((g) => {
    const rawChildren = catsByGroup.get(g.id) || [];

    const children = rawChildren.map((cat) => {
      const catActivity = activityByCategory.get(cat.id) ?? 0;
      const catBudgeted = g.budget_mode === 'category' ? (categoryBudgets.get(cat.id) ?? 0) : 0;
      const catMode = normalizeTargetMode(cat.target_type);
      const effectiveRollover = cat.rollover === 1 || catMode === 'balance_by_date' ? 1 : 0;
      const catCarryover =
        g.budget_mode === 'category' && effectiveRollover === 1
          ? (priorCategoryBudgets.get(cat.id) ?? 0) + (priorActivityByCat.get(cat.id) ?? 0)
          : 0;
      const catAvailable = g.budget_mode === 'category' ? catCarryover + catBudgeted + catActivity : 0;
      const catTarget = g.budget_mode === 'category' ? (cat.target_amount ?? 0) : 0;
      const req =
        g.budget_mode === 'category'
          ? computeTargetRequirement(catTarget, catMode, cat.target_month, month, catCarryover, catBudgeted)
          : { monthlyNeeded: 0, underfunded: 0 };

      if (g.budget_mode === 'category') {
        totalUnderfunded += req.underfunded;
      }

      return {
        id: cat.id,
        group_id: cat.group_id,
        name: cat.name,
        sort_order: cat.sort_order,
        target_amount: cat.target_amount ?? 0,
        target_type: catMode,
        target_month: cat.target_month ?? '',
        monthly_target_needed: req.monthlyNeeded,
        rollover: effectiveRollover,
        notes: cat.notes ?? '',
        carryover: catCarryover,
        budgeted: catBudgeted,
        activity: catActivity,
        available: catAvailable,
        underfunded: req.underfunded,
      };
    });

    const groupActivity = children.reduce((sum, c) => sum + c.activity, 0);
    const groupBudgeted =
      g.budget_mode === 'group'
        ? (groupBudgets.get(g.id) ?? 0)
        : children.reduce((sum, c) => sum + c.budgeted, 0);

    const groupTargetMode = normalizeTargetMode(g.target_type);
    const effectiveGroupRollover = g.rollover === 1 || groupTargetMode === 'balance_by_date' ? 1 : 0;

    const groupCarryover =
      g.budget_mode === 'group'
        ? effectiveGroupRollover === 1
          ? (priorGroupBudgets.get(g.id) ?? 0) +
            rawChildren.reduce((sum, c) => sum + (priorActivityByCat.get(c.id) ?? 0), 0)
          : 0
        : children.reduce((sum, c) => sum + c.carryover, 0);

    const groupAvailable =
      g.budget_mode === 'group'
        ? groupCarryover + groupBudgeted + groupActivity
        : children.reduce((sum, c) => sum + c.available, 0);

    const groupReq =
      g.budget_mode === 'group'
        ? computeTargetRequirement(
            g.target_amount ?? 0,
            groupTargetMode,
            g.target_month,
            month,
            groupCarryover,
            groupBudgeted
          )
        : {
            monthlyNeeded: children.reduce((sum, c) => sum + c.monthly_target_needed, 0),
            underfunded: children.reduce((sum, c) => sum + c.underfunded, 0),
          };

    if (g.budget_mode === 'group') {
      totalUnderfunded += groupReq.underfunded;
    }

    totalBudgeted += groupBudgeted;
    totalActivity += groupActivity;

    return {
      id: g.id,
      name: g.name,
      budget_mode: g.budget_mode,
      sort_order: g.sort_order,
      target_amount: g.target_amount ?? 0,
      target_type: groupTargetMode,
      target_month: g.target_month ?? '',
      monthly_target_needed: groupReq.monthlyNeeded,
      rollover: effectiveGroupRollover,
      notes: g.notes ?? '',
      carryover: groupCarryover,
      budgeted: groupBudgeted,
      activity: groupActivity,
      available: groupAvailable,
      underfunded: groupReq.underfunded,
      categories: children,
    };
  });

  // Credit Card Payment Envelopes
  const ccEnabled = isCcPaymentsEnabled();
  const ccAccounts = db
    .prepare(
      `SELECT a.id, a.name, a.logo_domain,
              COALESCE(SUM(CASE WHEN t.date <= ? THEN t.amount ELSE 0 END), 0) AS balance
       FROM accounts a
       LEFT JOIN transactions t ON t.account_id = a.id
       WHERE a.type = 'credit' AND a.on_budget = 1 AND a.closed = 0
       GROUP BY a.id
       ORDER BY a.sort_order ASC, a.id ASC`
    )
    .all(`${month}-31`) as Array<{ id: number; name: string; logo_domain: string; balance: number }>;

  const ccBudgetRows = db
    .prepare('SELECT account_id, budgeted FROM cc_payment_budgets WHERE month = ?')
    .all(month) as Array<{ account_id: number; budgeted: number }>;
  const ccBudgetsByAcc = new Map(ccBudgetRows.map((r) => [r.account_id, r.budgeted]));

  const ccPriorBudgetRows = db
    .prepare(
      `SELECT account_id, COALESCE(SUM(budgeted), 0) AS total
       FROM cc_payment_budgets
       WHERE month < ?
       GROUP BY account_id`
    )
    .all(month) as Array<{ account_id: number; total: number }>;
  const ccPriorBudgetsByAcc = new Map(ccPriorBudgetRows.map((r) => [r.account_id, r.total]));

  const creditCards = ccAccounts.map((acc) => {
    // Categorized spending charged on this card in current month
    const curSpendRow = db
      .prepare(
        `SELECT COALESCE(SUM(spent), 0) AS total FROM (
           SELECT ABS(t.amount) AS spent FROM transactions t
           WHERE t.account_id = ? AND t.is_split = 0 AND t.category_id IS NOT NULL AND t.amount < 0 AND substr(t.date, 1, 7) = ?
           UNION ALL
           SELECT ABS(s.amount) AS spent FROM transaction_splits s
           JOIN transactions t ON t.id = s.transaction_id
           WHERE t.account_id = ? AND t.is_split = 1 AND s.category_id IS NOT NULL AND s.amount < 0 AND substr(t.date, 1, 7) = ?
         )`
      )
      .get(acc.id, month, acc.id, month) as { total: number };

    const priorSpendRow = db
      .prepare(
        `SELECT COALESCE(SUM(spent), 0) AS total FROM (
           SELECT ABS(t.amount) AS spent FROM transactions t
           WHERE t.account_id = ? AND t.is_split = 0 AND t.category_id IS NOT NULL AND t.amount < 0 AND substr(t.date, 1, 7) < ?
           UNION ALL
           SELECT ABS(s.amount) AS spent FROM transaction_splits s
           JOIN transactions t ON t.id = s.transaction_id
           WHERE t.account_id = ? AND t.is_split = 1 AND s.category_id IS NOT NULL AND s.amount < 0 AND substr(t.date, 1, 7) < ?
         )`
      )
      .get(acc.id, month, acc.id, month) as { total: number };

    const curPaymentsRow = db
      .prepare(
        `SELECT COALESCE(SUM(amount), 0) AS total
         FROM transactions
         WHERE account_id = ? AND transfer_account_id IS NOT NULL AND amount > 0 AND substr(date, 1, 7) = ?`
      )
      .get(acc.id, month) as { total: number };

    const priorPaymentsRow = db
      .prepare(
        `SELECT COALESCE(SUM(amount), 0) AS total
         FROM transactions
         WHERE account_id = ? AND transfer_account_id IS NOT NULL AND amount > 0 AND substr(date, 1, 7) < ?`
      )
      .get(acc.id, month) as { total: number };

    const ccBudgeted = ccEnabled ? (ccBudgetsByAcc.get(acc.id) ?? 0) : 0;
    if (ccEnabled) {
      totalBudgeted += ccBudgeted;
    }

    const priorPool = Math.max(
      0,
      priorSpendRow.total + (ccPriorBudgetsByAcc.get(acc.id) ?? 0) - priorPaymentsRow.total
    );
    const availableForPayment = Math.max(
      0,
      priorPool + curSpendRow.total + ccBudgeted - curPaymentsRow.total
    );
    const debt = acc.balance < 0 ? Math.abs(acc.balance) : 0;
    const shortfall = Math.max(0, debt - availableForPayment);

    return {
      account_id: acc.id,
      name: acc.name,
      logo_domain: acc.logo_domain,
      balance: acc.balance,
      budgeted: ccBudgeted,
      funded_spending: curSpendRow.total,
      payments: curPaymentsRow.total,
      available_for_payment: availableForPayment,
      shortfall,
    };
  });

  return c.json({
    month,
    income: {
      budgeted: budgetedIncome,
      actual: actualIncome,
      notes: incomeNotes,
    },
    summary: {
      budgeted_income: budgetedIncome,
      actual_income: actualIncome,
      total_budgeted: totalBudgeted,
      total_activity: totalActivity,
      total_underfunded: totalUnderfunded,
      left_to_budget: budgetedIncome - totalBudgeted,
      net_cash_flow: actualIncome + totalActivity,
    },
    uncategorized: {
      amount: uncategorizedRow.total,
      count: uncategorizedRow.count,
    },
    cc_payments_enabled: ccEnabled,
    credit_cards: creditCards,
    groups,
  });
});

budgetRoutes.put('/budget/income', async (c) => {
  const body = await c.req.json<{ month?: string; budgeted?: number; notes?: string }>();
  if (!body.month || !isValidMonth(body.month)) {
    return c.json({ error: 'Valid month (YYYY-MM) is required' }, 400);
  }
  const budgeted = Number.isInteger(body.budgeted) ? Math.max(0, body.budgeted!) : 0;
  const notes = body.notes ?? '';

  db.prepare(
    `INSERT INTO monthly_income_budgets (month, budgeted, notes)
     VALUES (?, ?, ?)
     ON CONFLICT(month) DO UPDATE SET budgeted = excluded.budgeted, notes = excluded.notes`
  ).run(body.month, budgeted, notes);

  return c.json({ ok: true, month: body.month, budgeted, notes });
});

budgetRoutes.put('/budget/allocation', async (c) => {
  const body = await c.req.json<{
    month?: string;
    target_type?: 'category' | 'group';
    target_id?: number;
    budgeted?: number;
  }>();

  if (!body.month || !isValidMonth(body.month)) {
    return c.json({ error: 'Valid month (YYYY-MM) is required' }, 400);
  }
  if (body.target_type !== 'category' && body.target_type !== 'group') {
    return c.json({ error: 'target_type must be category or group' }, 400);
  }
  if (!Number.isInteger(body.target_id)) {
    return c.json({ error: 'target_id is required' }, 400);
  }
  const budgeted = Number.isInteger(body.budgeted) ? Math.max(0, body.budgeted!) : 0;

  db.prepare(
    `INSERT INTO monthly_budgets (month, target_type, target_id, budgeted)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(month, target_type, target_id) DO UPDATE SET budgeted = excluded.budgeted`
  ).run(body.month, body.target_type, body.target_id, budgeted);

  return c.json({ ok: true, month: body.month, target_type: body.target_type, target_id: body.target_id, budgeted });
});

budgetRoutes.put('/budget/cc-settings', async (c) => {
  const body = await c.req.json<{ enabled?: boolean }>();
  const val = body.enabled ? '1' : '0';
  db.prepare(
    `INSERT INTO app_settings (key, value) VALUES ('cc_payment_envelopes', ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`
  ).run(val);
  return c.json({ ok: true, cc_payments_enabled: body.enabled === true });
});

budgetRoutes.put('/budget/cc-allocation', async (c) => {
  const body = await c.req.json<{ month?: string; account_id?: number; budgeted?: number }>();
  if (!body.month || !isValidMonth(body.month)) {
    return c.json({ error: 'Valid month (YYYY-MM) is required' }, 400);
  }
  if (!Number.isInteger(body.account_id)) {
    return c.json({ error: 'account_id is required' }, 400);
  }
  const budgeted = Number.isInteger(body.budgeted) ? Math.max(0, body.budgeted!) : 0;
  db.prepare(
    `INSERT INTO cc_payment_budgets (month, account_id, budgeted)
     VALUES (?, ?, ?)
     ON CONFLICT(month, account_id) DO UPDATE SET budgeted = excluded.budgeted`
  ).run(body.month, body.account_id, budgeted);
  return c.json({ ok: true, month: body.month, account_id: body.account_id, budgeted });
});

budgetRoutes.post('/budget/auto-assign-underfunded', async (c) => {
  const body = await c.req.json<{ month?: string }>();
  if (!body.month || !isValidMonth(body.month)) {
    return c.json({ error: 'Valid month (YYYY-MM) is required' }, 400);
  }
  const month = body.month;

  const previous: Array<{ target_type: 'category' | 'group'; target_id: number; budgeted: number }> = [];

  const updatedCount = db.transaction(() => {
    const existingRows = db
      .prepare('SELECT target_type, target_id, budgeted FROM monthly_budgets WHERE month = ?')
      .all(month) as Array<{ target_type: 'category' | 'group'; target_id: number; budgeted: number }>;

    const curMap = new Map<string, number>();
    for (const r of existingRows) {
      curMap.set(`${r.target_type}:${r.target_id}`, r.budgeted);
    }

    const priorActivityRows = db
      .prepare(
        `SELECT category_id, SUM(amount) AS activity
         FROM (
           SELECT t.category_id, t.amount FROM transactions t
           JOIN accounts a ON a.id = t.account_id
           WHERE a.on_budget = 1 AND t.is_split = 0 AND t.category_id IS NOT NULL AND substr(t.date, 1, 7) < ?
           UNION ALL
           SELECT s.category_id, s.amount FROM transaction_splits s
           JOIN transactions t ON t.id = s.transaction_id
           JOIN accounts a ON a.id = t.account_id
           WHERE a.on_budget = 1 AND t.is_split = 1 AND s.category_id IS NOT NULL AND substr(t.date, 1, 7) < ?
         ) GROUP BY category_id`
      )
      .all(month, month) as Array<{ category_id: number; activity: number }>;
    const priorActMap = new Map(priorActivityRows.map((r) => [r.category_id, r.activity]));

    const priorBudgetRows = db
      .prepare(
        `SELECT target_type, target_id, COALESCE(SUM(budgeted), 0) AS total
         FROM monthly_budgets WHERE month < ? GROUP BY target_type, target_id`
      )
      .all(month) as Array<{ target_type: string; target_id: number; total: number }>;
    const priorBudMap = new Map(priorBudgetRows.map((r) => [`${r.target_type}:${r.target_id}`, r.total]));

    const upsert = db.prepare(
      `INSERT INTO monthly_budgets (month, target_type, target_id, budgeted)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(month, target_type, target_id) DO UPDATE SET budgeted = excluded.budgeted`
    );

    const groups = db
      .prepare('SELECT id, budget_mode, target_amount, target_type, target_month, rollover FROM category_groups WHERE archived = 0')
      .all() as Array<{ id: number; budget_mode: 'category' | 'group'; target_amount: number; target_type: string; target_month: string; rollover: number }>;

    const cats = db
      .prepare('SELECT id, group_id, target_amount, target_type, target_month, rollover FROM categories WHERE archived = 0')
      .all() as Array<{ id: number; group_id: number; target_amount: number; target_type: string; target_month: string; rollover: number }>;

    const groupModeById = new Map(groups.map((g) => [g.id, g.budget_mode]));
    let count = 0;

    for (const g of groups) {
      if (g.budget_mode === 'group' && g.target_amount > 0) {
        const cur = curMap.get(`group:${g.id}`) ?? 0;
        const gMode = normalizeTargetMode(g.target_type);
        const effRoll = g.rollover === 1 || gMode === 'balance_by_date';
        const gChildren = cats.filter((c) => c.group_id === g.id);
        const carry = effRoll
          ? (priorBudMap.get(`group:${g.id}`) ?? 0) +
            gChildren.reduce((s, c) => s + (priorActMap.get(c.id) ?? 0), 0)
          : 0;
        const req = computeTargetRequirement(g.target_amount, gMode, g.target_month, month, carry, cur);
        if (req.underfunded > 0) {
          previous.push({ target_type: 'group', target_id: g.id, budgeted: cur });
          upsert.run(month, 'group', g.id, cur + req.underfunded);
          count++;
        }
      }
    }

    for (const cat of cats) {
      if (groupModeById.get(cat.group_id) === 'category' && cat.target_amount > 0) {
        const cur = curMap.get(`category:${cat.id}`) ?? 0;
        const cMode = normalizeTargetMode(cat.target_type);
        const effRoll = cat.rollover === 1 || cMode === 'balance_by_date';
        const carry = effRoll
          ? (priorBudMap.get(`category:${cat.id}`) ?? 0) + (priorActMap.get(cat.id) ?? 0)
          : 0;
        const req = computeTargetRequirement(cat.target_amount, cMode, cat.target_month, month, carry, cur);
        if (req.underfunded > 0) {
          previous.push({ target_type: 'category', target_id: cat.id, budgeted: cur });
          upsert.run(month, 'category', cat.id, cur + req.underfunded);
          count++;
        }
      }
    }

    return count;
  })();

  return c.json({ ok: true, month, updated_count: updatedCount, previous });
});

budgetRoutes.post('/budget/copy-previous', async (c) => {
  const body = await c.req.json<{ month?: string }>();
  if (!body.month || !isValidMonth(body.month)) {
    return c.json({ error: 'Valid month (YYYY-MM) is required' }, 400);
  }

  const prevMonth = getPreviousMonth(body.month);

  const copiedCount = db.transaction(() => {
    const prevIncome = db
      .prepare('SELECT budgeted, notes FROM monthly_income_budgets WHERE month = ?')
      .get(prevMonth) as { budgeted: number; notes: string } | undefined;

    if (prevIncome) {
      db.prepare(
        `INSERT INTO monthly_income_budgets (month, budgeted, notes)
         VALUES (?, ?, ?)
         ON CONFLICT(month) DO UPDATE SET budgeted = excluded.budgeted`
      ).run(body.month, prevIncome.budgeted, prevIncome.notes);
    }

    const prevAllocations = db
      .prepare('SELECT target_type, target_id, budgeted FROM monthly_budgets WHERE month = ?')
      .all(prevMonth) as Array<{ target_type: string; target_id: number; budgeted: number }>;

    const upsert = db.prepare(
      `INSERT INTO monthly_budgets (month, target_type, target_id, budgeted)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(month, target_type, target_id) DO UPDATE SET budgeted = excluded.budgeted`
    );

    for (const row of prevAllocations) {
      upsert.run(body.month, row.target_type, row.target_id, row.budgeted);
    }

    return prevAllocations.length;
  })();

  return c.json({ ok: true, from_month: prevMonth, to_month: body.month, copied_allocations: copiedCount });
});

// Category Groups & Categories CRUD + Reorder
budgetRoutes.get('/categories', (c) => {
  const includeArchived = c.req.query('include_archived') === 'true';
  const groups = db
    .prepare(
      includeArchived
        ? 'SELECT * FROM category_groups ORDER BY sort_order ASC, id ASC'
        : 'SELECT * FROM category_groups WHERE archived = 0 ORDER BY sort_order ASC, id ASC'
    )
    .all() as Array<{
    id: number;
    name: string;
    budget_mode: string;
    sort_order: number;
    archived: number;
    target_amount: number;
    rollover: number;
    notes: string;
  }>;

  const categories = db
    .prepare(
      includeArchived
        ? 'SELECT * FROM categories ORDER BY sort_order ASC, id ASC'
        : 'SELECT * FROM categories WHERE archived = 0 ORDER BY sort_order ASC, id ASC'
    )
    .all() as Array<{
    id: number;
    group_id: number;
    name: string;
    sort_order: number;
    archived: number;
    target_amount: number;
    rollover: number;
    notes: string;
  }>;

  const byGroup = new Map<number, typeof categories>();
  for (const cat of categories) {
    const arr = byGroup.get(cat.group_id) || [];
    arr.push(cat);
    byGroup.set(cat.group_id, arr);
  }

  return c.json({
    groups: groups.map((g) => ({
      ...g,
      categories: byGroup.get(g.id) || [],
    })),
  });
});

budgetRoutes.post('/category-groups', async (c) => {
  const body = await c.req.json<{
    name?: string;
    budget_mode?: 'category' | 'group';
    target_amount?: number;
    target_type?: string;
    target_month?: string;
    rollover?: boolean;
    notes?: string;
  }>();
  const name = body.name?.trim();
  if (!name) return c.json({ error: 'Group name is required' }, 400);
  const mode = body.budget_mode === 'group' ? 'group' : 'category';
  const targetAmount = Number.isInteger(body.target_amount) ? Math.max(0, body.target_amount!) : 0;
  const targetType = normalizeTargetMode(body.target_type);
  const targetMonth = body.target_month && isValidMonth(body.target_month) ? body.target_month : '';
  const rollover = body.rollover || targetType === 'balance_by_date' ? 1 : 0;
  const notes = body.notes ?? '';

  const maxSort = db.prepare('SELECT COALESCE(MAX(sort_order), -1) as m FROM category_groups').get() as {
    m: number;
  };
  const res = db
    .prepare(
      'INSERT INTO category_groups (name, budget_mode, sort_order, target_amount, target_type, target_month, rollover, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    )
    .run(name, mode, maxSort.m + 1, targetAmount, targetType, targetMonth, rollover, notes);

  const group = db.prepare('SELECT * FROM category_groups WHERE id = ?').get(res.lastInsertRowid);
  return c.json({ group }, 201);
});

budgetRoutes.post('/category-groups/reorder', async (c) => {
  const body = await c.req.json<{ ordered_ids?: number[] }>();
  if (!Array.isArray(body.ordered_ids)) {
    return c.json({ error: 'ordered_ids array is required' }, 400);
  }
  const stmt = db.prepare('UPDATE category_groups SET sort_order = ? WHERE id = ?');
  db.transaction(() => {
    body.ordered_ids!.forEach((id, idx) => {
      if (Number.isInteger(id)) stmt.run(idx, id);
    });
  })();
  return c.json({ ok: true });
});

budgetRoutes.patch('/category-groups/:id', async (c) => {
  const id = Number(c.req.param('id'));
  const existing = db.prepare('SELECT * FROM category_groups WHERE id = ?').get(id);
  if (!existing) return c.json({ error: 'Group not found' }, 404);

  const body = await c.req.json<{
    name?: string;
    budget_mode?: 'category' | 'group';
    sort_order?: number;
    archived?: boolean;
    target_amount?: number;
    target_type?: string;
    target_month?: string;
    rollover?: boolean;
    notes?: string;
  }>();

  if (body.name !== undefined && body.name.trim()) {
    db.prepare('UPDATE category_groups SET name = ? WHERE id = ?').run(body.name.trim(), id);
  }
  if (body.budget_mode === 'category' || body.budget_mode === 'group') {
    db.prepare('UPDATE category_groups SET budget_mode = ? WHERE id = ?').run(body.budget_mode, id);
  }
  if (typeof body.sort_order === 'number') {
    db.prepare('UPDATE category_groups SET sort_order = ? WHERE id = ?').run(body.sort_order, id);
  }
  if (typeof body.archived === 'boolean') {
    db.prepare('UPDATE category_groups SET archived = ? WHERE id = ?').run(body.archived ? 1 : 0, id);
  }
  if (Number.isInteger(body.target_amount)) {
    db.prepare('UPDATE category_groups SET target_amount = ? WHERE id = ?').run(
      Math.max(0, body.target_amount!),
      id
    );
  }
  if (body.target_type !== undefined) {
    const tType = normalizeTargetMode(body.target_type);
    db.prepare('UPDATE category_groups SET target_type = ? WHERE id = ?').run(tType, id);
    if (tType === 'balance_by_date') {
      db.prepare('UPDATE category_groups SET rollover = 1 WHERE id = ?').run(id);
    }
  }
  if (body.target_month !== undefined) {
    const tMonth = body.target_month && isValidMonth(body.target_month) ? body.target_month : '';
    db.prepare('UPDATE category_groups SET target_month = ? WHERE id = ?').run(tMonth, id);
  }
  if (typeof body.rollover === 'boolean') {
    db.prepare('UPDATE category_groups SET rollover = ? WHERE id = ?').run(body.rollover ? 1 : 0, id);
  }
  if (body.notes !== undefined) {
    db.prepare('UPDATE category_groups SET notes = ? WHERE id = ?').run(body.notes, id);
  }

  const group = db.prepare('SELECT * FROM category_groups WHERE id = ?').get(id);
  return c.json({ group });
});

budgetRoutes.delete('/category-groups/:id', (c) => {
  const id = Number(c.req.param('id'));
  db.prepare('DELETE FROM category_groups WHERE id = ?').run(id);
  return c.json({ ok: true });
});

budgetRoutes.post('/categories', async (c) => {
  const body = await c.req.json<{
    group_id?: number;
    name?: string;
    target_amount?: number;
    target_type?: string;
    target_month?: string;
    rollover?: boolean;
    notes?: string;
  }>();
  const name = body.name?.trim();
  if (!name || !Number.isInteger(body.group_id)) {
    return c.json({ error: 'group_id and name are required' }, 400);
  }
  const targetAmount = Number.isInteger(body.target_amount) ? Math.max(0, body.target_amount!) : 0;
  const targetType = normalizeTargetMode(body.target_type);
  const targetMonth = body.target_month && isValidMonth(body.target_month) ? body.target_month : '';
  const rollover = body.rollover || targetType === 'balance_by_date' ? 1 : 0;
  const notes = body.notes ?? '';

  const maxSort = db
    .prepare('SELECT COALESCE(MAX(sort_order), -1) as m FROM categories WHERE group_id = ?')
    .get(body.group_id) as { m: number };

  const res = db
    .prepare(
      'INSERT INTO categories (group_id, name, sort_order, target_amount, target_type, target_month, rollover, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    )
    .run(body.group_id, name, maxSort.m + 1, targetAmount, targetType, targetMonth, rollover, notes);

  const category = db.prepare('SELECT * FROM categories WHERE id = ?').get(res.lastInsertRowid);
  return c.json({ category }, 201);
});

budgetRoutes.post('/categories/reorder', async (c) => {
  const body = await c.req.json<{ group_id?: number; ordered_ids?: number[] }>();
  if (!Number.isInteger(body.group_id) || !Array.isArray(body.ordered_ids)) {
    return c.json({ error: 'group_id and ordered_ids array are required' }, 400);
  }
  const stmt = db.prepare('UPDATE categories SET group_id = ?, sort_order = ? WHERE id = ?');
  db.transaction(() => {
    body.ordered_ids!.forEach((id, idx) => {
      if (Number.isInteger(id)) stmt.run(body.group_id, idx, id);
    });
  })();
  return c.json({ ok: true });
});

budgetRoutes.patch('/categories/:id', async (c) => {
  const id = Number(c.req.param('id'));
  const existing = db.prepare('SELECT * FROM categories WHERE id = ?').get(id);
  if (!existing) return c.json({ error: 'Category not found' }, 404);

  const body = await c.req.json<{
    name?: string;
    group_id?: number;
    sort_order?: number;
    archived?: boolean;
    target_amount?: number;
    target_type?: string;
    target_month?: string;
    rollover?: boolean;
    notes?: string;
  }>();

  if (body.name !== undefined && body.name.trim()) {
    db.prepare('UPDATE categories SET name = ? WHERE id = ?').run(body.name.trim(), id);
  }
  if (Number.isInteger(body.group_id)) {
    db.prepare('UPDATE categories SET group_id = ? WHERE id = ?').run(body.group_id, id);
  }
  if (typeof body.sort_order === 'number') {
    db.prepare('UPDATE categories SET sort_order = ? WHERE id = ?').run(body.sort_order, id);
  }
  if (typeof body.archived === 'boolean') {
    db.prepare('UPDATE categories SET archived = ? WHERE id = ?').run(body.archived ? 1 : 0, id);
  }
  if (Number.isInteger(body.target_amount)) {
    db.prepare('UPDATE categories SET target_amount = ? WHERE id = ?').run(
      Math.max(0, body.target_amount!),
      id
    );
  }
  if (body.target_type !== undefined) {
    const tType = normalizeTargetMode(body.target_type);
    db.prepare('UPDATE categories SET target_type = ? WHERE id = ?').run(tType, id);
    if (tType === 'balance_by_date') {
      db.prepare('UPDATE categories SET rollover = 1 WHERE id = ?').run(id);
    }
  }
  if (body.target_month !== undefined) {
    const tMonth = body.target_month && isValidMonth(body.target_month) ? body.target_month : '';
    db.prepare('UPDATE categories SET target_month = ? WHERE id = ?').run(tMonth, id);
  }
  if (typeof body.rollover === 'boolean') {
    db.prepare('UPDATE categories SET rollover = ? WHERE id = ?').run(body.rollover ? 1 : 0, id);
  }
  if (body.notes !== undefined) {
    db.prepare('UPDATE categories SET notes = ? WHERE id = ?').run(body.notes, id);
  }

  const category = db.prepare('SELECT * FROM categories WHERE id = ?').get(id);
  return c.json({ category });
});

budgetRoutes.delete('/categories/:id', (c) => {
  const id = Number(c.req.param('id'));
  db.prepare('DELETE FROM categories WHERE id = ?').run(id);
  return c.json({ ok: true });
});
