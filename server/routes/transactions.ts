import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Hono } from 'hono';
import { ATTACHMENTS_DIR, db } from '../db.js';
import { requireAuth, type AppEnv, type AuthUser } from '../auth.js';
import { ensurePayeeExists, getActivePayeeRules, matchPayeeRule } from './payees.js';

export const transactionRoutes = new Hono<AppEnv>();
transactionRoutes.use('*', requireAuth);

const VALID_FLAGS = new Set(['red', 'orange', 'yellow', 'green', 'blue', 'purple']);

function normalizeFlag(flag?: string | null): string | null {
  if (!flag) return null;
  return VALID_FLAGS.has(flag) ? flag : null;
}

interface SplitInput {
  category_id?: number | null;
  is_income?: boolean;
  amount: number;
  memo?: string;
}

interface TxRow {
  id: number;
  account_id: number;
  date: string;
  payee: string;
  category_id: number | null;
  is_income: number;
  is_split: number;
  amount: number;
  memo: string;
  status: 'uncleared' | 'cleared' | 'reconciled';
  flag: string | null;
  transfer_account_id: number | null;
  transfer_transaction_id: number | null;
  created_by: number | null;
  created_at: string;
  updated_at: string;
  account_name?: string;
  account_on_budget?: number;
  account_logo_domain?: string;
  payee_logo_domain?: string | null;
  category_name?: string | null;
  group_name?: string | null;
  transfer_account_name?: string | null;
  created_by_name?: string | null;
  running_balance?: number;
}

function attachSplits(rows: TxRow[]) {
  if (rows.length === 0) return [];
  const allIds = rows.map((r) => r.id);
  const allPlaceholders = allIds.map(() => '?').join(',');
  const attachmentRows = db
    .prepare(
      `SELECT id, transaction_id, original_name, mime_type, size_bytes, created_at
       FROM transaction_attachments
       WHERE transaction_id IN (${allPlaceholders})
       ORDER BY id ASC`
    )
    .all(...allIds) as Array<{
    id: number;
    transaction_id: number;
    original_name: string;
    mime_type: string;
    size_bytes: number;
    created_at: string;
  }>;

  const attByTx = new Map<number, typeof attachmentRows>();
  for (const att of attachmentRows) {
    const arr = attByTx.get(att.transaction_id) || [];
    arr.push(att);
    attByTx.set(att.transaction_id, arr);
  }

  const splitIds = rows.filter((r) => r.is_split === 1).map((r) => r.id);
  if (splitIds.length === 0) {
    return rows.map((r) => ({ ...r, splits: [], attachments: attByTx.get(r.id) || [] }));
  }

  const placeholders = splitIds.map(() => '?').join(',');
  const splits = db
    .prepare(
      `SELECT s.*, c.name AS category_name, g.name AS group_name
       FROM transaction_splits s
       LEFT JOIN categories c ON c.id = s.category_id
       LEFT JOIN category_groups g ON g.id = c.group_id
       WHERE s.transaction_id IN (${placeholders})
       ORDER BY s.id ASC`
    )
    .all(...splitIds) as Array<{
    id: number;
    transaction_id: number;
    category_id: number | null;
    is_income: number;
    amount: number;
    memo: string;
    category_name: string | null;
    group_name: string | null;
  }>;

  const byTx = new Map<number, typeof splits>();
  for (const s of splits) {
    const arr = byTx.get(s.transaction_id) || [];
    arr.push(s);
    byTx.set(s.transaction_id, arr);
  }

  return rows.map((r) => ({
    ...r,
    splits: byTx.get(r.id) || [],
    attachments: attByTx.get(r.id) || [],
  }));
}

// Payee management endpoints live in ./payees.ts

transactionRoutes.get('/transactions', (c) => {
  const accountId = c.req.query('account_id');
  const onBudget = c.req.query('on_budget') === '1';
  const categoryId = c.req.query('category_id');
  const month = c.req.query('month');
  const status = c.req.query('status');
  const flag = c.req.query('flag');
  const uncategorized = c.req.query('uncategorized') === '1';
  const hideReconciled = c.req.query('hide_reconciled') === '1';
  const search = c.req.query('search')?.trim();
  const includeRunning = c.req.query('include_running_balance') === '1';
  const limit = Math.min(Number(c.req.query('limit') || 200), 1000);
  const offset = Math.max(Number(c.req.query('offset') || 0), 0);

  const conditions: string[] = [];
  const params: unknown[] = [];

  if (onBudget) conditions.push('a.on_budget = 1');
  if (accountId) {
    conditions.push('t.account_id = ?');
    params.push(Number(accountId));
  }
  if (month && /^\d{4}-\d{2}$/.test(month)) {
    conditions.push('substr(t.date, 1, 7) = ?');
    params.push(month);
  }
  if (status && ['uncleared', 'cleared', 'reconciled'].includes(status)) {
    conditions.push('t.status = ?');
    params.push(status);
  }
  if (hideReconciled) {
    conditions.push("t.status != 'reconciled'");
  }
  if (uncategorized) {
    conditions.push(
      `a.on_budget = 1 AND t.is_split = 0 AND t.is_income = 0 AND t.category_id IS NULL AND t.transfer_account_id IS NULL AND t.payee NOT IN ('Starting Balance', 'Reconciliation Balance Adjustment')`
    );
  }
  if (flag === 'any') {
    conditions.push('t.flag IS NOT NULL');
  } else if (flag && VALID_FLAGS.has(flag)) {
    conditions.push('t.flag = ?');
    params.push(flag);
  }
  if (categoryId) {
    const cid = Number(categoryId);
    conditions.push(
      `(t.category_id = ? OR EXISTS (SELECT 1 FROM transaction_splits s WHERE s.transaction_id = t.id AND s.category_id = ?))`
    );
    params.push(cid, cid);
  }
  if (search) {
    const like = `%${search}%`;
    conditions.push(
      `(t.payee LIKE ? OR t.memo LIKE ? OR c.name LIKE ? OR a.name LIKE ?)`
    );
    params.push(like, like, like, like);
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  const rows = db
    .prepare(
      `SELECT
        t.*,
        a.name AS account_name,
        a.on_budget AS account_on_budget,
        a.logo_domain AS account_logo_domain,
        p.logo_domain AS payee_logo_domain,
        c.name AS category_name,
        g.name AS group_name,
        ta.name AS transfer_account_name,
        u.display_name AS created_by_name
      FROM transactions t
      JOIN accounts a ON a.id = t.account_id
      LEFT JOIN payees p ON p.name = t.payee COLLATE NOCASE
      LEFT JOIN categories c ON c.id = t.category_id
      LEFT JOIN category_groups g ON g.id = c.group_id
      LEFT JOIN accounts ta ON ta.id = t.transfer_account_id
      LEFT JOIN users u ON u.id = t.created_by
      ${where}
      ORDER BY t.date DESC, t.id DESC
      LIMIT ? OFFSET ?`
    )
    .all(...params, limit, offset) as TxRow[];

  // Compute exact chronological running balance across the entire account when requested
  if (includeRunning && accountId) {
    const accTx = db
      .prepare(
        `SELECT id, amount
         FROM transactions
         WHERE account_id = ?
         ORDER BY date ASC, id ASC`
      )
      .all(Number(accountId)) as Array<{ id: number; amount: number }>;

    const runMap = new Map<number, number>();
    let acc = 0;
    for (const item of accTx) {
      acc += item.amount;
      runMap.set(item.id, acc);
    }
    for (const row of rows) {
      row.running_balance = runMap.get(row.id) ?? 0;
    }
  }

  return c.json({ transactions: attachSplits(rows) });
});

transactionRoutes.post('/transactions', async (c) => {
  const user = c.get('user') as AuthUser;
  const body = await c.req.json<{
    account_id?: number;
    date?: string;
    payee?: string;
    category_id?: number | null;
    is_income?: boolean;
    amount?: number;
    memo?: string;
    status?: 'uncleared' | 'cleared' | 'reconciled';
    flag?: string | null;
    transfer_account_id?: number | null;
    splits?: SplitInput[];
  }>();

  if (!Number.isInteger(body.account_id)) {
    return c.json({ error: 'account_id is required' }, 400);
  }
  if (!Number.isInteger(body.amount)) {
    return c.json({ error: 'amount (integer cents) is required' }, 400);
  }

  const sourceAccount = db.prepare('SELECT id, name, on_budget FROM accounts WHERE id = ?').get(body.account_id) as
    | { id: number; name: string; on_budget: number }
    | undefined;
  if (!sourceAccount) return c.json({ error: 'Account not found' }, 404);

  const date = body.date || new Date().toISOString().slice(0, 10);
  const status =
    body.status && ['uncleared', 'cleared', 'reconciled'].includes(body.status) ? body.status : 'uncleared';
  const flag = normalizeFlag(body.flag);
  const memo = body.memo?.trim() || '';
  const amount = body.amount!;

  // Transfer transaction
  if (body.transfer_account_id && Number.isInteger(body.transfer_account_id)) {
    if (body.transfer_account_id === body.account_id) {
      return c.json({ error: 'Cannot transfer to the same account' }, 400);
    }
    const targetAccount = db
      .prepare('SELECT id, name, on_budget FROM accounts WHERE id = ?')
      .get(body.transfer_account_id) as { id: number; name: string; on_budget: number } | undefined;
    if (!targetAccount) return c.json({ error: 'Transfer target account not found' }, 404);

    const bothOnBudget = sourceAccount.on_budget === 1 && targetAccount.on_budget === 1;
    const sourceCatId = bothOnBudget ? null : sourceAccount.on_budget === 1 ? (body.category_id ?? null) : null;
    const sourceIsIncome = bothOnBudget ? 0 : sourceAccount.on_budget === 1 && body.is_income ? 1 : 0;
    const targetCatId = bothOnBudget ? null : targetAccount.on_budget === 1 ? (body.category_id ?? null) : null;
    const targetIsIncome = bothOnBudget ? 0 : targetAccount.on_budget === 1 && body.is_income ? 1 : 0;

    const txId = db.transaction(() => {
      const res1 = db
        .prepare(
          `INSERT INTO transactions
            (account_id, date, payee, category_id, is_income, is_split, amount, memo, status, flag, transfer_account_id, created_by)
           VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          sourceAccount.id,
          date,
          `Transfer: ${targetAccount.name}`,
          sourceCatId,
          sourceIsIncome,
          amount,
          memo,
          status,
          flag,
          targetAccount.id,
          user.id
        );
      const id1 = Number(res1.lastInsertRowid);

      const res2 = db
        .prepare(
          `INSERT INTO transactions
            (account_id, date, payee, category_id, is_income, is_split, amount, memo, status, flag, transfer_account_id, transfer_transaction_id, created_by)
           VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          targetAccount.id,
          date,
          `Transfer: ${sourceAccount.name}`,
          targetCatId,
          targetIsIncome,
          -amount,
          memo,
          'uncleared',
          flag,
          sourceAccount.id,
          id1,
          user.id
        );
      const id2 = Number(res2.lastInsertRowid);

      db.prepare('UPDATE transactions SET transfer_transaction_id = ? WHERE id = ?').run(id2, id1);
      return id1;
    })();

    const created = db.prepare('SELECT * FROM transactions WHERE id = ?').get(txId) as TxRow;
    return c.json({ transaction: { ...created, splits: [] } }, 201);
  }

  // Split transaction
  const splits = Array.isArray(body.splits) ? body.splits : [];
  if (splits.length > 0) {
    const splitSum = splits.reduce((acc, s) => acc + (Number.isInteger(s.amount) ? s.amount : 0), 0);
    if (splitSum !== amount) {
      return c.json(
        { error: `Split amounts (${splitSum}) must equal transaction total (${amount})` },
        400
      );
    }

    const txId = db.transaction(() => {
      const cleanPayee = body.payee?.trim() || '';
      ensurePayeeExists(cleanPayee);
      const res = db
        .prepare(
          `INSERT INTO transactions
            (account_id, date, payee, category_id, is_income, is_split, amount, memo, status, flag, created_by)
           VALUES (?, ?, ?, NULL, 0, 1, ?, ?, ?, ?, ?)`
        )
        .run(sourceAccount.id, date, cleanPayee, amount, memo, status, flag, user.id);
      const id = Number(res.lastInsertRowid);

      const insertSplit = db.prepare(
        `INSERT INTO transaction_splits (transaction_id, category_id, is_income, amount, memo)
         VALUES (?, ?, ?, ?, ?)`
      );
      for (const s of splits) {
        insertSplit.run(
          id,
          s.is_income ? null : (s.category_id ?? null),
          s.is_income ? 1 : 0,
          s.amount,
          s.memo?.trim() || ''
        );
      }
      return id;
    })();

    const row = db.prepare('SELECT * FROM transactions WHERE id = ?').get(txId) as TxRow;
    return c.json({ transaction: attachSplits([row])[0] }, 201);
  }

  // Standard single transaction
  const isIncome = body.is_income ? 1 : 0;
  const categoryId = isIncome ? null : (body.category_id ?? null);
  const cleanPayee = body.payee?.trim() || '';
  ensurePayeeExists(cleanPayee);

  const res = db
    .prepare(
      `INSERT INTO transactions
        (account_id, date, payee, category_id, is_income, is_split, amount, memo, status, flag, created_by)
       VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?)`
    )
    .run(sourceAccount.id, date, cleanPayee, categoryId, isIncome, amount, memo, status, flag, user.id);

  const created = db.prepare('SELECT * FROM transactions WHERE id = ?').get(res.lastInsertRowid) as TxRow;
  return c.json({ transaction: { ...created, splits: [] } }, 201);
});

transactionRoutes.patch('/transactions/:id', async (c) => {
  const id = Number(c.req.param('id'));
  const existing = db.prepare('SELECT * FROM transactions WHERE id = ?').get(id) as TxRow | undefined;
  if (!existing) return c.json({ error: 'Transaction not found' }, 404);

  const body = await c.req.json<{
    account_id?: number;
    date?: string;
    payee?: string;
    category_id?: number | null;
    is_income?: boolean;
    amount?: number;
    memo?: string;
    status?: 'uncleared' | 'cleared' | 'reconciled';
    flag?: string | null;
    splits?: SplitInput[];
  }>();

  const date = body.date ?? existing.date;
  const payee = body.payee !== undefined ? body.payee.trim() : existing.payee;
  const amount = Number.isInteger(body.amount) ? body.amount! : existing.amount;
  const memo = body.memo !== undefined ? body.memo.trim() : existing.memo;
  const status =
    body.status && ['uncleared', 'cleared', 'reconciled'].includes(body.status) ? body.status : existing.status;
  const flag = body.flag !== undefined ? normalizeFlag(body.flag) : existing.flag;
  const accountId = Number.isInteger(body.account_id) ? body.account_id! : existing.account_id;

  const hasSplits = Array.isArray(body.splits) && body.splits.length > 0;
  if (hasSplits) {
    const splitSum = body.splits!.reduce((acc, s) => acc + (Number.isInteger(s.amount) ? s.amount : 0), 0);
    if (splitSum !== amount) {
      return c.json({ error: `Split amounts (${splitSum}) must equal transaction total (${amount})` }, 400);
    }
  }

  db.transaction(() => {
    if (!existing.transfer_account_id) {
      ensurePayeeExists(payee);
    }
    if (hasSplits) {
      db.prepare(
        `UPDATE transactions
         SET account_id = ?, date = ?, payee = ?, category_id = NULL, is_income = 0, is_split = 1,
             amount = ?, memo = ?, status = ?, flag = ?, updated_at = datetime('now')
         WHERE id = ?`
      ).run(accountId, date, payee, amount, memo, status, flag, id);

      db.prepare('DELETE FROM transaction_splits WHERE transaction_id = ?').run(id);
      const insertSplit = db.prepare(
        `INSERT INTO transaction_splits (transaction_id, category_id, is_income, amount, memo)
         VALUES (?, ?, ?, ?, ?)`
      );
      for (const s of body.splits!) {
        insertSplit.run(
          id,
          s.is_income ? null : (s.category_id ?? null),
          s.is_income ? 1 : 0,
          s.amount,
          s.memo?.trim() || ''
        );
      }
    } else {
      const isIncome =
        body.is_income !== undefined ? (body.is_income ? 1 : 0) : existing.is_income;
      const categoryId = isIncome
        ? null
        : body.category_id !== undefined
          ? body.category_id
          : existing.category_id;

      db.prepare(
        `UPDATE transactions
         SET account_id = ?, date = ?, payee = ?, category_id = ?, is_income = ?, is_split = 0,
             amount = ?, memo = ?, status = ?, flag = ?, updated_at = datetime('now')
         WHERE id = ?`
      ).run(accountId, date, payee, categoryId, isIncome, amount, memo, status, flag, id);

      if (existing.is_split === 1) {
        db.prepare('DELETE FROM transaction_splits WHERE transaction_id = ?').run(id);
      }

      // Sync paired transfer date/amount/memo
      if (existing.transfer_transaction_id) {
        db.prepare(
          `UPDATE transactions
           SET date = ?, amount = ?, memo = ?, updated_at = datetime('now')
           WHERE id = ?`
        ).run(date, -amount, memo, existing.transfer_transaction_id);
      }
    }
  })();

  const updated = db.prepare('SELECT * FROM transactions WHERE id = ?').get(id) as TxRow;
  return c.json({ transaction: attachSplits([updated])[0] });
});

transactionRoutes.post('/transactions/:id/toggle-cleared', (c) => {
  const id = Number(c.req.param('id'));
  const existing = db.prepare('SELECT id, status FROM transactions WHERE id = ?').get(id) as
    | { id: number; status: string }
    | undefined;
  if (!existing) return c.json({ error: 'Transaction not found' }, 404);

  if (existing.status === 'reconciled') {
    return c.json({ error: 'Reconciled transactions are locked. Edit manually to unlock.' }, 400);
  }

  const nextStatus = existing.status === 'cleared' ? 'uncleared' : 'cleared';
  db.prepare(`UPDATE transactions SET status = ?, updated_at = datetime('now') WHERE id = ?`).run(nextStatus, id);
  return c.json({ ok: true, id, status: nextStatus });
});

// Bulk actions: clear/unclear, categorize, flag, delete
transactionRoutes.post('/transactions/bulk', async (c) => {
  const body = await c.req.json<{
    ids?: number[];
    action?: 'set_status' | 'set_category' | 'set_flag' | 'delete';
    status?: 'cleared' | 'uncleared';
    category_id?: number | null;
    is_income?: boolean;
    flag?: string | null;
  }>();

  const ids = Array.isArray(body.ids) ? body.ids.filter((id) => Number.isInteger(id)) : [];
  if (ids.length === 0) return c.json({ error: 'ids array is required' }, 400);

  const placeholders = ids.map(() => '?').join(',');

  if (body.action === 'set_status') {
    if (body.status !== 'cleared' && body.status !== 'uncleared') {
      return c.json({ error: 'Invalid status' }, 400);
    }
    const res = db
      .prepare(
        `UPDATE transactions
         SET status = ?, updated_at = datetime('now')
         WHERE id IN (${placeholders}) AND status != 'reconciled'`
      )
      .run(body.status, ...ids);
    return c.json({ ok: true, affected: res.changes });
  }

  if (body.action === 'set_category') {
    const isIncome = body.is_income ? 1 : 0;
    const categoryId = isIncome ? null : (body.category_id ?? null);
    const affected = db.transaction(() => {
      db.prepare(`DELETE FROM transaction_splits WHERE transaction_id IN (${placeholders})`).run(...ids);
      const res = db
        .prepare(
          `UPDATE transactions
           SET category_id = ?, is_income = ?, is_split = 0, updated_at = datetime('now')
           WHERE id IN (${placeholders}) AND transfer_account_id IS NULL`
        )
        .run(categoryId, isIncome, ...ids);
      return res.changes;
    })();
    return c.json({ ok: true, affected });
  }

  if (body.action === 'set_flag') {
    const flag = normalizeFlag(body.flag);
    const res = db
      .prepare(`UPDATE transactions SET flag = ?, updated_at = datetime('now') WHERE id IN (${placeholders})`)
      .run(flag, ...ids);
    return c.json({ ok: true, affected: res.changes });
  }

  if (body.action === 'delete') {
    const affected = db.transaction(() => {
      const paired = db
        .prepare(
          `SELECT transfer_transaction_id FROM transactions WHERE id IN (${placeholders}) AND transfer_transaction_id IS NOT NULL`
        )
        .all(...ids) as Array<{ transfer_transaction_id: number }>;

      const delStmt = db.prepare('DELETE FROM transactions WHERE id = ?');
      for (const p of paired) {
        delStmt.run(p.transfer_transaction_id);
      }
      const res = db.prepare(`DELETE FROM transactions WHERE id IN (${placeholders})`).run(...ids);
      return res.changes;
    })();
    return c.json({ ok: true, affected });
  }

  return c.json({ error: 'Unknown bulk action' }, 400);
});

// Bank statement import: check duplicates + suggest payee categories
transactionRoutes.post('/transactions/import-preview', async (c) => {
  const body = await c.req.json<{
    account_id?: number;
    items?: Array<{ date: string; payee: string; amount: number; memo?: string }>;
  }>();

  if (!Number.isInteger(body.account_id) || !Array.isArray(body.items)) {
    return c.json({ error: 'account_id and items are required' }, 400);
  }

  // Count existing (date, amount) pairs in this account for duplicate matching
  const existingRows = db
    .prepare('SELECT date, amount FROM transactions WHERE account_id = ?')
    .all(body.account_id) as Array<{ date: string; amount: number }>;

  const existingCounts = new Map<string, number>();
  for (const r of existingRows) {
    const key = `${r.date}|${r.amount}`;
    existingCounts.set(key, (existingCounts.get(key) ?? 0) + 1);
  }

  // Build payee -> default / last category lookup
  const managedPayees = db
    .prepare(
      `SELECT LOWER(name) AS key, default_category_id, default_is_income
       FROM payees
       WHERE default_category_id IS NOT NULL OR default_is_income = 1`
    )
    .all() as Array<{ key: string; default_category_id: number | null; default_is_income: number }>;

  const payeeRows = db
    .prepare(
      `SELECT LOWER(payee) AS key, category_id, is_income
       FROM transactions
       WHERE payee != '' AND transfer_account_id IS NULL AND is_split = 0
         AND (category_id IS NOT NULL OR is_income = 1)
       ORDER BY date DESC, id DESC`
    )
    .all() as Array<{ key: string; category_id: number | null; is_income: number }>;

  const payeeMap = new Map<string, { category_id: number | null; is_income: number }>();
  for (const r of managedPayees) {
    payeeMap.set(r.key, { category_id: r.default_category_id, is_income: r.default_is_income });
  }
  for (const r of payeeRows) {
    if (!payeeMap.has(r.key)) {
      payeeMap.set(r.key, { category_id: r.category_id, is_income: r.is_income });
    }
  }

  const activeRules = getActivePayeeRules();
  const remainingDupBudget = new Map(existingCounts);
  const preview = body.items.map((item) => {
    const key = `${item.date}|${item.amount}`;
    const dupCount = remainingDupBudget.get(key) ?? 0;
    let is_duplicate = false;
    if (dupCount > 0) {
      is_duplicate = true;
      remainingDupBudget.set(key, dupCount - 1);
    }

    const matchedRule = matchPayeeRule(item.payee, item.memo, activeRules);
    const cleanedPayee = matchedRule ? matchedRule.rename_to : item.payee.trim();
    const payeeMatch = payeeMap.get(cleanedPayee.toLowerCase());

    const suggestedCategoryId =
      matchedRule && (matchedRule.category_id !== null || matchedRule.is_income === 1)
        ? matchedRule.category_id
        : payeeMatch
          ? payeeMatch.category_id
          : null;
    const suggestedIsIncome =
      matchedRule && (matchedRule.category_id !== null || matchedRule.is_income === 1)
        ? matchedRule.is_income === 1
        : payeeMatch
          ? payeeMatch.is_income === 1
          : item.amount > 0;

    return {
      ...item,
      payee: cleanedPayee,
      original_payee: item.payee,
      matched_rule_id: matchedRule ? matchedRule.id : null,
      is_duplicate,
      suggested_category_id: suggestedCategoryId,
      suggested_is_income: suggestedIsIncome,
    };
  });

  return c.json({ items: preview });
});

transactionRoutes.post('/transactions/import', async (c) => {
  const user = c.get('user') as AuthUser;
  const body = await c.req.json<{
    account_id?: number;
    items?: Array<{
      date: string;
      payee: string;
      amount: number;
      memo?: string;
      category_id?: number | null;
      is_income?: boolean;
      status?: 'uncleared' | 'cleared';
    }>;
  }>();

  if (!Number.isInteger(body.account_id) || !Array.isArray(body.items)) {
    return c.json({ error: 'account_id and items are required' }, 400);
  }

  const account = db.prepare('SELECT id FROM accounts WHERE id = ?').get(body.account_id);
  if (!account) return c.json({ error: 'Account not found' }, 404);

  const insertStmt = db.prepare(
    `INSERT INTO transactions
      (account_id, date, payee, category_id, is_income, is_split, amount, memo, status, created_by)
     VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?, ?)`
  );

  const importedIds = db.transaction(() => {
    const ids: number[] = [];
    for (const item of body.items!) {
      if (!item.date || !Number.isInteger(item.amount) || item.amount === 0) continue;
      const isIncome = item.is_income ? 1 : 0;
      const catId = isIncome ? null : (item.category_id ?? null);
      const status = item.status === 'cleared' ? 'cleared' : 'uncleared';
      const cleanPayee = item.payee?.trim() || '';
      ensurePayeeExists(cleanPayee);
      const res = insertStmt.run(
        body.account_id,
        item.date,
        cleanPayee,
        catId,
        isIncome,
        item.amount,
        item.memo?.trim() || '',
        status,
        user.id
      );
      ids.push(Number(res.lastInsertRowid));
    }
    return ids;
  })();

  return c.json({ ok: true, imported_count: importedIds.length, ids: importedIds }, 201);
});

transactionRoutes.delete('/transactions/:id', (c) => {
  const id = Number(c.req.param('id'));
  const existing = db
    .prepare('SELECT id, transfer_transaction_id FROM transactions WHERE id = ?')
    .get(id) as { id: number; transfer_transaction_id: number | null } | undefined;
  if (!existing) return c.json({ error: 'Transaction not found' }, 404);

  db.transaction(() => {
    if (existing.transfer_transaction_id) {
      db.prepare('DELETE FROM transactions WHERE id = ?').run(existing.transfer_transaction_id);
    }
    db.prepare('DELETE FROM transactions WHERE id = ?').run(id);
  })();

  return c.json({ ok: true });
});

// Receipt & Document Attachments
const ALLOWED_ATTACHMENT_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/heic',
  'image/heif',
  'application/pdf',
]);
const MAX_ATTACHMENT_BYTES = 12 * 1024 * 1024; // 12 MB

transactionRoutes.post('/transactions/:id/attachments', async (c) => {
  const user = c.get('user') as AuthUser;
  const txId = Number(c.req.param('id'));
  const tx = db.prepare('SELECT id FROM transactions WHERE id = ?').get(txId);
  if (!tx) return c.json({ error: 'Transaction not found' }, 404);

  const form = await c.req.parseBody();
  const rawFile = form['file'];
  if (!(rawFile instanceof File)) {
    return c.json({ error: 'File upload is required' }, 400);
  }
  if (rawFile.size <= 0 || rawFile.size > MAX_ATTACHMENT_BYTES) {
    return c.json({ error: 'Attachment must be under 12 MB' }, 400);
  }

  const mime = rawFile.type || 'application/octet-stream';
  const ext = path.extname(rawFile.name || '').toLowerCase() || '.bin';
  const allowedExt = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.heic', '.heif', '.pdf']);
  if (!ALLOWED_ATTACHMENT_MIMES.has(mime) && !allowedExt.has(ext)) {
    return c.json({ error: 'Supported formats: JPG, PNG, WebP, HEIC, or PDF' }, 400);
  }

  const storedName = `${txId}-${crypto.randomUUID()}${allowedExt.has(ext) ? ext : '.bin'}`;
  const fullPath = path.join(ATTACHMENTS_DIR, storedName);
  const buf = Buffer.from(await rawFile.arrayBuffer());
  fs.writeFileSync(fullPath, buf);

  const origName = (rawFile.name || 'receipt').slice(0, 180);
  const res = db
    .prepare(
      `INSERT INTO transaction_attachments
        (transaction_id, filename, original_name, mime_type, size_bytes, uploaded_by)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .run(txId, storedName, origName, mime, buf.byteLength, user.id);

  const attachment = db
    .prepare(
      `SELECT id, transaction_id, original_name, mime_type, size_bytes, created_at
       FROM transaction_attachments WHERE id = ?`
    )
    .get(res.lastInsertRowid);

  return c.json({ attachment }, 201);
});

transactionRoutes.get('/attachments/:id', (c) => {
  const id = Number(c.req.param('id'));
  const row = db
    .prepare('SELECT * FROM transaction_attachments WHERE id = ?')
    .get(id) as
    | {
        id: number;
        filename: string;
        original_name: string;
        mime_type: string;
      }
    | undefined;
  if (!row) return c.json({ error: 'Attachment not found' }, 404);

  const safeFile = path.basename(row.filename);
  const fullPath = path.join(ATTACHMENTS_DIR, safeFile);
  if (!fs.existsSync(fullPath)) {
    return c.json({ error: 'Attachment file missing' }, 404);
  }

  const data = fs.readFileSync(fullPath);
  return new Response(data, {
    headers: {
      'Content-Type': row.mime_type || 'application/octet-stream',
      'Content-Disposition': `inline; filename="${row.original_name.replace(/"/g, '')}"`,
      'Cache-Control': 'private, max-age=86400',
    },
  });
});

transactionRoutes.delete('/attachments/:id', (c) => {
  const id = Number(c.req.param('id'));
  const row = db
    .prepare('SELECT id, filename FROM transaction_attachments WHERE id = ?')
    .get(id) as { id: number; filename: string } | undefined;
  if (!row) return c.json({ error: 'Attachment not found' }, 404);

  db.prepare('DELETE FROM transaction_attachments WHERE id = ?').run(id);
  const safeFile = path.basename(row.filename);
  const fullPath = path.join(ATTACHMENTS_DIR, safeFile);
  try {
    if (fs.existsSync(fullPath)) fs.unlinkSync(fullPath);
  } catch {
    // ignore fs cleanup failure
  }
  return c.json({ ok: true });
});
