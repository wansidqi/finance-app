import { query } from "./db";
import { allTables } from "./schema";

/** CREATE TABLE IF NOT EXISTS for every table, then columns added or loosened later. */
export async function runMigrations(): Promise<void> {
  for (const t of allTables) {
    await query(t.ddl);
  }
  // MySQL 8 has no ADD COLUMN IF NOT EXISTS, so check first.
  await ensureColumn("goals", "folder", "folder VARCHAR(255) NULL");
  await ensureColumn("receipt_attachments", "storage_key", "storage_key VARCHAR(255) NULL");
  await ensureColumn("vault_documents", "storage_key", "storage_key VARCHAR(255) NULL");
  await ensureColumn("ui_settings", "state_key", "state_key VARCHAR(255) NULL");
  await ensureColumn("ui_settings", "tz_offset_minutes", "tz_offset_minutes INT NULL");
  await ensureColumn("transactions", "origin_device_id", "origin_device_id VARCHAR(64) NULL");
  // POST /import/activate records a seeded account with no source device (NULL source_id).
  await ensureNullableColumn("data_seed_state", "source_id", "VARCHAR(64) NULL");
  // Google sign-in: link column + uniqueness for existing DBs (fresh DBs get both from the
  // users DDL), and legacy password accounts no longer require a password hash.
  await ensureColumn("users", "google_sub", "google_sub VARCHAR(255) NULL");
  await ensureUniqueKey("users", "uq_users_google_sub", "google_sub");
  await ensureNullableColumn("users", "password_hash", "VARCHAR(255) NULL");
  // Encrypted-at-rest text columns (shared/crypto-box.ts) expand past VARCHAR(255):
  // widen the pre-existing columns of fresh and already-migrated databases alike.
  await ensureTextColumn("assets", "name", "TEXT NOT NULL");
  await ensureTextColumn("assets", "platform", "TEXT NULL");
  await ensureTextColumn("goals", "name", "TEXT NOT NULL");
  await ensureTextColumn("liabilities", "name", "TEXT NULL");
  // Same one-time repair as the phone's schema v38: an old edit form persisted
  // the derived "no monthly payment set" balance as an explicit monthly_payment.
  // A monthly payment larger than the debt left is its signature; clear it
  // (0 = unset) so the liability follows total_balance again. Recorded in
  // schema_migrations because later paydowns can legitimately leave an
  // explicit monthly payment above the remaining balance.
  await query("CREATE TABLE IF NOT EXISTS schema_migrations (name VARCHAR(128) PRIMARY KEY, applied_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3))");
  await once("liability_monthly_payment_reset", async () => {
    await query(
      "UPDATE liabilities SET monthly_payment = 0 WHERE total_balance IS NOT NULL AND total_balance > 0 AND monthly_payment > total_balance",
    );
  });
}

/** Runs a one-time data fix and records it so later boots do not repeat it. */
async function once(name: string, fn: () => Promise<void>): Promise<void> {
  const rows = (await query("SELECT 1 FROM schema_migrations WHERE name = ? LIMIT 1", [name])) as unknown[];
  if (rows.length > 0) return;
  await fn();
  await query("INSERT IGNORE INTO schema_migrations (name) VALUES (?)", [name]);
}

/** Widens a VARCHAR column to TEXT when an older CREATE TABLE left it narrow. */
async function ensureTextColumn(table: string, column: string, ddl: string): Promise<void> {
  const rows = (await query(
    "SELECT 1 FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = ? AND column_name = ? AND LOWER(data_type) != 'text' LIMIT 1",
    [table, column],
  )) as unknown[];
  if (rows.length > 0) await query("ALTER TABLE `" + table + "` MODIFY COLUMN `" + column + "` " + ddl);
}

/** Adds a column to an existing table when an older CREATE TABLE left it out. */
async function ensureColumn(table: string, column: string, ddl: string): Promise<void> {
  const rows = (await query(
    "SELECT 1 FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = ? AND column_name = ? LIMIT 1",
    [table, column],
  )) as unknown[];
  if (rows.length === 0) {
    try {
      await query("ALTER TABLE `" + table + "` ADD COLUMN " + ddl);
    } catch (err) {
      // A concurrent migration (parallel test workers on one DB) added it first.
      if ((err as { code?: number }).code !== 1060) throw err;
    }
  }
}

/** Adds a named UNIQUE KEY to an existing table when an older CREATE TABLE left it out. */
async function ensureUniqueKey(table: string, index: string, column: string): Promise<void> {
  const rows = (await query(
    "SELECT 1 FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = ? AND index_name = ? LIMIT 1",
    [table, index],
  )) as unknown[];
  if (rows.length === 0) {
    try {
      await query("ALTER TABLE `" + table + "` ADD UNIQUE KEY `" + index + "` (`" + column + "`)");
    } catch (err) {
      // A concurrent migration added the same key first (1061 = duplicate key name).
      if ((err as { code?: number }).code !== 1061) throw err;
    }
  }
}

/** Drops NOT NULL from a column an older CREATE TABLE left required, when it still is. */
async function ensureNullableColumn(table: string, column: string, ddl: string): Promise<void> {
  // The nullable check stays in SQL: this server returns information_schema column
  // labels uppercased, so reading is_nullable back in JS would miss the key.
  const rows = (await query(
    "SELECT 1 FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = ? AND column_name = ? AND is_nullable = 'NO' LIMIT 1",
    [table, column],
  )) as unknown[];
  if (rows.length > 0) await query("ALTER TABLE `" + table + "` MODIFY COLUMN `" + column + "` " + ddl);
}
