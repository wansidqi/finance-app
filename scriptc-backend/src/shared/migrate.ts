import { query } from "./db";
import { allTables } from "./schema";

/** Additive only: CREATE TABLE IF NOT EXISTS for every table, then any column added later. */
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
}

/** Adds a column to an existing table when an older CREATE TABLE left it out. */
async function ensureColumn(table: string, column: string, ddl: string): Promise<void> {
  const rows = (await query(
    "SELECT 1 FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = ? AND column_name = ? LIMIT 1",
    [table, column],
  )) as unknown[];
  if (rows.length === 0) await query("ALTER TABLE `" + table + "` ADD COLUMN " + ddl);
}
