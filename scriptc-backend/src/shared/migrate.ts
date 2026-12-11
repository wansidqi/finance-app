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
  // POST /import/activate records a seeded account with no source device (NULL source_id).
  await ensureNullableColumn("data_seed_state", "source_id", "VARCHAR(64) NULL");
}

/** Adds a column to an existing table when an older CREATE TABLE left it out. */
async function ensureColumn(table: string, column: string, ddl: string): Promise<void> {
  const rows = (await query(
    "SELECT 1 FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = ? AND column_name = ? LIMIT 1",
    [table, column],
  )) as unknown[];
  if (rows.length === 0) await query("ALTER TABLE `" + table + "` ADD COLUMN " + ddl);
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
