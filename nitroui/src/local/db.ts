import * as SQLite from "./sqlite-adapter";

export const DB_NAME = "finance-notifier.db";

const ALLOCATIONS_DDL = `
CREATE TABLE IF NOT EXISTS asset_allocations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  asset_id INTEGER NOT NULL,
  label TEXT NOT NULL,
  amount REAL NOT NULL,
  is_mine INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NULL,
  category TEXT NULL,
  quantity REAL NULL,
  unit TEXT NULL,
  cost_basis REAL NULL,
  is_zakatable INTEGER NOT NULL DEFAULT 1,
  use_live_gold_price INTEGER NOT NULL DEFAULT 0,
  note TEXT NULL,
  is_default INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_asset_allocations_asset ON asset_allocations(asset_id);
`;

const SYNC_OUTBOX_DDL = `
CREATE TABLE IF NOT EXISTS sync_outbox (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  client_uuid TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL,
  payload TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT NULL,
  user_id TEXT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_sync_outbox_status ON sync_outbox(status, id);
`;

const ITEMS_DDL = `
CREATE TABLE IF NOT EXISTS asset_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  asset_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  quantity REAL NULL,
  unit TEXT NULL,
  value REAL NULL,
  cost_basis REAL NULL,
  use_live_gold_price INTEGER NOT NULL DEFAULT 0,
  note TEXT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NULL
);
CREATE INDEX IF NOT EXISTS idx_asset_items_asset ON asset_items(asset_id);
`;

// Savings goals. A goal never stores a "saved" amount: it RESERVES part of one
// or more allocations (goal_sources), and its progress is derived from what
// those allocations actually hold right now (see local/goal-service.ts).
// earmark_amount NULL = "whatever is left in this allocation".
const GOALS_DDL = `
CREATE TABLE IF NOT EXISTS goals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  icon TEXT NULL,
  target_amount REAL NOT NULL,
  target_date TEXT NULL,
  note TEXT NULL,
  folder TEXT NULL,
  priority INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'ACTIVE',
  completed_amount REAL NULL,
  completed_at TEXT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NULL
);
CREATE TABLE IF NOT EXISTS goal_sources (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  goal_id INTEGER NOT NULL,
  allocation_id INTEGER NOT NULL,
  earmark_amount REAL NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (goal_id, allocation_id)
);
CREATE INDEX IF NOT EXISTS idx_goal_sources_goal ON goal_sources(goal_id);
CREATE INDEX IF NOT EXISTS idx_goal_sources_allocation ON goal_sources(allocation_id);
`;

/**
 * Payments caught from bank / e-wallet alerts (Android) or the Apple Pay
 * shortcut (iOS), waiting for the user to accept or dismiss. Accepting
 * creates a real `transactions` row and keeps this one (status 'accepted')
 * so the same alert can't be captured again; `fingerprint` enforces that.
 */
const PENDING_TRANSACTIONS_DDL = `
CREATE TABLE IF NOT EXISTS pending_transactions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source TEXT NOT NULL,
  source_label TEXT NULL,
  type TEXT NOT NULL,
  amount REAL NOT NULL,
  merchant TEXT NULL,
  occurred_at TEXT NOT NULL,
  raw_text TEXT NULL,
  source_app TEXT NULL,
  account_hint TEXT NULL,
  fingerprint TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'pending',
  transaction_id INTEGER NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_pending_transactions_status ON pending_transactions(status);
`;

/**
 * Which account a captured payment belongs to, learned from the user's own
 * choices: alerts from `source_app` (Android package, or "apple_pay") that
 * mention `account_hint` (card / account last 4 digits, or the Apple Pay card
 * name; '' when the alert names none) go to `allocation_id`. When the user
 * picked the account's default line, `asset_id` is set too and the rule
 * follows whatever that account's default line is now.
 */
const CAPTURE_ACCOUNT_RULES_DDL = `
CREATE TABLE IF NOT EXISTS capture_account_rules (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source_app TEXT NOT NULL,
  account_hint TEXT NOT NULL DEFAULT '',
  allocation_id INTEGER NOT NULL,
  asset_id INTEGER NULL,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (source_app, account_hint)
);
`;

/**
 * A transaction that repeats daily, weekly or monthly: salary, a transfer to savings, a
 * subscription. When one falls due it waits for the user to record or skip
 * it (local/recurring-service.ts); either moves next_due on a month.
 */
const RECURRING_TABLE = `
CREATE TABLE IF NOT EXISTS recurring_transactions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  type TEXT NOT NULL,
  amount REAL NOT NULL,
  description TEXT NULL,
  category TEXT NULL,
  allocation_id INTEGER NULL,
  to_allocation_id INTEGER NULL,
  day_of_month INTEGER NOT NULL,
  frequency TEXT NOT NULL DEFAULT 'MONTHLY', -- DAILY | WEEKLY | MONTHLY
  next_due TEXT NOT NULL, -- YYYY-MM-DD
  status TEXT NOT NULL DEFAULT 'ACTIVE',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
`;

/**
 * Manual paid/unpaid overrides for the monthly commitment checklist. Normally
 * a commitment's status for a month is derived from linked expense transactions
 * (`transactions.liability_id`); a row here takes precedence for that month so
 * the user can tick a commitment paid without a transaction or untick one that
 * has a transaction. Local-only (no server mirror).
 */
const COMMITMENT_CHECKLIST_OVERRIDES_DDL = `
CREATE TABLE IF NOT EXISTS commitment_checklist_overrides (
  month TEXT NOT NULL, -- YYYY-MM (local calendar month)
  liability_id INTEGER NOT NULL,
  paid INTEGER NOT NULL, -- 0 or 1
  PRIMARY KEY (month, liability_id)
);
`;

/** Indexes the local mirror reads rely on; shared by fresh SCHEMA and migration 37. */
const MIRROR_INDEXES_DDL = `
CREATE INDEX IF NOT EXISTS idx_transactions_occurred_at ON transactions(occurred_at);
CREATE INDEX IF NOT EXISTS idx_transactions_allocation ON transactions(allocation_id);
CREATE INDEX IF NOT EXISTS idx_transactions_to_allocation ON transactions(to_allocation_id);
CREATE INDEX IF NOT EXISTS idx_asset_allocations_asset ON asset_allocations(asset_id);
CREATE INDEX IF NOT EXISTS idx_liabilities_status ON liabilities(status);
CREATE INDEX IF NOT EXISTS idx_payment_reminders_next_due_date ON payment_reminders(next_due_date);
CREATE INDEX IF NOT EXISTS idx_goals_status ON goals(status);
`;

const SCHEMA = `
${SYNC_OUTBOX_DDL}
${ALLOCATIONS_DDL}
${ITEMS_DDL}
${GOALS_DDL}
${PENDING_TRANSACTIONS_DDL}
${CAPTURE_ACCOUNT_RULES_DDL}
${RECURRING_TABLE}
${COMMITMENT_CHECKLIST_OVERRIDES_DDL}
CREATE TABLE IF NOT EXISTS assets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NULL,
  platform TEXT NULL,
  category TEXT NOT NULL,
  name TEXT NOT NULL,
  quantity REAL NULL,
  price REAL NULL,
  unit TEXT NULL,
  cost_basis REAL NULL,
  note TEXT NULL,
  is_calculate INTEGER NOT NULL DEFAULT 1,
  platform_total REAL NULL,
  use_live_gold_price INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'ACTIVE',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS liabilities (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NULL,
  category TEXT NOT NULL,
  name TEXT NULL,
  total_balance REAL NULL,
  monthly_payment REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'ACTIVE',
  reminder_id INTEGER NULL REFERENCES payment_reminders(id),
  pay_from_asset_id INTEGER NULL, -- the account its payments come out of (Pay now)
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS zakat_tracker (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NULL,
  category TEXT NOT NULL,
  last_paid_date TEXT NULL,
  haul_start_date TEXT NULL,
  status TEXT NOT NULL DEFAULT 'ACTIVE',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (category)
);

CREATE TABLE IF NOT EXISTS hijri_cache (
  gregorian_date TEXT PRIMARY KEY,
  hijri_date TEXT NOT NULL,
  cached_on TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS nisab_cache (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  effective_date TEXT NOT NULL,
  price_per_gram REAL NOT NULL,
  nisab_rm REAL NOT NULL,
  cached_on TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS liability_payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  liability_id INTEGER NOT NULL,
  amount REAL NOT NULL,
  paid_date TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  note TEXT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS payment_reminders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NULL,
  name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'other',
  amount REAL NOT NULL DEFAULT 0,
  recurrence TEXT NOT NULL DEFAULT 'monthly',
  recurrence_interval_days INTEGER NULL,
  next_due_date TEXT NOT NULL,
  last_paid_date TEXT NULL,
  note TEXT NULL,
  status TEXT NOT NULL DEFAULT 'ACTIVE',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS reminder_notification_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  mode TEXT NOT NULL DEFAULT 'default',
  custom_offsets_days TEXT NULL,
  custom_hour INTEGER NULL,
  custom_minute INTEGER NULL,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS backup_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  auto_backup_enabled INTEGER NOT NULL DEFAULT 0,
  encryption_enabled INTEGER NOT NULL DEFAULT 0,
  retention_daily INTEGER NOT NULL DEFAULT 1,
  retention_weekly INTEGER NOT NULL DEFAULT 0,
  retention_monthly INTEGER NOT NULL DEFAULT 0,
  google_account_email TEXT NULL,
  last_backup_at TEXT NULL,
  last_backup_status TEXT NULL,
  last_backup_error TEXT NULL,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS transactions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  type TEXT NOT NULL,
  amount REAL NOT NULL,
  occurred_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  description TEXT NULL,
  note TEXT NULL,
  tax_relief_category TEXT NULL,
  assessment_year INTEGER NULL,
  category TEXT NULL,
  allocation_id INTEGER NULL,
  applied_delta REAL NULL,
  to_allocation_id INTEGER NULL,
  to_applied_delta REAL NULL,
  capture_source TEXT NULL,
  capture_app TEXT NULL,
  capture_hint TEXT NULL,
  attention TEXT NULL, -- "needs_account": captured with no account to put it in yet; "possible_duplicate": likely re-entered on another device
  origin_device_id TEXT NULL, -- device that recorded this transaction (duplicate soft-flag, Layer 2)
  liability_id INTEGER NULL, -- a payment of this commitment or debt (Pay now)
  recurring_id INTEGER NULL, -- recorded from this repeat (recurring_transactions)
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS tax_relief_caps (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  assessment_year INTEGER NOT NULL,
  category_key TEXT NOT NULL,
  cap_amount REAL NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (assessment_year, category_key)
);

CREATE TABLE IF NOT EXISTS receipt_attachments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  transaction_id INTEGER NOT NULL,
  file_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  data BLOB NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS lhdn_sync_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  last_checked_at TEXT NULL,
  pending_diffs TEXT NULL,
  last_unmatched TEXT NULL,
  last_error TEXT NULL
);

CREATE TABLE IF NOT EXISTS nisab_state_rates (
  state_key TEXT PRIMARY KEY,
  nisab_rm REAL NULL,
  source_url TEXT NULL,
  last_checked_at TEXT NOT NULL,
  last_error TEXT NULL,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS nisab_state_sync_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  last_synced_at TEXT NULL,
  last_notified_nisab_rm REAL NULL,
  last_notified_source_kind TEXT NULL,
  last_notified_source_state TEXT NULL
);

-- Last backend nisab response, so a cold start can render from it instead
-- of waiting on the network. Cache only; safe to drop at any time.
CREATE TABLE IF NOT EXISTS nisab_rates_cache (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  payload TEXT NOT NULL,
  fetched_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS user_location (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  state_key TEXT NULL,
  method TEXT NULL,
  raw_region TEXT NULL,
  detected_at TEXT NULL
);

CREATE TABLE IF NOT EXISTS vault_documents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  category TEXT NOT NULL,
  name TEXT NOT NULL,
  file_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  data BLOB NOT NULL,
  expiry_date TEXT NULL,
  note TEXT NULL,
  folder TEXT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS ui_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  hide_amounts INTEGER NOT NULL DEFAULT 0,
  theme_id TEXT NOT NULL DEFAULT 'teal',
  custom_theme TEXT NULL,
  dock_slots TEXT NULL,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS asset_value_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  asset_id INTEGER NOT NULL,
  quantity REAL NULL,
  price REAL NULL,
  recorded_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_asset_value_history_asset ON asset_value_history(asset_id);

-- Which device this is, as far as the data server knows (local/server-import-state.ts).
CREATE TABLE IF NOT EXISTS server_import_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  source_id TEXT NOT NULL,
  last_import_at TEXT NULL
);

CREATE TABLE IF NOT EXISTS backup_metadata (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  drive_file_id TEXT NULL,
  filename TEXT NOT NULL,
  schema_version INTEGER NOT NULL,
  app_version TEXT NOT NULL,
  size_bytes INTEGER NOT NULL DEFAULT 0,
  encrypted INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'PENDING',
  error_message TEXT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
${MIRROR_INDEXES_DDL}
`;

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

/**
 * Adds a column to an already-created table if it's missing. Needed
 * because `CREATE TABLE IF NOT EXISTS` above is a no-op on a device whose
 * table already exists from an earlier schema version — plain column
 * additions (like liability_payments.paid_date) never retroactively land
 * on those installs otherwise.
 */
async function ensureColumn(
  db: SQLite.SQLiteDatabase,
  table: string,
  column: string,
  columnDdl: string,
  backfillFrom?: string,
): Promise<void> {
  const existing = await db.getAllAsync<{ name: string }>(`PRAGMA table_info(${table})`);
  if (existing.some((c) => c.name === column)) return;

  await db.execAsync(`ALTER TABLE ${table} ADD COLUMN ${columnDdl}`);
  if (backfillFrom) {
    await db.runAsync(
      `UPDATE ${table} SET ${column} = ${backfillFrom} WHERE ${column} IS NULL`,
    );
  }
}

/**
 * Accounts (Phase 3) was dropped in favor of a flat, account-less
 * Transactions model — this restructures an existing `transactions` table
 * that still has the old `account_id`/`transfer_account_id` columns
 * (SQLite has no ALTER TABLE DROP COLUMN-with-constraint-change story, so
 * recreate-and-copy is the standard approach). A fresh install's `SCHEMA`
 * above already creates the new shape directly, so this is a no-op there.
 * `transfer`-type rows (the only type that depended on a second account)
 * are recategorized as `expense` — there's no account to transfer between
 * anymore, but the amount/date/notes are still worth keeping. The old
 * `accounts` table itself is left in place, just unreferenced — dropping
 * it outright isn't necessary and a physically-removed table can't be
 * recovered if that turns out to be wrong.
 */
async function dropAccountColumnsFromTransactions(db: SQLite.SQLiteDatabase): Promise<void> {
  const cols = await db.getAllAsync<{ name: string }>("PRAGMA table_info(transactions)");
  if (!cols.some((c) => c.name === "account_id")) return;

  await db.execAsync(`
    CREATE TABLE transactions_new (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      type TEXT NOT NULL,
      amount REAL NOT NULL,
      occurred_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      description TEXT NULL,
      note TEXT NULL,
      tax_relief_category TEXT NULL,
      assessment_year INTEGER NULL,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      updated_at TEXT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    );
    INSERT INTO transactions_new
      (id, type, amount, occurred_at, description, note, tax_relief_category, assessment_year, created_at, updated_at)
    SELECT
      id,
      CASE WHEN type = 'transfer' THEN 'expense' ELSE type END,
      amount, occurred_at, description, note, tax_relief_category, assessment_year, created_at, updated_at
    FROM transactions;
    DROP TABLE transactions;
    ALTER TABLE transactions_new RENAME TO transactions;
  `);
}

async function migrateToAllocationModel(db: SQLite.SQLiteDatabase): Promise<void> {
  await db.execAsync(ALLOCATIONS_DDL); // no-op unless the table is missing
  await ensureColumn(db, "asset_allocations", "category", "category TEXT");
  await ensureColumn(db, "asset_allocations", "quantity", "quantity REAL");
  await ensureColumn(db, "asset_allocations", "unit", "unit TEXT");
  await ensureColumn(db, "asset_allocations", "cost_basis", "cost_basis REAL");
  await ensureColumn(db, "asset_allocations", "is_zakatable", "is_zakatable INTEGER NOT NULL DEFAULT 1");
  await ensureColumn(db, "asset_allocations", "use_live_gold_price", "use_live_gold_price INTEGER NOT NULL DEFAULT 0");
  await ensureColumn(db, "asset_allocations", "note", "note TEXT");

  // The data conversion is not idempotent, so it is atomic together with the
  // version bump (PRAGMA user_version is transactional): either it all
  // happened once, or nothing did.
  // nitro-sqlite adapter: manual BEGIN/COMMIT is expressed as a transaction
  // callback (commits on success, rolls back on throw) — same atomicity.
  await db.withExclusiveTransactionAsync(async (txn) => {
    // (a) pre-existing allocations inherit their account's category / zakatable.
    await txn.execAsync(`
      UPDATE asset_allocations
      SET category = (SELECT a.category FROM assets a WHERE a.id = asset_allocations.asset_id),
          is_zakatable = COALESCE((SELECT a.is_calculate FROM assets a WHERE a.id = asset_allocations.asset_id), 1)
      WHERE category IS NULL
    `);
    // (b) each item becomes an allocation.
    await txn.execAsync(`
      INSERT INTO asset_allocations
        (asset_id, label, amount, is_mine, created_at, category, quantity, unit, cost_basis,
         is_zakatable, use_live_gold_price, note)
      SELECT i.asset_id, i.name, COALESCE(i.value, 0), 1, i.created_at, a.category, i.quantity, i.unit,
             i.cost_basis, a.is_calculate, i.use_live_gold_price, i.note
      FROM asset_items i JOIN assets a ON a.id = i.asset_id
      ORDER BY i.created_at ASC, i.id ASC
    `);
    // (c) each account's own base becomes one allocation (when it had a value).
    await txn.execAsync(`
      INSERT INTO asset_allocations
        (asset_id, label, amount, is_mine, created_at, category, quantity, unit, cost_basis,
         is_zakatable, use_live_gold_price, note)
      SELECT id, '', COALESCE(price, 0), 1, created_at, category, quantity, unit, cost_basis,
             is_calculate, use_live_gold_price, NULL
      FROM assets
      WHERE (price IS NOT NULL AND price != 0)
         OR (use_live_gold_price = 1 AND quantity IS NOT NULL AND quantity != 0)
      ORDER BY id ASC
    `);
    await txn.execAsync("PRAGMA user_version = 17");
  });
}

/**
 * Ordered, numbered migration steps applied via SQLite's built-in
 * `PRAGMA user_version` counter. Only steps with a version greater than the
 * database's current version run, and each is idempotent (safe to re-run on
 * a fresh install where `SCHEMA` above already created the target column) —
 * but framing it this way, rather than re-running every step unconditionally
 * on every launch, means a *future* migration is free to do something
 * non-idempotent (e.g. a one-time data backfill) without needing its own
 * existence check.
 *
 * To add a migration: append a new entry with the next integer version.
 * Never change the version number or behavior of an existing entry once it
 * has shipped.
 */
const MIGRATIONS: { version: number; run: (db: SQLite.SQLiteDatabase) => Promise<void> }[] = [
  {
    version: 1,
    run: (db) => ensureColumn(db, "liability_payments", "paid_date", "paid_date TEXT", "created_at"),
  },
  {
    version: 2,
    run: (db) => ensureColumn(db, "liability_payments", "note", "note TEXT"),
  },
  {
    version: 3,
    run: (db) => ensureColumn(db, "transactions", "tax_relief_category", "tax_relief_category TEXT"),
  },
  {
    version: 4,
    run: (db) => ensureColumn(db, "transactions", "assessment_year", "assessment_year INTEGER"),
  },
  {
    version: 5,
    run: dropAccountColumnsFromTransactions,
  },
  {
    version: 6,
    run: async (db) => {
      await ensureColumn(db, "nisab_state_sync_state", "last_notified_nisab_rm", "last_notified_nisab_rm REAL");
      await ensureColumn(db, "nisab_state_sync_state", "last_notified_source_kind", "last_notified_source_kind TEXT");
      await ensureColumn(db, "nisab_state_sync_state", "last_notified_source_state", "last_notified_source_state TEXT");
    },
  },
  {
    // Reminders (Phase: General Reminders) stopped being payment-only —
    // `category`/`amount` are left in place but unused going forward (same
    // approach as the old `accounts` table) rather than fighting SQLite's
    // limited DROP COLUMN story. These columns let each reminder either
    // follow the app-wide notification schedule or override it.
    version: 7,
    run: async (db) => {
      await ensureColumn(
        db,
        "payment_reminders",
        "notification_mode",
        "notification_mode TEXT NOT NULL DEFAULT 'global'",
      );
      await ensureColumn(db, "payment_reminders", "notification_offsets_days", "notification_offsets_days TEXT");
      await ensureColumn(db, "payment_reminders", "notification_hour", "notification_hour INTEGER");
      await ensureColumn(db, "payment_reminders", "notification_minute", "notification_minute INTEGER");
    },
  },
  {
    // `last_unmatched` was added to the `lhdn_sync_state` CREATE TABLE above
    // after that table already existed on installed devices, so
    // CREATE TABLE IF NOT EXISTS never picked it up there.
    version: 8,
    run: (db) => ensureColumn(db, "lhdn_sync_state", "last_unmatched", "last_unmatched TEXT"),
  },
  {
    // `folder` was added to `vault_documents` after the table already
    // existed on this dev build (Document Vault UI review), so
    // CREATE TABLE IF NOT EXISTS never picked it up there.
    version: 9,
    run: (db) => ensureColumn(db, "vault_documents", "folder", "folder TEXT"),
  },
  {
    // Optional payment reminders for liabilities — a liability can link to a
    // row in the existing `payment_reminders` table instead of duplicating
    // its scheduling/notification logic.
    version: 10,
    run: (db) => ensureColumn(db, "liabilities", "reminder_id", "reminder_id INTEGER"),
  },
  {
    // Retention default changed from a 30/12/12 grandfather-father-son
    // schedule to "keep only the newest backup" — only touches rows still
    // sitting on the old shipped default, so a user who already customized
    // their own retention keeps their choice.
    version: 11,
    run: async (db) => {
      await db.runAsync(
        `UPDATE backup_settings
         SET retention_daily = 1, retention_weekly = 0, retention_monthly = 0
         WHERE id = 1 AND retention_daily = 30 AND retention_weekly = 12 AND retention_monthly = 12`,
      );
    },
  },
  {
    // User-selectable colour theme (More > Theme).
    version: 12,
    run: (db) => ensureColumn(db, "ui_settings", "theme_id", "theme_id TEXT NOT NULL DEFAULT 'teal'"),
  },
  {
    // The four colours behind the "Custom" theme, stored as JSON.
    version: 13,
    run: (db) => ensureColumn(db, "ui_settings", "custom_theme", "custom_theme TEXT"),
  },
  {
    // Per-asset value history (quantity/price snapshots on create/change).
    version: 14,
    run: async (db) => {
      await db.execAsync(`
        CREATE TABLE IF NOT EXISTS asset_value_history (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          asset_id INTEGER NOT NULL,
          quantity REAL NULL,
          price REAL NULL,
          recorded_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
        );
        CREATE INDEX IF NOT EXISTS idx_asset_value_history_asset ON asset_value_history(asset_id);
      `);
    },
  },
  {
    // Account allocations replace platform grouping / catch-all balances.
    // Existing catch-alls are frozen into a plain stored price (what the app
    // showed) and platform_total is cleared; the columns themselves stay.
    version: 15,
    run: async (db) => {
      await db.execAsync(ALLOCATIONS_DDL);
      const catchAlls = await db.getAllAsync<{
        id: number;
        category: string;
        platform: string | null;
        platform_total: number;
      }>("SELECT id, category, platform, platform_total FROM assets WHERE platform_total IS NOT NULL");
      const frozen: { id: number; price: number }[] = [];
      for (const c of catchAlls) {
        const row = await db.getFirstAsync<{ s: number | null }>(
          `SELECT SUM(COALESCE(price, 0)) AS s FROM assets
           WHERE status = 'ACTIVE' AND category = ? AND platform IS ? AND id != ? AND platform_total IS NULL`,
          c.category,
          c.platform,
          c.id,
        );
        frozen.push({ id: c.id, price: Math.max(0, c.platform_total - (row?.s ?? 0)) });
      }
      for (const f of frozen) {
        await db.runAsync("UPDATE assets SET price = ?, platform_total = NULL WHERE id = ?", f.price, f.id);
      }
    },
  },
  {
    // Items inside an account (BTC under Luno, a gold bar, a share...).
    version: 16,
    run: async (db) => {
      await db.execAsync(ITEMS_DDL);
    },
  },
  {
    // Account -> allocations refactor: the allocation becomes the single unit
    // carrying value (category, quantity, cost, zakatable, live gold...).
    // Old per-account base amount and asset_items are folded into allocations.
    // The legacy assets.* value columns and asset_items stay in place, ignored.
    version: 17,
    run: migrateToAllocationModel,
  },
  {
    // Value history used to snapshot on every account edit even when the total
    // was unchanged, leaving consecutive duplicate rows. Drop any row whose
    // price equals the previous row's (same account, by time then id).
    // Idempotent: a second run finds nothing left to delete.
    version: 18,
    run: async (db) => {
      await db.runAsync(
        `DELETE FROM asset_value_history
         WHERE price IS NOT NULL AND id IN (
           SELECT h.id FROM asset_value_history h
           WHERE ABS(h.price - COALESCE((
             SELECT p.price FROM asset_value_history p
             WHERE p.asset_id = h.asset_id
               AND (p.recorded_at < h.recorded_at OR (p.recorded_at = h.recorded_at AND p.id < h.id))
             ORDER BY p.recorded_at DESC, p.id DESC LIMIT 1
           ), -1e18)) < 0.005
         )`,
      );
    },
  },
  {
    // Asset goals were removed from the product; drop the orphaned column.
    // Guarded so it's a no-op on fresh installs, whose SCHEMA has no goal.
    version: 19,
    run: async (db) => {
      const cols = await db.getAllAsync<{ name: string }>("PRAGMA table_info(assets)");
      if (cols.some((c) => c.name === "goal")) {
        await db.execAsync("ALTER TABLE assets DROP COLUMN goal");
      }
    },
  },
  {
    // Savings goals backed by reservations on allocations.
    version: 20,
    run: async (db) => {
      await db.execAsync(GOALS_DDL);
    },
  },
  {
    // User-arranged tab bar slots (More > Customize tab bar), stored as JSON.
    version: 21,
    run: (db) => ensureColumn(db, "ui_settings", "dock_slots", "dock_slots TEXT"),
  },
  {
    // Spending category on expenses (Reports). Existing rows stay NULL and
    // show as "Others" until the user tags them.
    version: 22,
    run: (db) => ensureColumn(db, "transactions", "category", "category TEXT"),
  },
  {
    // Captured payments awaiting review (transaction auto-capture).
    version: 23,
    run: async (db) => {
      await db.execAsync(PENDING_TRANSACTIONS_DDL);
    },
  },
  {
    // Transactions can move an account's balance (optional link to one
    // allocation, with the exact amount applied so edits/deletes reverse it).
    // Captured payments are recorded straight away: capture_* says where one
    // came from (to learn its account), attention flags it for a look.
    version: 24,
    run: async (db) => {
      await ensureColumn(db, "transactions", "allocation_id", "allocation_id INTEGER");
      await ensureColumn(db, "transactions", "applied_delta", "applied_delta REAL");
      await ensureColumn(db, "transactions", "capture_source", "capture_source TEXT");
      await ensureColumn(db, "transactions", "capture_app", "capture_app TEXT");
      await ensureColumn(db, "transactions", "capture_hint", "capture_hint TEXT");
      await ensureColumn(db, "transactions", "attention", "attention TEXT");
      await ensureColumn(db, "pending_transactions", "source_app", "source_app TEXT");
      await ensureColumn(db, "pending_transactions", "account_hint", "account_hint TEXT");
      await db.execAsync(CAPTURE_ACCOUNT_RULES_DDL);
    },
  },
  {
    // Default (payment) line: one allocation per account that transactions
    // linked to the account move. Existing accounts get their first
    // allocation as default.
    version: 25,
    run: async (db) => {
      await ensureColumn(db, "asset_allocations", "is_default", "is_default INTEGER NOT NULL DEFAULT 0");
      await ensureColumn(db, "capture_account_rules", "asset_id", "asset_id INTEGER");
      await db.runAsync(
        `UPDATE asset_allocations SET is_default = 1
         WHERE id IN (
           SELECT (SELECT f.id FROM asset_allocations f WHERE f.asset_id = a.asset_id ORDER BY f.created_at, f.id LIMIT 1)
           FROM asset_allocations a GROUP BY a.asset_id
         )
         AND asset_id NOT IN (SELECT asset_id FROM asset_allocations WHERE is_default = 1)`,
      );
    },
  },
  {
    // Three transaction types: income, expense and transfer (a From line and a
    // To line). The older types become categories, keeping their direction (so
    // applied balances stay right) and how Reports counts them.
    version: 26,
    run: async (db) => {
      await ensureColumn(db, "transactions", "to_allocation_id", "to_allocation_id INTEGER");
      await ensureColumn(db, "transactions", "to_applied_delta", "to_applied_delta REAL");
      await db.execAsync(`
        UPDATE transactions SET type = 'expense', category = 'debt' WHERE type = 'debt_payment';
        UPDATE transactions SET type = 'expense', category = 'zakat' WHERE type = 'zakat_payment';
        UPDATE transactions SET type = 'expense', category = 'investment' WHERE type = 'investment_purchase';
        UPDATE transactions SET type = 'income', category = 'investment' WHERE type = 'investment_sale';
        UPDATE transactions SET type = 'income', category = 'dividend' WHERE type = 'dividend';
        UPDATE transactions SET type = 'income', category = 'interest' WHERE type = 'interest';
      `);
    },
  },
  {
    // Pay now records a transaction from the commitment's account; repeating transactions.
    version: 27,
    run: async (db) => {
      await ensureColumn(db, "liabilities", "pay_from_asset_id", "pay_from_asset_id INTEGER");
      await ensureColumn(db, "transactions", "liability_id", "liability_id INTEGER");
      await ensureColumn(db, "transactions", "recurring_id", "recurring_id INTEGER");
      await db.execAsync(RECURRING_TABLE);
    },
  },
  {
    // Custom order of the account cards on Home (NULL = not placed yet, after the placed ones).
    version: 28,
    run: async (db) => {
      await ensureColumn(db, "assets", "sort_order", "sort_order INTEGER");
      await db.execAsync(`
        UPDATE assets SET sort_order = (
          SELECT COUNT(*) FROM assets b
          WHERE b.created_at < assets.created_at OR (b.created_at = assets.created_at AND b.id < assets.id)
        ) WHERE sort_order IS NULL;
      `);
    },
  },
  {
    // Which captured/recorded transaction a liability payment came from, and what it did to the
    // balance, so a wrong match can be undone exactly (local/liability-matching.ts).
    version: 29,
    run: async (db) => {
      await ensureColumn(db, "liability_payments", "transaction_id", "transaction_id INTEGER");
      await ensureColumn(db, "liability_payments", "balance_applied", "balance_applied REAL");
      await ensureColumn(db, "liability_payments", "closed", "closed INTEGER");
    },
  },
  {
    // Repeats were monthly only; they can now also be daily or weekly (existing ones stay monthly).
    version: 30,
    run: (db) => ensureColumn(db, "recurring_transactions", "frequency", "frequency TEXT NOT NULL DEFAULT 'MONTHLY'"),
  },
  {
    // The category and description a manual link overwrote, so unlinking can put them back.
    version: 31,
    run: (db) => ensureColumn(db, "liability_payments", "previous_fields", "previous_fields TEXT"),
  },
  {
    // Android alerts are only recorded when they belong to one of the user's accounts.
    // Clears the ones recorded earlier with no account (mail apps, apps with no account, others' payments).
    // Kept: anything the user touched (a note), a liability payment it settled, and Apple Pay captures.
    version: 32,
    run: async (db) => {
      const unlinked = `capture_source = 'android_notification' AND allocation_id IS NULL AND to_allocation_id IS NULL
        AND type != 'transfer' AND COALESCE(note, '') = ''
        AND id NOT IN (SELECT transaction_id FROM liability_payments WHERE transaction_id IS NOT NULL)`;
      await db.runAsync(
        `UPDATE pending_transactions SET status = 'ignored', transaction_id = NULL
         WHERE transaction_id IN (SELECT id FROM transactions WHERE ${unlinked})`,
      );
      await db.runAsync(`DELETE FROM transactions WHERE ${unlinked}`);
    },
  },
  {
    // Goals can be filed in freeform folders, grouped in the goals screen like vault documents.
    version: 33,
    run: (db) => ensureColumn(db, "goals", "folder", "folder TEXT NULL"),
  },
  {
    // Offline write outbox (local/sync-outbox.ts): queued creates pushed to the server on reconnect.
    version: 34,
    run: (db) => db.execAsync(SYNC_OUTBOX_DDL),
  },
  {
    // Owning account per queued op (local/sync-outbox.ts stamps user_id at
    // enqueue): an account switch must never flush the previous account's ops
    // into the new account. Rows queued before this column existed keep NULL
    // (legacy — flushed as before, but always deleted by an account prune).
    version: 35,
    run: (db) => ensureColumn(db, "sync_outbox", "user_id", "user_id TEXT NULL"),
  },
  {
    // Device that recorded each transaction (local/device-identity.ts):
    // the server soft-flags a near-duplicate from a different device within
    // the hour. Existing rows keep NULL (recorded before this existed).
    version: 36,
    run: (db) => ensureColumn(db, "transactions", "origin_device_id", "origin_device_id TEXT"),
  },
  {
    // Indexes for the local mirror's common reads (ordered ledgers, account
    // balance lookups, active commitments/reminders/goals). Safe/idempotent;
    // also present in SCHEMA for fresh installs.
    version: 37,
    run: (db) => db.execAsync(MIRROR_INDEXES_DDL),
  },
  {
    // Old edit forms persisted the derived "no monthly payment set" amount
    // (the total balance) as an explicit monthly_payment, freezing it after
    // later edits/payments. A monthly payment larger than the debt left is
    // that bug's signature; clear it (0 = unset) so it follows total_balance.
    version: 38,
    run: (db) =>
      db.execAsync(
        "UPDATE liabilities SET monthly_payment = 0 WHERE total_balance IS NOT NULL AND total_balance > 0 AND monthly_payment > total_balance",
      ),
  },
  {
    // Manual paid/unpaid overrides for the monthly commitment checklist.
    version: 39,
    run: (db) => db.execAsync(COMMITMENT_CHECKLIST_OVERRIDES_DDL),
  },
  {
    // Product rule: a debt's monthly payment can never exceed the balance left.
    // Rows left over from before the cap was computed (or synced from an older
    // server) are re-capped to the remaining balance; commitments (no balance)
    // are untouched.
    version: 40,
    run: (db) =>
      db.execAsync(
        `UPDATE liabilities
           SET monthly_payment = total_balance
         WHERE LOWER(COALESCE(category, '')) <> 'commitment'
           AND total_balance IS NOT NULL
           AND total_balance > 0
           AND monthly_payment > total_balance`,
      ),
  },
];

/** The schema version this build of the app understands — a restored backup newer than this can't be safely opened. */
export const CURRENT_SCHEMA_VERSION = MIGRATIONS.reduce((max, m) => Math.max(max, m.version), 0);

async function migrate(db: SQLite.SQLiteDatabase): Promise<void> {
  const [{ user_version: currentVersion }] = await db.getAllAsync<{ user_version: number }>(
    "PRAGMA user_version",
  );

  for (const migration of MIGRATIONS) {
    if (migration.version <= currentVersion) continue;
    await migration.run(db);
    await db.execAsync(`PRAGMA user_version = ${migration.version}`);
  }
}

/**
 * Opens (and lazily initializes) the on-device database. Safe to call from
 * anywhere — repeated calls share the same connection/init work.
 */
export function getDb(): Promise<SQLite.SQLiteDatabase> {
  if (!dbPromise) {
    dbPromise = SQLite.openDatabaseAsync(DB_NAME).then(async (db) => {
      // expo-sqlite doesn't serialize concurrent async calls on one
      // connection, and leaves SQLite's busy_timeout at its default of 0 —
      // so any two calls that land in the same tick (e.g. the several
      // sync effects mounted together in app/_layout.tsx on cold launch)
      // can collide and abort immediately with "database is locked"
      // instead of one just waiting for the other to finish. This makes
      // SQLite retry internally for up to 5s before giving up.
      await db.execAsync("PRAGMA busy_timeout = 5000;");
      await db.execAsync(SCHEMA);
      await migrate(db);
      return db;
    });
  }
  return dbPromise;
}

/**
 * Flushes WAL-mode writes into the main database file and truncates the WAL,
 * so a plain file copy of the main .db file (no matching -wal/-shm sidecar
 * needed) reflects every committed write — used before creating a backup
 * snapshot.
 *
 * expo-sqlite doesn't serialize concurrent async calls on one connection
 * (see its own docs on `withExclusiveTransactionAsync`) — an unrelated query
 * from one of the app's other startup sync effects (zakat/reminders/nisab/
 * privacy, all mounted alongside this one in app/_layout.tsx) can be
 * in-flight on the same connection at cold launch, and this checkpoint needs
 * exclusive access. There's no `busy_timeout` configured, so that collision
 * fails instantly rather than waiting — retry a few times instead, since the
 * colliding queries are all quick and clear within milliseconds.
 */
export async function checkpointWal(): Promise<void> {
  const db = await getDb();
  const MAX_ATTEMPTS = 5;
  const RETRY_DELAY_MS = 150;

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      await db.execAsync("PRAGMA wal_checkpoint(TRUNCATE);");
      return;
    } catch (err: any) {
      const isLocked = typeof err?.message === "string" && err.message.includes("locked");
      if (!isLocked || attempt === MAX_ATTEMPTS) throw err;
      await new Promise<void>((resolve) => setTimeout(() => resolve(), RETRY_DELAY_MS));
    }
  }
}

/**
 * Closes the current connection and forgets it, so the next `getDb()` call
 * opens a fresh one — needed before a restore overwrites the underlying
 * file out from under an already-open native connection.
 */
export async function closeDb(): Promise<void> {
  if (!dbPromise) return;
  const db = await dbPromise;
  dbPromise = null;
  await db.closeAsync();
}
