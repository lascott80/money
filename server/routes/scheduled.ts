import { Hono } from 'hono';
import { db } from '../db.js';
import { requireAuth, type AppEnv, type AuthUser } from '../auth.js';
import { ensurePayeeExists } from './payees.js';

export const scheduledRoutes = new Hono<AppEnv>();
scheduledRoutes.use('*', requireAuth);

const VALID_FREQ = new Set(['once', 'weekly', 'biweekly', 'monthly', 'yearly']);

function advanceDate(dateStr: string, frequency: string): string | null {
  if (frequency === 'once') return null;
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));

  if (frequency === 'weekly') {
    dt.setUTCDate(dt.getUTCDate() + 7);
  } else if (frequency === 'biweekly') {
    dt.setUTCDate(dt.getUTCDate() + 14);
  } else if (frequency === 'monthly') {
    const targetMonth = dt.getUTCMonth() + 1;
    dt.setUTCMonth(targetMonth);
    // Clamp overflow (e.g. Jan 31 -> Feb 28)
    if (dt.getUTCMonth() !== targetMonth % 12) {
      dt.setUTCDate(0);
    }
  } else if (frequency === 'yearly') {
    dt.setUTCFullYear(dt.getUTCFullYear() + 1);
  }

  return dt.toISOString().slice(0, 10);
}

scheduledRoutes.get('/scheduled', (c) => {
  const today = new Date().toISOString().slice(0, 10);
  const rows = db
    .prepare(
      `SELECT
        s.*,
        a.name AS account_name,
        c.name AS category_name,
        ta.name AS transfer_account_name
      FROM scheduled_transactions s
      JOIN accounts a ON a.id = s.account_id
      LEFT JOIN categories c ON c.id = s.category_id
      LEFT JOIN accounts ta ON ta.id = s.transfer_account_id
      WHERE s.active = 1
      ORDER BY s.next_date ASC, s.id ASC`
    )
    .all() as Array<{ next_date: string } & Record<string, unknown>>;

  return c.json({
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

  const cleanPayee = body.payee?.trim() || '';
  if (!body.transfer_account_id) ensurePayeeExists(cleanPayee);

  const res = db
    .prepare(
      `INSERT INTO scheduled_transactions
        (account_id, next_date, frequency, payee, category_id, is_income, transfer_account_id, amount, memo, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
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
      user.id
    );

  const created = db.prepare('SELECT * FROM scheduled_transactions WHERE id = ?').get(res.lastInsertRowid);
  return c.json({ scheduled: created }, 201);
});

scheduledRoutes.patch('/scheduled/:id', async (c) => {
  const id = Number(c.req.param('id'));
  const existing = db.prepare('SELECT * FROM scheduled_transactions WHERE id = ?').get(id) as
    | Record<string, unknown>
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
    active?: boolean;
  }>();

  const frequency = body.frequency && VALID_FREQ.has(body.frequency) ? body.frequency : (existing.frequency as string);
  const isIncome = body.is_income !== undefined ? (body.is_income ? 1 : 0) : (existing.is_income as number);
  const categoryId = isIncome
    ? null
    : body.category_id !== undefined
      ? body.category_id
      : (existing.category_id as number | null);

  const nextPayee = body.payee !== undefined ? body.payee.trim() : (existing.payee as string);
  const nextTransferId =
    body.transfer_account_id !== undefined ? body.transfer_account_id : existing.transfer_account_id;
  if (!nextTransferId) ensurePayeeExists(nextPayee);

  db.prepare(
    `UPDATE scheduled_transactions
     SET account_id = ?, next_date = ?, frequency = ?, payee = ?, category_id = ?,
         is_income = ?, transfer_account_id = ?, amount = ?, memo = ?, active = ?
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

scheduledRoutes.post('/scheduled/:id/approve', (c) => {
  const id = Number(c.req.param('id'));
  const user = c.get('user') as AuthUser;

  const sched = db.prepare('SELECT * FROM scheduled_transactions WHERE id = ? AND active = 1').get(id) as
    | {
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
      }
    | undefined;

  if (!sched) return c.json({ error: 'Scheduled transaction not found' }, 404);

  const nextDate = advanceDate(sched.next_date, sched.frequency);

  const createdTxId = db.transaction(() => {
    let txId: number;
    if (sched.transfer_account_id) {
      const src = db.prepare('SELECT id, name, on_budget FROM accounts WHERE id = ?').get(sched.account_id) as {
        id: number;
        name: string;
        on_budget: number;
      };
      const dst = db
        .prepare('SELECT id, name, on_budget FROM accounts WHERE id = ?')
        .get(sched.transfer_account_id) as { id: number; name: string; on_budget: number };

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
          user.id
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
          user.id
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
          user.id
        );
      txId = Number(res.lastInsertRowid);
    }

    if (nextDate) {
      db.prepare('UPDATE scheduled_transactions SET next_date = ? WHERE id = ?').run(nextDate, id);
    } else {
      db.prepare('UPDATE scheduled_transactions SET active = 0 WHERE id = ?').run(id);
    }

    return txId;
  })();

  return c.json({ ok: true, transaction_id: createdTxId, next_date: nextDate });
});

scheduledRoutes.post('/scheduled/:id/skip', (c) => {
  const id = Number(c.req.param('id'));
  const sched = db.prepare('SELECT id, next_date, frequency FROM scheduled_transactions WHERE id = ?').get(id) as
    | { id: number; next_date: string; frequency: string }
    | undefined;
  if (!sched) return c.json({ error: 'Scheduled transaction not found' }, 404);

  const nextDate = advanceDate(sched.next_date, sched.frequency);
  if (nextDate) {
    db.prepare('UPDATE scheduled_transactions SET next_date = ? WHERE id = ?').run(nextDate, id);
  } else {
    db.prepare('UPDATE scheduled_transactions SET active = 0 WHERE id = ?').run(id);
  }
  return c.json({ ok: true, next_date: nextDate });
});
