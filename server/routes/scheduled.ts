import { Hono } from 'hono';
import { db } from '../db.js';
import { requireAuth, type AppEnv, type AuthUser } from '../auth.js';
import { ensurePayeeExists } from './payees.js';

export const scheduledRoutes = new Hono<AppEnv>();
scheduledRoutes.use('*', requireAuth);

const VALID_FREQ = new Set([
  'once',
  'weekly',
  'biweekly',
  'semimonthly',
  'semimonthly_end',
  'every_4_weeks',
  'monthly',
  'quarterly',
  'semiannually',
  'yearly',
]);

interface ScheduledRow {
  id: number;
  account_id: number;
  next_date: string;
  frequency: string;
  payee: string;
  category_id: number | null;
  is_income: number;
  transfer_account_id: number | null;
  amount: number;
  memo: string;
  auto_post: number;
  end_date: string | null;
  active: number;
  created_by: number | null;
}

function lastDayOfMonthUTC(year: number, monthIndex0: number): number {
  return new Date(Date.UTC(year, monthIndex0 + 1, 0)).getUTCDate();
}

function addMonthsClamped(dateStr: string, monthsToAdd: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const totalMonths = y * 12 + (m - 1) + monthsToAdd;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonth0 = ((totalMonths % 12) + 12) % 12;
  const clampedDay = Math.min(d, lastDayOfMonthUTC(targetYear, targetMonth0));
  return `${targetYear}-${String(targetMonth0 + 1).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`;
}

export function advanceScheduledDate(
  dateStr: string,
  frequency: string,
  endDate?: string | null
): string | null {
  if (frequency === 'once') return null;
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  let nextStr: string;

  if (frequency === 'weekly') {
    dt.setUTCDate(dt.getUTCDate() + 7);
    nextStr = dt.toISOString().slice(0, 10);
  } else if (frequency === 'biweekly') {
    dt.setUTCDate(dt.getUTCDate() + 14);
    nextStr = dt.toISOString().slice(0, 10);
  } else if (frequency === 'every_4_weeks') {
    dt.setUTCDate(dt.getUTCDate() + 28);
    nextStr = dt.toISOString().slice(0, 10);
  } else if (frequency === 'semimonthly') {
    // 1st & 15th of each month
    if (d < 15) {
      nextStr = `${y}-${String(m).padStart(2, '0')}-15`;
    } else {
      const nextMonth = m === 12 ? 1 : m + 1;
      const nextYear = m === 12 ? y + 1 : y;
      nextStr = `${nextYear}-${String(nextMonth).padStart(2, '0')}-01`;
    }
  } else if (frequency === 'semimonthly_end') {
    // 15th & last day of each month
    const lastDay = lastDayOfMonthUTC(y, m - 1);
    if (d < 15) {
      nextStr = `${y}-${String(m).padStart(2, '0')}-15`;
    } else if (d < lastDay) {
      nextStr = `${y}-${String(m).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
    } else {
      const nextMonth = m === 12 ? 1 : m + 1;
      const nextYear = m === 12 ? y + 1 : y;
      nextStr = `${nextYear}-${String(nextMonth).padStart(2, '0')}-15`;
    }
  } else if (frequency === 'monthly') {
    nextStr = addMonthsClamped(dateStr, 1);
  } else if (frequency === 'quarterly') {
    nextStr = addMonthsClamped(dateStr, 3);
  } else if (frequency === 'semiannually') {
    nextStr = addMonthsClamped(dateStr, 6);
  } else if (frequency === 'yearly') {
    nextStr = addMonthsClamped(dateStr, 12);
  } else {
    return null;
  }

  if (endDate && nextStr > endDate) {
    return null;
  }
  return nextStr;
}

function enterScheduledOccurrence(
  sched: ScheduledRow,
  userId: number | null
): { transactionId: number; nextDate: string | null } {
  const nextDate = advanceScheduledDate(sched.next_date, sched.frequency, sched.end_date);

  const transactionId = db.transaction(() => {
    let txId: number;
    if (sched.transfer_account_id) {
      const src = db.prepare('SELECT id, name, on_budget FROM accounts WHERE id = ?').get(sched.account_id) as
        | { id: number; name: string; on_budget: number }
        | undefined;
      const dst = db
        .prepare('SELECT id, name, on_budget FROM accounts WHERE id = ?')
        .get(sched.transfer_account_id) as
        | { id: number; name: string; on_budget: number }
        | undefined;

      if (!src || !dst) {
        throw new Error('Transfer account not found');
      }

      const bothOnBudget = src.on_budget === 1 && dst.on_budget === 1;
      const res1 = db
        .prepare(
          `INSERT INTO transactions
            (account_id, date, payee, category_id, is_income, is_split, amount, memo, status, transfer_account_id, created_by)
           VALUES (?, ?, ?, ?, ?, 0, ?, ?, 'uncleared', ?, ?)`
        )
        .run(
          src.id,
          sched.next_date,
          `Transfer: ${dst.name}`,
          bothOnBudget ? null : src.on_budget === 1 ? sched.category_id : null,
          bothOnBudget ? 0 : src.on_budget === 1 ? sched.is_income : 0,
          sched.amount,
          sched.memo,
          dst.id,
          userId
        );
      txId = Number(res1.lastInsertRowid);

      const res2 = db
        .prepare(
          `INSERT INTO transactions
            (account_id, date, payee, category_id, is_income, is_split, amount, memo, status, transfer_account_id, transfer_transaction_id, created_by)
           VALUES (?, ?, ?, ?, ?, 0, ?, ?, 'uncleared', ?, ?, ?)`
        )
        .run(
          dst.id,
          sched.next_date,
          `Transfer: ${src.name}`,
          bothOnBudget ? null : dst.on_budget === 1 ? sched.category_id : null,
          bothOnBudget ? 0 : dst.on_budget === 1 ? sched.is_income : 0,
          -sched.amount,
          sched.memo,
          src.id,
          txId,
          userId
        );
      db.prepare('UPDATE transactions SET transfer_transaction_id = ? WHERE id = ?').run(
        Number(res2.lastInsertRowid),
        txId
      );
    } else {
      const res = db
        .prepare(
          `INSERT INTO transactions
            (account_id, date, payee, category_id, is_income, is_split, amount, memo, status, created_by)
           VALUES (?, ?, ?, ?, ?, 0, ?, ?, 'uncleared', ?)`
        )
        .run(
          sched.account_id,
          sched.next_date,
          sched.payee,
          sched.category_id,
          sched.is_income,
          sched.amount,
          sched.memo,
          userId
        );
      txId = Number(res.lastInsertRowid);
    }

    if (nextDate) {
      db.prepare('UPDATE scheduled_transactions SET next_date = ? WHERE id = ?').run(nextDate, sched.id);
    } else {
      db.prepare('UPDATE scheduled_transactions SET active = 0 WHERE id = ?').run(sched.id);
    }

    return txId;
  })();

  return { transactionId, nextDate };
}

function processAutoPostDue(today: string, fallbackUserId: number): number {
  let posted = 0;
  // Cap per-request iterations as a safety guard against runaway schedules
  for (let iter = 0; iter < 24; iter++) {
    const dueAuto = db
      .prepare(
        `SELECT * FROM scheduled_transactions
         WHERE active = 1 AND auto_post = 1 AND next_date <= ?
         ORDER BY next_date ASC, id ASC
         LIMIT 1`
      )
      .get(today) as ScheduledRow | undefined;
    if (!dueAuto) break;
    try {
      enterScheduledOccurrence(dueAuto, dueAuto.created_by ?? fallbackUserId);
      posted++;
    } catch {
      // Prevent infinite loop if an orphaned account exists
      db.prepare('UPDATE scheduled_transactions SET active = 0 WHERE id = ?').run(dueAuto.id);
    }
  }
  return posted;
}

scheduledRoutes.get('/scheduled', (c) => {
  const user = c.get('user') as AuthUser;
  const today = new Date().toISOString().slice(0, 10);
  const autoPostedCount = processAutoPostDue(today, user.id);

  const accountIdParam = c.req.query('account_id');
  const params: unknown[] = [];
  let where = 'WHERE s.active = 1';
  if (accountIdParam && Number.isInteger(Number(accountIdParam))) {
    where += ' AND (s.account_id = ? OR s.transfer_account_id = ?)';
    params.push(Number(accountIdParam), Number(accountIdParam));
  }

  const rows = db
    .prepare(
      `SELECT
        s.*,
        a.name AS account_name,
        p.logo_domain AS payee_logo_domain,
        c.name AS category_name,
        ta.name AS transfer_account_name
      FROM scheduled_transactions s
      JOIN accounts a ON a.id = s.account_id
      LEFT JOIN payees p ON p.name = s.payee COLLATE NOCASE
      LEFT JOIN categories c ON c.id = s.category_id
      LEFT JOIN accounts ta ON ta.id = s.transfer_account_id
      ${where}
      ORDER BY s.next_date ASC, s.id ASC`
    )
    .all(...params) as Array<{ next_date: string } & Record<string, unknown>>;

  return c.json({
    auto_posted_count: autoPostedCount,
    scheduled: rows.map((r) => ({
      ...r,
      is_due: r.next_date <= today,
    })),
  });
});

scheduledRoutes.post('/scheduled', async (c) => {
  const user = c.get('user') as AuthUser;
  const body = await c.req.json<{
    account_id?: number;
    next_date?: string;
    frequency?: string;
    payee?: string;
    category_id?: number | null;
    is_income?: boolean;
    transfer_account_id?: number | null;
    amount?: number;
    memo?: string;
    auto_post?: boolean;
    end_date?: string | null;
  }>();

  if (!Number.isInteger(body.account_id) || !Number.isInteger(body.amount)) {
    return c.json({ error: 'account_id and amount are required' }, 400);
  }
  const frequency = body.frequency || 'monthly';
  if (!VALID_FREQ.has(frequency)) {
    return c.json({ error: 'Invalid frequency' }, 400);
  }
  const nextDate = body.next_date || new Date().toISOString().slice(0, 10);
  const isIncome = body.is_income ? 1 : 0;
  const categoryId = isIncome ? null : (body.category_id ?? null);
  const autoPost = body.auto_post ? 1 : 0;
  const endDate = body.end_date && /^\d{4}-\d{2}-\d{2}$/.test(body.end_date) ? body.end_date : null;

  const cleanPayee = body.payee?.trim() || '';
  if (!body.transfer_account_id) ensurePayeeExists(cleanPayee);

  const res = db
    .prepare(
      `INSERT INTO scheduled_transactions
        (account_id, next_date, frequency, payee, category_id, is_income, transfer_account_id, amount, memo, auto_post, end_date, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      body.account_id,
      nextDate,
      frequency,
      cleanPayee,
      categoryId,
      isIncome,
      body.transfer_account_id ?? null,
      body.amount,
      body.memo?.trim() || '',
      autoPost,
      endDate,
      user.id
    );

  const created = db.prepare('SELECT * FROM scheduled_transactions WHERE id = ?').get(res.lastInsertRowid);
  return c.json({ scheduled: created }, 201);
});

scheduledRoutes.patch('/scheduled/:id', async (c) => {
  const id = Number(c.req.param('id'));
  const existing = db.prepare('SELECT * FROM scheduled_transactions WHERE id = ?').get(id) as
    | ScheduledRow
    | undefined;
  if (!existing) return c.json({ error: 'Scheduled transaction not found' }, 404);

  const body = await c.req.json<{
    account_id?: number;
    next_date?: string;
    frequency?: string;
    payee?: string;
    category_id?: number | null;
    is_income?: boolean;
    transfer_account_id?: number | null;
    amount?: number;
    memo?: string;
    auto_post?: boolean;
    end_date?: string | null;
    active?: boolean;
  }>();

  const frequency = body.frequency && VALID_FREQ.has(body.frequency) ? body.frequency : existing.frequency;
  const isIncome = body.is_income !== undefined ? (body.is_income ? 1 : 0) : existing.is_income;
  const categoryId = isIncome
    ? null
    : body.category_id !== undefined
      ? body.category_id
      : existing.category_id;

  const nextPayee = body.payee !== undefined ? body.payee.trim() : existing.payee;
  const nextTransferId =
    body.transfer_account_id !== undefined ? body.transfer_account_id : existing.transfer_account_id;
  if (!nextTransferId) ensurePayeeExists(nextPayee);

  const autoPost = body.auto_post !== undefined ? (body.auto_post ? 1 : 0) : existing.auto_post;
  const endDate =
    body.end_date !== undefined
      ? body.end_date && /^\d{4}-\d{2}-\d{2}$/.test(body.end_date)
        ? body.end_date
        : null
      : existing.end_date;

  db.prepare(
    `UPDATE scheduled_transactions
     SET account_id = ?, next_date = ?, frequency = ?, payee = ?, category_id = ?,
         is_income = ?, transfer_account_id = ?, amount = ?, memo = ?, auto_post = ?, end_date = ?, active = ?
     WHERE id = ?`
  ).run(
    body.account_id ?? existing.account_id,
    body.next_date ?? existing.next_date,
    frequency,
    nextPayee,
    categoryId,
    isIncome,
    nextTransferId,
    Number.isInteger(body.amount) ? body.amount : existing.amount,
    body.memo !== undefined ? body.memo.trim() : existing.memo,
    autoPost,
    endDate,
    typeof body.active === 'boolean' ? (body.active ? 1 : 0) : existing.active,
    id
  );

  const updated = db.prepare('SELECT * FROM scheduled_transactions WHERE id = ?').get(id);
  return c.json({ scheduled: updated });
});

scheduledRoutes.delete('/scheduled/:id', (c) => {
  const id = Number(c.req.param('id'));
  db.prepare('DELETE FROM scheduled_transactions WHERE id = ?').run(id);
  return c.json({ ok: true });
});

scheduledRoutes.post('/scheduled/approve-all-due', (c) => {
  const user = c.get('user') as AuthUser;
  const today = new Date().toISOString().slice(0, 10);
  const dueItems = db
    .prepare(
      `SELECT * FROM scheduled_transactions
       WHERE active = 1 AND next_date <= ?
       ORDER BY next_date ASC, id ASC`
    )
    .all(today) as ScheduledRow[];

  let approvedCount = 0;
  for (const item of dueItems) {
    enterScheduledOccurrence(item, user.id);
    approvedCount++;
  }
  return c.json({ ok: true, approved_count: approvedCount });
});

scheduledRoutes.post('/scheduled/:id/approve', (c) => {
  const id = Number(c.req.param('id'));
  const user = c.get('user') as AuthUser;

  const sched = db.prepare('SELECT * FROM scheduled_transactions WHERE id = ? AND active = 1').get(id) as
    | ScheduledRow
    | undefined;

  if (!sched) return c.json({ error: 'Scheduled transaction not found' }, 404);

  const { transactionId, nextDate } = enterScheduledOccurrence(sched, user.id);
  return c.json({ ok: true, transaction_id: transactionId, next_date: nextDate });
});

scheduledRoutes.post('/scheduled/:id/skip', (c) => {
  const id = Number(c.req.param('id'));
  const sched = db
    .prepare('SELECT id, next_date, frequency, end_date FROM scheduled_transactions WHERE id = ?')
    .get(id) as { id: number; next_date: string; frequency: string; end_date: string | null } | undefined;
  if (!sched) return c.json({ error: 'Scheduled transaction not found' }, 404);

  const nextDate = advanceScheduledDate(sched.next_date, sched.frequency, sched.end_date);
  if (nextDate) {
    db.prepare('UPDATE scheduled_transactions SET next_date = ? WHERE id = ?').run(nextDate, id);
  } else {
    db.prepare('UPDATE scheduled_transactions SET active = 0 WHERE id = ?').run(id);
  }
  return c.json({ ok: true, next_date: nextDate });
});
