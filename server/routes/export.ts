import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Hono } from 'hono';
import { db } from '../db.js';
import { requireAdmin, requireAuth, type AppEnv } from '../auth.js';

export const exportRoutes = new Hono<AppEnv>();
exportRoutes.use('*', requireAuth);

function csvEscape(val: unknown): string {
  const s = val == null ? '' : String(val);
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

exportRoutes.get('/export/csv', (c) => {
  const rows = db
    .prepare(
      `SELECT
        t.id,
        t.date,
        a.name AS account,
        t.payee,
        t.is_split,
        CASE
          WHEN t.is_income = 1 THEN 'Income'
          WHEN t.transfer_account_id IS NOT NULL THEN 'Transfer'
          WHEN t.is_split = 1 THEN 'Split'
          ELSE COALESCE(g.name || ': ' || c.name, '')
        END AS category,
        t.memo,
        t.amount,
        t.status,
        u.display_name AS created_by
      FROM transactions t
      JOIN accounts a ON a.id = t.account_id
      LEFT JOIN categories c ON c.id = t.category_id
      LEFT JOIN category_groups g ON g.id = c.group_id
      LEFT JOIN users u ON u.id = t.created_by
      ORDER BY t.date DESC, t.id DESC`
    )
    .all() as Array<{
    id: number;
    date: string;
    account: string;
    payee: string;
    is_split: number;
    category: string;
    memo: string;
    amount: number;
    status: string;
    created_by: string | null;
  }>;

  const splitStmt = db.prepare(
    `SELECT
       s.amount,
       s.memo,
       CASE
         WHEN s.is_income = 1 THEN 'Income'
         ELSE COALESCE(g.name || ': ' || c.name, '')
       END AS category
     FROM transaction_splits s
     LEFT JOIN categories c ON c.id = s.category_id
     LEFT JOIN category_groups g ON g.id = c.group_id
     WHERE s.transaction_id = ?
     ORDER BY s.id ASC`
  );

  const header = ['Date', 'Account', 'Payee', 'Category', 'Memo', 'Outflow', 'Inflow', 'Status', 'Created By'];
  const lines = [header.join(',')];

  for (const r of rows) {
    if (r.is_split === 1) {
      const splits = splitStmt.all(r.id) as Array<{ amount: number; memo: string; category: string }>;
      if (splits.length > 0) {
        for (const s of splits) {
          const outflow = s.amount < 0 ? (Math.abs(s.amount) / 100).toFixed(2) : '';
          const inflow = s.amount > 0 ? (s.amount / 100).toFixed(2) : '';
          const combinedMemo = [r.memo, s.memo].filter(Boolean).join(' — ');
          lines.push(
            [
              csvEscape(r.date),
              csvEscape(r.account),
              csvEscape(r.payee),
              csvEscape(s.category),
              csvEscape(combinedMemo),
              outflow,
              inflow,
              csvEscape(r.status),
              csvEscape(r.created_by ?? ''),
            ].join(',')
          );
        }
        continue;
      }
    }

    const outflow = r.amount < 0 ? (Math.abs(r.amount) / 100).toFixed(2) : '';
    const inflow = r.amount > 0 ? (r.amount / 100).toFixed(2) : '';
    lines.push(
      [
        csvEscape(r.date),
        csvEscape(r.account),
        csvEscape(r.payee),
        csvEscape(r.category),
        csvEscape(r.memo),
        outflow,
        inflow,
        csvEscape(r.status),
        csvEscape(r.created_by ?? ''),
      ].join(',')
    );
  }

  const today = new Date().toISOString().slice(0, 10);
  c.header('Content-Type', 'text/csv; charset=utf-8');
  c.header('Content-Disposition', `attachment; filename="money-transactions-${today}.csv"`);
  return c.body(lines.join('\n'));
});

exportRoutes.get('/export/backup', requireAdmin, async (c) => {
  const tmpFile = path.join(os.tmpdir(), `money-backup-${Date.now()}.db`);
  try {
    await db.backup(tmpFile);
    const buffer = fs.readFileSync(tmpFile);
    const today = new Date().toISOString().slice(0, 10);
    c.header('Content-Type', 'application/x-sqlite3');
    c.header('Content-Disposition', `attachment; filename="money-backup-${today}.db"`);
    return c.body(buffer);
  } finally {
    if (fs.existsSync(tmpFile)) {
      fs.unlinkSync(tmpFile);
    }
  }
});
