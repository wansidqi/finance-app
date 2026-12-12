import * as Crypto from "@/platform/crypto";
import { getDb } from "./db";

/**
 * The id this install uses when it sends its data to the server (one per device, stable
 * so a repeat import is recognised and adds nothing). Kept inside the database — not in
 * secure storage — so a backup restored onto a new phone keeps it and cannot be imported twice.
 */
export async function getImportSourceId(): Promise<string> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ source_id: string }>("SELECT source_id FROM server_import_state WHERE id = 1");
  if (row?.source_id) return row.source_id;
  const id = Crypto.randomUUID();
  await db.runAsync("INSERT OR IGNORE INTO server_import_state (id, source_id) VALUES (1, ?)", id);
  const saved = await db.getFirstAsync<{ source_id: string }>("SELECT source_id FROM server_import_state WHERE id = 1");
  return saved?.source_id ?? id;
}

export async function getLastImportAt(): Promise<string | null> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ last_import_at: string | null }>("SELECT last_import_at FROM server_import_state WHERE id = 1");
  return row?.last_import_at ?? null;
}

export async function markImported(): Promise<void> {
  const id = await getImportSourceId();
  const db = await getDb();
  await db.runAsync("UPDATE server_import_state SET last_import_at = ? WHERE id = 1 AND source_id = ?", new Date().toISOString(), id);
}
