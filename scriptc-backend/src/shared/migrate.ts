import { query } from "./db";
import { allTables } from "./schema";

/** Additive only: CREATE TABLE IF NOT EXISTS for every table. Replaces drizzle-kit. */
export async function runMigrations(): Promise<void> {
  for (const t of allTables) {
    await query(t.ddl);
  }
}
