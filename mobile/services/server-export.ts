import { getServerUrl } from "@/local/data-source";
import { clearServerSession, getServerSession } from "@/local/server-session";
import { getDb } from "@/local/db";
import * as Crypto from "expo-crypto";
import { base64ToBytes } from "./base64";
import { IMPORT_TABLES } from "./server-import";

/**
 * Copies the data server's data onto this phone (GET /api/export), replacing what is here.
 *
 * Rule: REPLACE, not merge. The server's rows become this phone's rows, with the server's ids
 * (every reference in the export already points at a server id, so links stay intact). Before
 * anything is deleted the caller's safety snapshot runs, and the delete and insert happen in one
 * transaction, so a failure leaves this phone exactly as it was.
 *
 * Replaced: the user data tables the import moves (accounts, transactions, liabilities, goals,
 * reminders, receipts, documents, zakat, tax relief, capture rules and alerts...).
 * Kept as they are on this phone: appearance, backup and reminder-alert settings, Drive backup
 * history, and the caches (Hijri, nisab, saved location). They are device state, not user data.
 */

/** Tables that are replaced, parents first (same order the import uses). Device-only state is not in it. */
export const REPLACED_TABLES = IMPORT_TABLES.filter((t) => t.name !== "backup_metadata");

const REQUEST_TIMEOUT_MS = 120_000;

export interface ServerCopyProgress {
  step: "download" | "snapshot" | "write";
  table?: string;
}

export interface ServerCopyReport {
  /** Rows now on this phone, per table. */
  tables: Record<string, number>;
  /** Rows this phone had before, per table (what was replaced). */
  replaced: Record<string, number>;
}

type Rows = Record<string, unknown>[];

async function get(path: string): Promise<{ tables: Record<string, Rows> }> {
  const base = await getServerUrl();
  if (!base) throw new Error("No data server address is set. Enter your computer's IP address first.");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  const session = getServerSession();
  let resp: Response;
  try {
    resp = await fetch(`${base.replace(/\/+$/, "")}${path}`, {
      signal: controller.signal,
      headers: session ? { authorization: `Bearer ${session.token}` } : undefined,
    });
  } catch (err: any) {
    throw new Error(err?.name === "AbortError" ? "The server took too long to answer." : "Could not reach the server.");
  } finally {
    clearTimeout(timer);
  }
  if (!resp.ok) {
    let msg = `The server answered ${resp.status}.`;
    try {
      const j = (await resp.json()) as { error?: string };
      if (j?.error) msg = j.error;
    } catch {
      // keep the status message
    }
    // Drop the session only if it is still the one that was sent: a sign-in may
    // have replaced it while this request was out (same guard as server-api.ts).
    if (resp.status === 401 && session && getServerSession()?.token === session.token) await clearServerSession();
    throw new Error(msg);
  }
  const json = (await resp.json()) as { tables?: Record<string, Rows> };
  if (!json || typeof json.tables !== "object" || json.tables === null) throw new Error("The server sent an unexpected answer.");
  return { tables: json.tables };
}

/** Downloads everything that would be copied. Files come one table per request (they are large). */
export async function downloadServerData(onProgress?: (p: ServerCopyProgress) => void): Promise<Record<string, Rows>> {
  const plain = REPLACED_TABLES.filter((t) => !t.blob).map((t) => t.name);
  const out: Record<string, Rows> = {};
  onProgress?.({ step: "download" });
  Object.assign(out, (await get(`/api/export?tables=${plain.join(",")}`)).tables);
  for (const t of REPLACED_TABLES.filter((x) => x.blob)) {
    onProgress?.({ step: "download", table: t.name });
    Object.assign(out, (await get(`/api/export?tables=${t.name}`)).tables);
  }
  for (const t of REPLACED_TABLES) {
    if (!Array.isArray(out[t.name])) throw new Error(`The server did not send ${t.name}.`);
  }
  return out;
}

const SERVER_STAMP = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}:\d{2})(?:\.\d{1,3})?Z$/;

/** The server sends ISO stamps; created_at/updated_at on this phone use SQLite's "YYYY-MM-DD HH:MM:SS". */
function toDeviceValue(column: string, value: unknown): unknown {
  if ((column === "created_at" || column === "updated_at") && typeof value === "string") {
    const m = SERVER_STAMP.exec(value);
    if (m) return `${m[1]} ${m[2]}`;
  }
  return value;
}

/** Server rows -> values for this phone's columns (only columns that exist here; files as bytes). */
function toDeviceRow(row: Record<string, unknown>, columns: string[]): { names: string[]; values: unknown[] } {
  const names: string[] = [];
  const values: unknown[] = [];
  for (const name of columns) {
    if (row[name] === undefined) continue;
    const v = row[name];
    names.push(name);
    values.push(name === "data" && typeof v === "string" ? base64ToBytes(v) : toDeviceValue(name, v));
  }
  return { names, values };
}

function countRows(data: Record<string, Rows>): number {
  let n = 0;
  for (const t of REPLACED_TABLES) if (!t.blob) n += data[t.name].length;
  return n;
}

/**
 * Replaces this phone's data with the server's.
 * `snapshot` must make a restorable copy of this phone's database (it runs after the download
 * succeeded and before anything is deleted). Throws without changing anything if the server has
 * no data, so an empty server can never wipe the phone.
 */
export async function copyServerDataToDevice(
  snapshot: () => Promise<void>,
  onProgress?: (p: ServerCopyProgress) => void,
): Promise<ServerCopyReport> {
  const data = await downloadServerData(onProgress);
  if (countRows(data) === 0) {
    throw new Error("The server has no data for this phone yet. Move this phone's data to the server first; nothing was changed.");
  }

  onProgress?.({ step: "snapshot" });
  await snapshot();

  const db = await getDb();
  const report: ServerCopyReport = { tables: {}, replaced: {} };
  await db.withExclusiveTransactionAsync(async (txn) => {
    // Children first, so nothing is deleted from under a row that still points at it.
    for (const t of [...REPLACED_TABLES].reverse()) {
      const before = await txn.getFirstAsync<{ n: number }>(`SELECT COUNT(*) AS n FROM ${t.name}`);
      report.replaced[t.name] = before?.n ?? 0;
      await txn.runAsync(`DELETE FROM ${t.name}`);
    }
    for (const t of REPLACED_TABLES) {
      onProgress?.({ step: "write", table: t.name });
      const info = await txn.getAllAsync<{ name: string }>(`PRAGMA table_info(${t.name})`);
      const columns = info.map((c) => c.name);
      for (const row of data[t.name]) {
        const { names, values } = toDeviceRow(row, columns);
        await txn.runAsync(
          `INSERT INTO ${t.name} (${names.join(", ")}) VALUES (${names.map(() => "?").join(", ")})`,
          ...(values as any[]),
        );
      }
      report.tables[t.name] = data[t.name].length;
    }
    // Ids on this phone are now the server's ids. Sending this phone's data to the server again
    // under the old device id would match rows by the wrong ids, so this install becomes a new
    // device in the server's eyes (a later "move data" would add copies, not skip silently).
    await txn.runAsync("UPDATE server_import_state SET source_id = ?, last_import_at = NULL WHERE id = 1", Crypto.randomUUID());
  });
  return report;
}
