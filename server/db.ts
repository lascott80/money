import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';

const dataDir = process.env.DATA_DIR || path.resolve(process.cwd(), 'data');
fs.mkdirSync(dataDir, { recursive: true });

export const DB_PATH = path.join(dataDir, 'money.db');
export const LOGOS_DIR = path.join(dataDir, 'logos');
export const ATTACHMENTS_DIR = path.join(dataDir, 'attachments');
fs.mkdirSync(ATTACHMENTS_DIR, { recursive: true });

export const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
db.pragma('busy_timeout = 5000');

export function initDb() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE COLLATE NOCASE,
      display_name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('admin', 'member')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

    CREATE TABLE IF NOT EXISTS accounts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      type TEXT NOT NULL CHECK (type IN ('checking', 'savings', 'cash', 'credit', 'investment', 'loan', 'asset')),
      on_budget INTEGER NOT NULL DEFAULT 1 CHECK (on_budget IN (0, 1)),
      closed INTEGER NOT NULL DEFAULT 0 CHECK (closed IN (0, 1)),
      sort_order INTEGER NOT NULL DEFAULT 0,
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS category_groups (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      budget_mode TEXT NOT NULL DEFAULT 'category' CHECK (budget_mode IN ('category', 'group')),
      sort_order INTEGER NOT NULL DEFAULT 0,
      archived INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0, 1)),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      group_id INTEGER NOT NULL REFERENCES category_groups(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0,
      archived INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0, 1)),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_categories_group ON categories(group_id);

    CREATE TABLE IF NOT EXISTS monthly_budgets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      month TEXT NOT NULL,
      target_type TEXT NOT NULL CHECK (target_type IN ('category', 'group')),
      target_id INTEGER NOT NULL,
      budgeted INTEGER NOT NULL DEFAULT 0,
      UNIQUE(month, target_type, target_id)
    );
    CREATE INDEX IF NOT EXISTS idx_monthly_budgets_month ON monthly_budgets(month);

    CREATE TABLE IF NOT EXISTS monthly_income_budgets (
      month TEXT PRIMARY KEY,
      budgeted INTEGER NOT NULL DEFAULT 0,
      notes TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      date TEXT NOT NULL,
      payee TEXT NOT NULL DEFAULT '',
      category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
      is_income INTEGER NOT NULL DEFAULT 0 CHECK (is_income IN (0, 1)),
      is_split INTEGER NOT NULL DEFAULT 0 CHECK (is_split IN (0, 1)),
      amount INTEGER NOT NULL,
      memo TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'uncleared' CHECK (status IN ('uncleared', 'cleared', 'reconciled')),
      transfer_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      transfer_transaction_id INTEGER,
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_transactions_account_date ON transactions(account_id, date);
    CREATE INDEX IF NOT EXISTS idx_transactions_date ON transactions(date);
    CREATE INDEX IF NOT EXISTS idx_transactions_category ON transactions(category_id);

    CREATE TABLE IF NOT EXISTS transaction_splits (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      transaction_id INTEGER NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
      category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
      is_income INTEGER NOT NULL DEFAULT 0 CHECK (is_income IN (0, 1)),
      amount INTEGER NOT NULL,
      memo TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX IF NOT EXISTS idx_splits_tx ON transaction_splits(transaction_id);

    CREATE TABLE IF NOT EXISTS payees (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE COLLATE NOCASE,
      default_category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
      default_is_income INTEGER NOT NULL DEFAULT 0 CHECK (default_is_income IN (0, 1)),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS scheduled_transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      next_date TEXT NOT NULL,
      frequency TEXT NOT NULL CHECK (frequency IN (
        'once', 'weekly', 'biweekly', 'semimonthly', 'semimonthly_end',
        'every_4_weeks', 'monthly', 'quarterly', 'semiannually', 'yearly'
      )),
      payee TEXT NOT NULL DEFAULT '',
      category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
      is_income INTEGER NOT NULL DEFAULT 0 CHECK (is_income IN (0, 1)),
      transfer_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      amount INTEGER NOT NULL,
      memo TEXT NOT NULL DEFAULT '',
      auto_post INTEGER NOT NULL DEFAULT 0 CHECK (auto_post IN (0, 1)),
      end_date TEXT DEFAULT NULL,
      active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_scheduled_next_date ON scheduled_transactions(next_date);

    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS cc_payment_budgets (
      month TEXT NOT NULL,
      account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      budgeted INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (month, account_id)
    );

    CREATE TABLE IF NOT EXISTS payee_rules (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      match_type TEXT NOT NULL DEFAULT 'contains' CHECK (match_type IN ('contains', 'starts_with', 'exact')),
      pattern TEXT NOT NULL,
      rename_to TEXT NOT NULL,
      category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
      is_income INTEGER NOT NULL DEFAULT 0 CHECK (is_income IN (0, 1)),
      priority INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS transaction_attachments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      transaction_id INTEGER NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
      filename TEXT NOT NULL,
      original_name TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      uploaded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_attachments_tx ON transaction_attachments(transaction_id);
  `);

  runMigrations();
  seedStarterCategories();
}

function ensureColumn(table: string, column: string, definition: string) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

function runMigrations() {
  ensureColumn('category_groups', 'target_amount', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('category_groups', 'target_type', "TEXT NOT NULL DEFAULT 'monthly_set_aside'");
  ensureColumn('category_groups', 'target_month', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('category_groups', 'rollover', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('category_groups', 'notes', "TEXT NOT NULL DEFAULT ''");

  ensureColumn('categories', 'target_amount', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('categories', 'target_type', "TEXT NOT NULL DEFAULT 'monthly_set_aside'");
  ensureColumn('categories', 'target_month', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('categories', 'rollover', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('categories', 'notes', "TEXT NOT NULL DEFAULT ''");

  ensureColumn('transactions', 'flag', 'TEXT DEFAULT NULL');
  ensureColumn('accounts', 'logo_domain', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('payees', 'logo_domain', "TEXT NOT NULL DEFAULT ''");

  // Migrate scheduled_transactions table if it still has the legacy CHECK constraint (missing semimonthly/auto_post/end_date)
  const schedSchema = db
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'scheduled_transactions'")
    .get() as { sql: string } | undefined;
  if (schedSchema && !schedSchema.sql.includes('semimonthly')) {
    db.pragma('foreign_keys = OFF');
    db.transaction(() => {
      db.exec(`
        CREATE TABLE scheduled_transactions_new (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
          next_date TEXT NOT NULL,
          frequency TEXT NOT NULL CHECK (frequency IN (
            'once', 'weekly', 'biweekly', 'semimonthly', 'semimonthly_end',
            'every_4_weeks', 'monthly', 'quarterly', 'semiannually', 'yearly'
          )),
          payee TEXT NOT NULL DEFAULT '',
          category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
          is_income INTEGER NOT NULL DEFAULT 0 CHECK (is_income IN (0, 1)),
          transfer_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
          amount INTEGER NOT NULL,
          memo TEXT NOT NULL DEFAULT '',
          auto_post INTEGER NOT NULL DEFAULT 0 CHECK (auto_post IN (0, 1)),
          end_date TEXT DEFAULT NULL,
          active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
          created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        INSERT INTO scheduled_transactions_new (
          id, account_id, next_date, frequency, payee, category_id, is_income,
          transfer_account_id, amount, memo, auto_post, end_date, active, created_by, created_at
        )
        SELECT
          id, account_id, next_date, frequency, payee, category_id, is_income,
          transfer_account_id, amount, memo, 0, NULL, active, created_by, created_at
        FROM scheduled_transactions;

        DROP TABLE scheduled_transactions;
        ALTER TABLE scheduled_transactions_new RENAME TO scheduled_transactions;
        CREATE INDEX IF NOT EXISTS idx_scheduled_next_date ON scheduled_transactions(next_date);
      `);
    })();
    db.pragma('foreign_keys = ON');
  } else {
    ensureColumn('scheduled_transactions', 'auto_post', 'INTEGER NOT NULL DEFAULT 0');
    ensureColumn('scheduled_transactions', 'end_date', 'TEXT DEFAULT NULL');
  }

  // Seed payees table from any existing non-transfer transactions & scheduled items
  db.exec(`
    INSERT OR IGNORE INTO payees (name)
    SELECT DISTINCT TRIM(payee)
    FROM transactions
    WHERE TRIM(payee) != ''
      AND transfer_account_id IS NULL
      AND payee NOT IN ('Starting Balance', 'Reconciliation Balance Adjustment');

    INSERT OR IGNORE INTO payees (name)
    SELECT DISTINCT TRIM(payee)
    FROM scheduled_transactions
    WHERE TRIM(payee) != ''
      AND transfer_account_id IS NULL;
  `);
}

function seedStarterCategories() {
  const existing = db.prepare('SELECT COUNT(*) as count FROM category_groups').get() as { count: number };
  if (existing.count > 0) return;

  const starterGroups: Array<{ name: string; budget_mode: 'category' | 'group'; categories: string[] }> = [
    {
      name: 'Housing & Bills',
      budget_mode: 'category',
      categories: ['Mortgage / Rent', 'Electric & Gas', 'Water & Trash', 'Internet', 'Phone', 'Insurance'],
    },
    {
      name: 'Everyday Living',
      budget_mode: 'group',
      categories: ['Groceries', 'Household Supplies', 'Gas & Fuel', 'Auto Maintenance', 'Personal Care'],
    },
    {
      name: 'Dining & Fun',
      budget_mode: 'group',
      categories: ['Restaurants', 'Coffee & Snacks', 'Entertainment', 'Subscriptions', 'Shopping'],
    },
    {
      name: 'Health & Family',
      budget_mode: 'category',
      categories: ['Medical & Dental', 'Pharmacy', 'Fitness', 'Pets', 'Gifts'],
    },
    {
      name: 'Savings & Goals',
      budget_mode: 'category',
      categories: ['Emergency Fund', 'Vacation', 'Home Projects', 'Investments'],
    },
  ];

  const insertGroup = db.prepare(
    'INSERT INTO category_groups (name, budget_mode, sort_order) VALUES (?, ?, ?)'
  );
  const insertCat = db.prepare(
    'INSERT INTO categories (group_id, name, sort_order) VALUES (?, ?, ?)'
  );

  const tx = db.transaction(() => {
    starterGroups.forEach((group, gIdx) => {
      const res = insertGroup.run(group.name, group.budget_mode, gIdx);
      const groupId = Number(res.lastInsertRowid);
      group.categories.forEach((catName, cIdx) => {
        insertCat.run(groupId, catName, cIdx);
      });
    });
  });

  tx();
}
