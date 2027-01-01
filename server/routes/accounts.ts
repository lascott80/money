import { Hono } from 'hono';
import { db } from '../db.js';
import { requireAuth, type AppEnv, type AuthUser } from '../auth.js';
import { normalizeLogoDomain } from './logos.js';

export const accountRoutes = new Hono<AppEnv>();
accountRoutes.use('*', requireAuth);

const VALID_TYPES = new Set(['checking', 'savings', 'cash', 'credit', 'investment', 'loan', 'asset']);
const TRACKING_TYPES = new Set(['investment', 'loan', 'asset']);

accountRoutes.get('/accounts', (c) => {
  const rows = db
    .prepare(
      `SELECT
        a.*,
        COALESCE(SUM(t.amount), 0) AS balance,
        COALESCE(SUM(CASE WHEN t.status IN ('cleared', 'reconciled') THEN t.amount ELSE 0 END), 0) AS cleared_balance,
        COALESCE(SUM(CASE WHEN t.status = 'uncleared' THEN t.amount ELSE 0 END), 0) AS uncleared_balance,
        COALESCE(SUM(CASE WHEN t.status = 'reconciled' THEN t.amount ELSE 0 END), 0) AS reconciled_balance
      FROM accounts a
      LEFT JOIN transactions t ON t.account_id = a.id
      GROUP BY a.id
      ORDER BY a.closed ASC, a.on_budget DESC, a.sort_order ASC, a.id ASC`
    )
    .all() as Array<Record<string, unknown> & { id: number; balance: number }>;

  // Build 12-point (weekly over 90 days) balance trend sparkline per account
  const checkpoints: string[] = [];
  const now = new Date();
  for (let i = 11; i >= 0; i--) {
    const d = new Date(now.getTime() - i * 7 * 86400_000);
    checkpoints.push(d.toISOString().slice(0, 10));
  }
  const firstCp = checkpoints[0];

  const recentDeltas = db
    .prepare(
      `SELECT account_id, date, SUM(amount) AS delta
       FROM transactions
       WHERE date > ?
       GROUP BY account_id, date
       ORDER BY date ASC`
    )
    .all(firstCp) as Array<{ account_id: number; date: string; delta: number }>;

  const deltasByAcc = new Map<number, Array<{ date: string; delta: number }>>();
  for (const r of recentDeltas) {
    const arr = deltasByAcc.get(r.account_id) || [];
    arr.push({ date: r.date, delta: r.delta });
    deltasByAcc.set(r.account_id, arr);
  }

  const enriched = rows.map((acc) => {
    const deltas = deltasByAcc.get(acc.id) || [];
    const totalAfterFirst = deltas.reduce((s, d) => s + d.delta, 0);
    let running = acc.balance - totalAfterFirst;
    let dIdx = 0;
    const sparkline: number[] = [];
    for (const cp of checkpoints) {
      while (dIdx < deltas.length && deltas[dIdx].date <= cp) {
        running += deltas[dIdx].delta;
        dIdx++;
      }
      sparkline.push(running);
    }
    return { ...acc, sparkline };
  });

  return c.json({ accounts: enriched });
});

accountRoutes.post('/accounts', async (c) => {
  const user = c.get('user') as AuthUser;
  const body = await c.req.json<{
    name?: string;
    type?: string;
    on_budget?: boolean;
    starting_balance?: number;
    starting_date?: string;
    notes?: string;
    logo_domain?: string;
  }>();

  const name = body.name?.trim();
  const type = body.type || 'checking';
  if (!name) return c.json({ error: 'Account name is required' }, 400);
  if (!VALID_TYPES.has(type)) return c.json({ error: 'Invalid account type' }, 400);

  const onBudget =
    typeof body.on_budget === 'boolean' ? (body.on_budget ? 1 : 0) : TRACKING_TYPES.has(type) ? 0 : 1;
  const startingBalance = Number.isInteger(body.starting_balance) ? body.starting_balance! : 0;
  const startingDate = body.starting_date || new Date().toISOString().slice(0, 10);
  const notes = body.notes?.trim() || '';
  const logoDomain = normalizeLogoDomain(body.logo_domain);

  const maxSort = db.prepare('SELECT COALESCE(MAX(sort_order), -1) as max_sort FROM accounts').get() as {
    max_sort: number;
  };

  const createdId = db.transaction(() => {
    const res = db
      .prepare('INSERT INTO accounts (name, type, on_budget, sort_order, notes, logo_domain) VALUES (?, ?, ?, ?, ?, ?)')
      .run(name, type, onBudget, maxSort.max_sort + 1, notes, logoDomain);
    const id = Number(res.lastInsertRowid);

    if (startingBalance !== 0) {
      db.prepare(
        `INSERT INTO transactions
          (account_id, date, payee, category_id, is_income, is_split, amount, memo, status, created_by)
         VALUES (?, ?, 'Starting Balance', NULL, 0, 0, ?, 'Opening account balance', 'reconciled', ?)`
      ).run(id, startingDate, startingBalance, user.id);
    }

    return id;
  })();

  const account = db
    .prepare(
      `SELECT a.*,
        COALESCE(SUM(t.amount), 0) AS balance,
        COALESCE(SUM(CASE WHEN t.status IN ('cleared', 'reconciled') THEN t.amount ELSE 0 END), 0) AS cleared_balance,
        COALESCE(SUM(CASE WHEN t.status = 'uncleared' THEN t.amount ELSE 0 END), 0) AS uncleared_balance,
        COALESCE(SUM(CASE WHEN t.status = 'reconciled' THEN t.amount ELSE 0 END), 0) AS reconciled_balance
      FROM accounts a
      LEFT JOIN transactions t ON t.account_id = a.id
      WHERE a.id = ?
      GROUP BY a.id`
    )
    .get(createdId);

  return c.json({ account }, 201);
});

accountRoutes.patch('/accounts/:id', async (c) => {
  const id = Number(c.req.param('id'));
  const existing = db.prepare('SELECT * FROM accounts WHERE id = ?').get(id);
  if (!existing) return c.json({ error: 'Account not found' }, 404);

  const body = await c.req.json<{
    name?: string;
    type?: string;
    on_budget?: boolean;
    closed?: boolean;
    sort_order?: number;
    notes?: string;
    logo_domain?: string;
  }>();

  if (body.name !== undefined && body.name.trim()) {
    db.prepare('UPDATE accounts SET name = ? WHERE id = ?').run(body.name.trim(), id);
  }
  if (body.type !== undefined && VALID_TYPES.has(body.type)) {
    db.prepare('UPDATE accounts SET type = ? WHERE id = ?').run(body.type, id);
  }
  if (typeof body.on_budget === 'boolean') {
    db.prepare('UPDATE accounts SET on_budget = ? WHERE id = ?').run(body.on_budget ? 1 : 0, id);
  }
  if (typeof body.closed === 'boolean') {
    db.prepare('UPDATE accounts SET closed = ? WHERE id = ?').run(body.closed ? 1 : 0, id);
  }
  if (typeof body.sort_order === 'number') {
    db.prepare('UPDATE accounts SET sort_order = ? WHERE id = ?').run(body.sort_order, id);
  }
  if (body.notes !== undefined) {
    db.prepare('UPDATE accounts SET notes = ? WHERE id = ?').run(body.notes, id);
  }
  if (body.logo_domain !== undefined) {
    db.prepare('UPDATE accounts SET logo_domain = ? WHERE id = ?').run(normalizeLogoDomain(body.logo_domain), id);
  }

  const updated = db
    .prepare(
      `SELECT a.*,
        COALESCE(SUM(t.amount), 0) AS balance,
        COALESCE(SUM(CASE WHEN t.status IN ('cleared', 'reconciled') THEN t.amount ELSE 0 END), 0) AS cleared_balance,
        COALESCE(SUM(CASE WHEN t.status = 'uncleared' THEN t.amount ELSE 0 END), 0) AS uncleared_balance,
        COALESCE(SUM(CASE WHEN t.status = 'reconciled' THEN t.amount ELSE 0 END), 0) AS reconciled_balance
      FROM accounts a
      LEFT JOIN transactions t ON t.account_id = a.id
      WHERE a.id = ?
      GROUP BY a.id`
    )
    .get(id);

  return c.json({ account: updated });
});

accountRoutes.post('/accounts/reorder', async (c) => {
  const body = await c.req.json<{ ordered_ids?: number[] }>();
  if (!Array.isArray(body.ordered_ids)) {
    return c.json({ error: 'ordered_ids array is required' }, 400);
  }
  const stmt = db.prepare('UPDATE accounts SET sort_order = ? WHERE id = ?');
  db.transaction(() => {
    body.ordered_ids!.forEach((id, idx) => {
      if (Number.isInteger(id)) stmt.run(idx, id);
    });
  })();
  return c.json({ ok: true });
});

accountRoutes.delete('/accounts/:id', (c) => {
  const id = Number(c.req.param('id'));
  db.transaction(() => {
    // Unlink any paired transfers in other accounts
    db.prepare(
      `UPDATE transactions
       SET transfer_account_id = NULL, transfer_transaction_id = NULL
       WHERE transfer_account_id = ?`
    ).run(id);
    db.prepare('DELETE FROM accounts WHERE id = ?').run(id);
  })();
  return c.json({ ok: true });
});

accountRoutes.post('/accounts/:id/reconcile', async (c) => {
  const id = Number(c.req.param('id'));
  const user = c.get('user') as AuthUser;
  const account = db.prepare('SELECT * FROM accounts WHERE id = ?').get(id);
  if (!account) return c.json({ error: 'Account not found' }, 404);

  const body = await c.req.json<{
    target_balance: number;
    create_adjustment?: boolean;
    date?: string;
  }>();

  if (!Number.isInteger(body.target_balance)) {
    return c.json({ error: 'target_balance (integer cents) is required' }, 400);
  }

  const balRow = db
    .prepare(
      `SELECT COALESCE(SUM(amount), 0) AS cleared_balance
       FROM transactions
       WHERE account_id = ? AND status IN ('cleared', 'reconciled')`
    )
    .get(id) as { cleared_balance: number };

  const diff = body.target_balance - balRow.cleared_balance;

  if (diff !== 0 && !body.create_adjustment) {
    return c.json(
      {
        error: 'Cleared balance does not match target balance',
        cleared_balance: balRow.cleared_balance,
        diff,
      },
      409
    );
  }

  const today = body.date || new Date().toISOString().slice(0, 10);

  const result = db.transaction(() => {
    let adjustmentId: number | null = null;
    if (diff !== 0 && body.create_adjustment) {
      const res = db
        .prepare(
          `INSERT INTO transactions
            (account_id, date, payee, category_id, is_income, is_split, amount, memo, status, created_by)
           VALUES (?, ?, 'Reconciliation Balance Adjustment', NULL, 0, 0, ?, 'Automatic reconciliation adjustment', 'reconciled', ?)`
        )
        .run(id, today, diff, user.id);
      adjustmentId = Number(res.lastInsertRowid);
    }

    const updated = db
      .prepare(`UPDATE transactions SET status = 'reconciled', updated_at = datetime('now') WHERE account_id = ? AND status = 'cleared'`)
      .run(id);

    return { reconciled_count: updated.changes, adjustment_id: adjustmentId, diff };
  })();

  return c.json({ ok: true, ...result });
});
