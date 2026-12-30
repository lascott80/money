import { Hono } from 'hono';
import { db } from '../db.js';
import { requireAuth, type AppEnv } from '../auth.js';

export const payeeRoutes = new Hono<AppEnv>();
payeeRoutes.use('*', requireAuth);

const SYSTEM_PAYEES = new Set(['Starting Balance', 'Reconciliation Balance Adjustment']);

export function ensurePayeeExists(name?: string | null) {
  const trimmed = name?.trim();
  if (!trimmed || SYSTEM_PAYEES.has(trimmed)) return;
  db.prepare('INSERT OR IGNORE INTO payees (name) VALUES (?)').run(trimmed);
}

payeeRoutes.get('/payees', (c) => {
  const rows = db
    .prepare(
      `SELECT
        p.id,
        p.name,
        p.name AS payee,
        p.default_category_id,
        p.default_is_income,
        dc.name AS default_category_name,
        dg.name AS default_group_name,
        (
          SELECT COUNT(*)
          FROM transactions t
          WHERE LOWER(t.payee) = LOWER(p.name)
            AND t.transfer_account_id IS NULL
        ) AS use_count,
        (
          SELECT COUNT(*)
          FROM scheduled_transactions s
          WHERE LOWER(s.payee) = LOWER(p.name)
            AND s.transfer_account_id IS NULL
            AND s.active = 1
        ) AS scheduled_count,
        (
          SELECT MAX(t.date)
          FROM transactions t
          WHERE LOWER(t.payee) = LOWER(p.name)
            AND t.transfer_account_id IS NULL
        ) AS last_date,
        COALESCE(
          CASE WHEN p.default_is_income = 1 THEN NULL ELSE p.default_category_id END,
          (
            SELECT t2.category_id
            FROM transactions t2
            WHERE LOWER(t2.payee) = LOWER(p.name)
              AND t2.transfer_account_id IS NULL
              AND t2.is_split = 0
              AND (t2.category_id IS NOT NULL OR t2.is_income = 1)
            ORDER BY t2.date DESC, t2.id DESC
            LIMIT 1
          )
        ) AS last_category_id,
        CASE
          WHEN p.default_is_income = 1 THEN 1
          WHEN p.default_category_id IS NOT NULL THEN 0
          ELSE (
            SELECT t2.is_income
            FROM transactions t2
            WHERE LOWER(t2.payee) = LOWER(p.name)
              AND t2.transfer_account_id IS NULL
              AND t2.is_split = 0
              AND (t2.category_id IS NOT NULL OR t2.is_income = 1)
            ORDER BY t2.date DESC, t2.id DESC
            LIMIT 1
          )
        END AS last_is_income
      FROM payees p
      LEFT JOIN categories dc ON dc.id = p.default_category_id
      LEFT JOIN category_groups dg ON dg.id = dc.group_id
      ORDER BY LOWER(p.name) ASC`
    )
    .all();

  return c.json({ payees: rows });
});

payeeRoutes.post('/payees', async (c) => {
  const body = await c.req.json<{
    name?: string;
    default_category_id?: number | null;
    default_is_income?: boolean;
  }>();

  const name = body.name?.trim();
  if (!name) return c.json({ error: 'Payee name is required' }, 400);
  if (SYSTEM_PAYEES.has(name)) {
    return c.json({ error: 'That name is reserved by the system' }, 400);
  }

  const defaultIsIncome = body.default_is_income ? 1 : 0;
  const defaultCategoryId = defaultIsIncome ? null : (body.default_category_id ?? null);

  try {
    const res = db
      .prepare('INSERT INTO payees (name, default_category_id, default_is_income) VALUES (?, ?, ?)')
      .run(name, defaultCategoryId, defaultIsIncome);
    const created = db.prepare('SELECT * FROM payees WHERE id = ?').get(res.lastInsertRowid);
    return c.json({ payee: created }, 201);
  } catch (err: unknown) {
    if (err instanceof Error && err.message.includes('UNIQUE')) {
      return c.json({ error: 'A payee with that name already exists' }, 409);
    }
    throw err;
  }
});

payeeRoutes.patch('/payees/:id', async (c) => {
  const id = Number(c.req.param('id'));
  const existing = db.prepare('SELECT * FROM payees WHERE id = ?').get(id) as
    | { id: number; name: string; default_category_id: number | null; default_is_income: number }
    | undefined;
  if (!existing) return c.json({ error: 'Payee not found' }, 404);

  const body = await c.req.json<{
    name?: string;
    default_category_id?: number | null;
    default_is_income?: boolean;
  }>();

  const nextName = body.name !== undefined ? body.name.trim() : existing.name;
  if (!nextName) return c.json({ error: 'Payee name cannot be empty' }, 400);
  if (SYSTEM_PAYEES.has(nextName)) {
    return c.json({ error: 'That name is reserved by the system' }, 400);
  }

  if (nextName.toLowerCase() !== existing.name.toLowerCase()) {
    const conflict = db
      .prepare('SELECT id FROM payees WHERE LOWER(name) = LOWER(?) AND id != ?')
      .get(nextName, id);
    if (conflict) {
      return c.json(
        { error: 'Another payee already has that name. Delete this payee and choose the other as replacement to merge them.' },
        409
      );
    }
  }

  const defaultIsIncome =
    body.default_is_income !== undefined ? (body.default_is_income ? 1 : 0) : existing.default_is_income;
  const defaultCategoryId = defaultIsIncome
    ? null
    : body.default_category_id !== undefined
      ? body.default_category_id
      : existing.default_category_id;

  db.transaction(() => {
    db.prepare('UPDATE payees SET name = ?, default_category_id = ?, default_is_income = ? WHERE id = ?').run(
      nextName,
      defaultCategoryId,
      defaultIsIncome,
      id
    );

    if (nextName !== existing.name) {
      db.prepare(
        `UPDATE transactions
         SET payee = ?, updated_at = datetime('now')
         WHERE LOWER(payee) = LOWER(?) AND transfer_account_id IS NULL`
      ).run(nextName, existing.name);

      db.prepare(
        `UPDATE scheduled_transactions
         SET payee = ?
         WHERE LOWER(payee) = LOWER(?) AND transfer_account_id IS NULL`
      ).run(nextName, existing.name);
    }
  })();

  const updated = db.prepare('SELECT * FROM payees WHERE id = ?').get(id);
  return c.json({ payee: updated });
});

payeeRoutes.delete('/payees/:id', async (c) => {
  const id = Number(c.req.param('id'));
  const existing = db.prepare('SELECT * FROM payees WHERE id = ?').get(id) as
    | { id: number; name: string }
    | undefined;
  if (!existing) return c.json({ error: 'Payee not found' }, 404);

  let body: { replacement_id?: number | null; replacement_name?: string | null } = {};
  try {
    const raw = await c.req.text();
    if (raw) body = JSON.parse(raw);
  } catch {
    body = {};
  }

  const txCountRow = db
    .prepare('SELECT COUNT(*) as count FROM transactions WHERE LOWER(payee) = LOWER(?) AND transfer_account_id IS NULL')
    .get(existing.name) as { count: number };
  const schedCountRow = db
    .prepare(
      'SELECT COUNT(*) as count FROM scheduled_transactions WHERE LOWER(payee) = LOWER(?) AND transfer_account_id IS NULL'
    )
    .get(existing.name) as { count: number };

  const totalRefs = txCountRow.count + schedCountRow.count;

  if (totalRefs > 0) {
    let replacementName: string | null = null;

    if (Number.isInteger(body.replacement_id)) {
      if (body.replacement_id === id) {
        return c.json({ error: 'Replacement payee must be different from the payee being deleted' }, 400);
      }
      const rep = db.prepare('SELECT id, name FROM payees WHERE id = ?').get(body.replacement_id) as
        | { id: number; name: string }
        | undefined;
      if (!rep) {
        return c.json({ error: 'Replacement payee not found' }, 404);
      }
      replacementName = rep.name;
    } else if (body.replacement_name?.trim()) {
      const trimmed = body.replacement_name.trim();
      if (trimmed.toLowerCase() === existing.name.toLowerCase()) {
        return c.json({ error: 'Replacement payee must be different from the payee being deleted' }, 400);
      }
      if (SYSTEM_PAYEES.has(trimmed)) {
        return c.json({ error: 'That name is reserved by the system' }, 400);
      }
      replacementName = trimmed;
    }

    if (!replacementName) {
      return c.json(
        {
          error: 'This payee is used in existing transactions. Please choose a replacement payee.',
          transaction_count: txCountRow.count,
          scheduled_count: schedCountRow.count,
        },
        400
      );
    }

    const result = db.transaction(() => {
      db.prepare('INSERT OR IGNORE INTO payees (name) VALUES (?)').run(replacementName);
      const txRes = db
        .prepare(
          `UPDATE transactions
           SET payee = ?, updated_at = datetime('now')
           WHERE LOWER(payee) = LOWER(?) AND transfer_account_id IS NULL`
        )
        .run(replacementName, existing.name);
      const schedRes = db
        .prepare(
          `UPDATE scheduled_transactions
           SET payee = ?
           WHERE LOWER(payee) = LOWER(?) AND transfer_account_id IS NULL`
        )
        .run(replacementName, existing.name);
      db.prepare('DELETE FROM payees WHERE id = ?').run(id);
      return {
        reassigned_transactions: txRes.changes,
        reassigned_scheduled: schedRes.changes,
        replacement_name: replacementName,
      };
    })();

    return c.json({ ok: true, ...result });
  }

  db.prepare('DELETE FROM payees WHERE id = ?').run(id);
  return c.json({ ok: true, reassigned_transactions: 0, reassigned_scheduled: 0 });
});
