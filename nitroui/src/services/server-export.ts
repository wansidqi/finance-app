import { getServerUrl, SUPPORTED_API_VERSION } from "@/local/data-source";
import { clearServerSession, getServerSession } from "@/local/server-session";
import { getDb } from "@/local/db";
import { clearMirrorStamp, getLastMirrorAt, getMirrorUserId, noteRemoteSuccess, writeMirrorStamp } from "@/local/remote/offline";
import { flushSyncOutbox, pendingOutboxCount } from "@/local/sync-outbox";
import { cacheSeeded, getCachedSeeded } from "@/local/seed-state-cache";
import * as Crypto from "@/platform/crypto";
import { base64ToBytes } from "./base64";
import { IMPORT_TABLES, activateAccount, getSeedState } from "./server-import";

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

export type ReplacedTable = (typeof REPLACED_TABLES)[number];

/**
 * Tables kept fresh as the offline mirror. Only the capture log stays out: it
 * lives on the server (its dedup log), and unsent alerts wait in the native
 * queue, not in this table. Capture rules mirror like any other server-owned
 * table, so offline pickers/rules reads stay correct.
 */
export const MIRROR_TABLES = REPLACED_TABLES.filter((t) => t.name !== "pending_transactions");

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
      headers: { ...(session ? { authorization: `Bearer ${session.token}` } : {}), "x-api-version": String(SUPPORTED_API_VERSION) },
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

/**
 * Downloads everything that would be copied. Files come one table per request (they are large).
 * includeBlobs=false asks for metadata only on blob tables (blobs=0), so the periodic mirror
 * refresh never re-downloads and base64-decodes every receipt/vault file.
 */
export async function downloadServerData(
  onProgress?: (p: ServerCopyProgress) => void,
  tables: ReplacedTable[] = REPLACED_TABLES,
  opts?: { includeBlobs?: boolean },
): Promise<Record<string, Rows>> {
  const includeBlobs = opts?.includeBlobs !== false;
  const plain = tables.filter((t) => !t.blob).map((t) => t.name);
  const out: Record<string, Rows> = {};
  onProgress?.({ step: "download" });
  Object.assign(out, (await get(`/api/export?tables=${plain.join(",")}`)).tables);
  for (const t of tables.filter((x) => x.blob)) {
    onProgress?.({ step: "download", table: t.name });
    Object.assign(out, (await get(`/api/export?tables=${t.name}${includeBlobs ? "" : "&blobs=0"}`)).tables);
  }
  for (const t of tables) {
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

/** Keep every batched INSERT comfortably under SQLite's bind-variable limit (999 on old builds). */
const MAX_BIND_PARAMS = 500;

interface RowPlan {
  signature: string;
  names: string[];
  values: unknown[];
  conflict: string;
}

/** Plans one INSERT row (and its conflict clause) for a plain table. */
function planPlainRow(row: Record<string, unknown>, columns: string[]): RowPlan {
  const { names, values } = toDeviceRow(row, columns);
  return { signature: names.join("\u0001"), names, values, conflict: "" };
}

/** Plans one INSERT row for a metadata-only blob refresh (see copyServerDataToDevice). */
function planMetadataBlobRow(row: Record<string, unknown>, columns: string[]): RowPlan {
  const { names, values } = toDeviceRow(row, columns);
  // New rows get an empty placeholder; existing rows keep their data column via
  // the conflict-clause update (which excludes `data`). If an older server ignored
  // blobs=0 and sent bytes anyway, update `data` normally.
  const serverSentData = names.indexOf("data") >= 0;
  if (columns.indexOf("data") >= 0 && !serverSentData) {
    names.push("data");
    values.push(new Uint8Array(0));
  }
  const updateCols = names.filter((name) => name !== "data" || serverSentData);
  const conflict = updateCols.length > 0
    ? ` ON CONFLICT(id) DO UPDATE SET ${updateCols.map((name) => `${name} = excluded.${name}`).join(", ")}`
    : " ON CONFLICT(id) DO NOTHING";
  return { signature: `${names.join("\u0001")}\u0002${conflict}`, names, values, conflict };
}

/**
 * Inserts rows in multi-row INSERT statements, grouping consecutive rows with the
 * same column signature + conflict clause so each statement has one column list.
 * Rows with no columns or more columns than the parameter budget fall back to
 * single-row statements, matching the old one-row-at-a-time SQL.
 */
async function insertRowsBatched(
  txn: { runAsync: (sql: string, ...params: any[]) => Promise<unknown> },
  table: string,
  rows: Rows,
  planRow: (row: Record<string, unknown>) => RowPlan,
): Promise<void> {
  let batch: { signature: string; names: string[]; conflict: string; rows: unknown[][]; maxRows: number } | null = null;

  const flush = async () => {
    if (!batch || batch.rows.length === 0) return;
    const placeholder = `(${batch.names.map(() => "?").join(", ")})`;
    const sql =
      `INSERT INTO ${table} (${batch.names.join(", ")}) VALUES ${batch.rows.map(() => placeholder).join(", ")}${batch.conflict}`;
    const params: unknown[] = [];
    for (const row of batch.rows) {
      for (const v of row) params.push(v);
    }
    await txn.runAsync(sql, ...(params as any[]));
    batch = null;
  };

  for (const row of rows) {
    const plan = planRow(row);
    const width = Math.max(1, plan.names.length);
    const maxRows = Math.max(1, Math.floor(MAX_BIND_PARAMS / width));
    if (batch && batch.signature === plan.signature && batch.rows.length < batch.maxRows) {
      batch.rows.push(plan.values);
    } else {
      await flush();
      batch = { signature: plan.signature, names: plan.names, conflict: plan.conflict, rows: [plan.values], maxRows };
    }
  }
  await flush();
}

function countRows(data: Record<string, Rows>, tables: ReplacedTable[]): number {
  let n = 0;
  for (const t of tables) if (!t.blob) n += data[t.name].length;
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
  opts?: { tables?: ReplacedTable[]; rotateSourceId?: boolean; includeBlobs?: boolean },
): Promise<ServerCopyReport> {
  const tables = opts?.tables ?? REPLACED_TABLES;
  const metadataOnly = opts?.includeBlobs === false;
  const data = await downloadServerData(onProgress, tables, { includeBlobs: !metadataOnly });
  if (countRows(data, tables) === 0) {
    throw new Error("The server has no data for this phone yet. Move this phone's data to the server first; nothing was changed.");
  }

  onProgress?.({ step: "snapshot" });
  await snapshot();

  const db = await getDb();
  const report: ServerCopyReport = { tables: {}, replaced: {} };
  await db.withExclusiveTransactionAsync(async (txn) => {
    // Children first, so nothing is deleted from under a row that still points at it.
    for (const t of [...tables].reverse()) {
      const before = await txn.getFirstAsync<{ n: number }>(`SELECT COUNT(*) AS n FROM ${t.name}`);
      report.replaced[t.name] = before?.n ?? 0;
      if (metadataOnly && t.blob) {
        // Metadata-only blob refresh: delete only rows the server no longer has, then upsert
        // the rest below WITHOUT touching `data`, so existing file bytes are never re-read,
        // re-encoded or rewritten into SQLite.
        const ids = data[t.name]
          .map((r) => Number(r.id))
          .filter((id) => Number.isFinite(id));
        if (ids.length === 0) await txn.runAsync(`DELETE FROM ${t.name}`);
        else await txn.runAsync(`DELETE FROM ${t.name} WHERE id NOT IN (${ids.map(() => "?").join(", ")})`, ...ids);
      } else {
        await txn.runAsync(`DELETE FROM ${t.name}`);
      }
    }
    for (const t of tables) {
      onProgress?.({ step: "write", table: t.name });
      const info = await txn.getAllAsync<{ name: string }>(`PRAGMA table_info(${t.name})`);
      const columns = info.map((c) => c.name);
      const rows = data[t.name];
      if (rows.length > 0) {
        const planRow = metadataOnly && t.blob
          ? (row: Record<string, unknown>) => planMetadataBlobRow(row, columns)
          : (row: Record<string, unknown>) => planPlainRow(row, columns);
        await insertRowsBatched(txn, t.name, rows, planRow);
      }
      report.tables[t.name] = data[t.name].length;
    }
    // Ids on this phone are now the server's ids. Sending this phone's data to the server again
    // under the old device id would match rows by the wrong ids, so this install becomes a new
    // device in the server's eyes (a later "move data" would add copies, not skip silently).
    // Mirror refreshes skip this: the upload-missing-files recovery keeps its source id.
    if (opts?.rotateSourceId !== false) {
      await txn.runAsync("UPDATE server_import_state SET source_id = ?, last_import_at = NULL WHERE id = 1", Crypto.randomUUID());
    }
  });
  await writeMirrorStamp(new Date().toISOString());
  return report;
}

/**
 * Wipes this phone's local copy of a user's data, in one transaction:
 * every REPLACED_TABLES table (parents/children order like the replace
 * pull), the import source (server_import_state), and pending outbox rows —
 * then forgets the seeded flag and the mirror stamp. Device-only state is
 * kept: ui_settings, backup_settings/reminder settings, the caches,
 * backup_metadata (Drive history) and the filesystem snapshots.
 *
 * Outbox rows: only rows stamped with `exceptUserId` survive. Every other
 * row is deleted — including legacy NULL-stamped rows, at every call. NULL
 * means "owner unknown" (queued before stamping existed, or signed out), so
 * it is never excepted: letting such a row flush later could write into
 * whichever account is signed in then. Callers:
 * - account switch passes the NEW account's id (keeps only its queued ops,
 *   drops the previous account's and all legacy rows);
 * - sign-out passes null (no account is excepted; the caller only prunes
 *   when its pending count is already zero, so nothing unsent is lost).
 */
export async function pruneLocalUserData(exceptUserId: string | null): Promise<void> {
  const db = await getDb();
  await db.withExclusiveTransactionAsync(async (txn) => {
    // Children first, so nothing is deleted from under a row that still points at it.
    for (const t of [...REPLACED_TABLES].reverse()) {
      await txn.runAsync(`DELETE FROM ${t.name}`);
    }
    if (exceptUserId) {
      await txn.runAsync("DELETE FROM sync_outbox WHERE user_id IS NULL OR user_id != ?", exceptUserId);
    } else {
      await txn.runAsync("DELETE FROM sync_outbox");
    }
    await txn.runAsync("DELETE FROM server_import_state");
  });
  await cacheSeeded(false);
  // Without this the next mirror refresh would read the previous account's
  // pull time as fresh (15-min TTL) and skip pulling the new account's data.
  await clearMirrorStamp();
}

/** True when this phone holds no local user data (assets/transactions/liabilities all empty). Errors count as non-empty, so a legacy install is never auto-activated (and locked out of its seed path) on a failed count. */
async function localUserDataIsEmpty(): Promise<boolean> {
  try {
    const db = await getDb();
    const row = await db.getFirstAsync<{ n: number }>(
      "SELECT (SELECT COUNT(*) FROM assets) + (SELECT COUNT(*) FROM transactions) + (SELECT COUNT(*) FROM liabilities) AS n",
    );
    return (row?.n ?? 0) === 0;
  } catch {
    return false;
  }
}

/**
 * Is this signed-in account activated (seeded) so the mirror may be pulled?
 * The app is server-first always — there is no mode to switch into; this only
 * decides whether the (seeded) server data may replace the local mirror.
 *
 * - Account switch first: if the mirror on this phone was pulled for a
 *   different account than the current session, the previous account's local
 *   data is pruned (pruneLocalUserData) — this runs even when the new account
 *   is unseeded, so no screen (or offline fallback read) can show the previous
 *   account's data. The mirror-sync kick awaits this before refreshing.
 * - No session -> false.
 * - Cached seeded === true -> true (offline shortcut: a seeded install stays
 *   activated even when the server is unreachable, so mirror refresh can
 *   proceed offline).
 * - Seeded on the server -> cache it and return true.
 * - Not seeded but this phone has NO local user data: a newcomer has nothing
 *   to seed — activate the account (flips the seed latch server-side), cache
 *   true, return true; the empty server is simply mirrored (its empty pull is
 *   refused by copyServerDataToDevice's guard and swallowed by
 *   refreshServerMirror). Unseeded installs WITH local data return false so
 *   their data remains reachable for the guided one-time seed via Backup.
 * Activation failure (offline) returns false and is retried on the next kick;
 * this never throws.
 */
export async function ensureAccountActivated(): Promise<boolean> {
  const session = getServerSession();
  if (session) {
    const mirrorUserId = await getMirrorUserId().catch(() => null);
    if (mirrorUserId && mirrorUserId !== session.userId) {
      try {
        await pruneLocalUserData(session.userId);
      } catch {
        // Fail closed: never pull over the previous account's data;
        // the next kick retries the prune.
        return false;
      }
    }
  }
  if (!session) return false;
  // Last-known flag from this phone: a seeded install stays activated even offline.
  if ((await getCachedSeeded().catch(() => null)) === true) {
    return true;
  }
  const seed = await getSeedState().catch(() => null);
  if (!seed) return false;
  await cacheSeeded(seed.seeded);
  if (seed.seeded) {
    return true;
  }
  // Not seeded: only a newcomer with nothing local to seed auto-activates.
  if (!(await localUserDataIsEmpty())) return false;
  const activated = await activateAccount().catch(() => null);
  if (!activated?.seeded) return false;
  await cacheSeeded(true);
  return true;
}

export const MIRROR_REFRESH_TTL_MS = 15 * 60 * 1000;

let mirrorInFlight = false;

/**
 * Keeps this phone's SQLite mirror fresh while online (signed in, after the
 * one-time seed). Runs the exact-replace pull over MIRROR_TABLES only — capture
 * tables stay device-local — with no safety snapshot, because the mirror is
 * regenerable from the server at any time and the replace is transactional.
 * Best-effort: any failure (offline, signed out, empty server) just leaves the
 * previous mirror in place. Returns whether a refresh happened.
 */
export async function refreshServerMirror(): Promise<boolean> {
  if (mirrorInFlight || !getServerSession()) return false;
  mirrorInFlight = true;
  try {
    const seed = await getSeedState().catch(() => null);
    if (!seed) return false;
    if (!seed.seeded) {
      // Not seeded yet: only a phone with no local user data may activate
      // (newcomer) and proceed as seeded; with local data the one-time seed
      // via Backup owns the promotion, so leave the mirror alone.
      if (!(await localUserDataIsEmpty())) return false;
      const activated = await activateAccount().catch(() => null);
      if (!activated?.seeded) return false;
      await cacheSeeded(true);
    }
    // Queued offline writes push first: replacing the mirror while ops are pending
    // would wipe their optimistic local rows. Dead-lettered (failed) ops do not block.
    let flushed = 0;
    if ((await pendingOutboxCount().catch(() => 0)) > 0) {
      flushed = await flushSyncOutbox();
      if ((await pendingOutboxCount().catch(() => 1)) > 0) return false;
    }
    const last = await getLastMirrorAt();
    if (last && flushed === 0 && Date.now() - new Date(last).getTime() < MIRROR_REFRESH_TTL_MS) return false;
    await copyServerDataToDevice(async () => {}, undefined, { tables: MIRROR_TABLES, rotateSourceId: false, includeBlobs: false });
    noteRemoteSuccess();
    return true;
  } catch {
    return false;
  } finally {
    mirrorInFlight = false;
  }
}
