import * as crud from "../../shared/crud";
import type { Row, TableDef } from "../../shared/crud";
import { query, transaction } from "../../shared/db";
import type { Q } from "../../shared/db";
import { HttpError } from "../../shared/errors";
import { base64Size } from "../../shared/blob";
import { readBool, readString } from "../../shared/validate";
import type { Body } from "../../shared/validate";
import { SPECS, SINGLETONS, IGNORED } from "./import.tables";
import { deleteObject, newStorageKey, putObject } from "../../shared/storage";
import { timingSafeEqual } from "node:crypto";
import { config } from "../../shared/config";
import { allTables } from "../../shared/schema";
import type { Spec } from "./import.tables";

// Moves a device's SQLite data into the server. The app reads each table with expo-sqlite and
// POSTs the rows as JSON (device column names, BLOBs as base64). Ids are remapped: every row
// gets a new server id, and references in later tables are rewritten through import_map.
// Repeating an import (same source_id) skips rows already moved, so it is safe to retry,
// to send tables in several requests (parents first) or to import again later.

const MAX_WARNINGS = 50;

// Thrown to roll the transaction back on a dry run; carries the finished report as JSON.
class DryRunDone {
  json: string;
  constructor(json: string) {
    this.json = json;
  }
}

interface Counts {
  imported: number;
  already_imported: number;
  merged: number;
  skipped: number;
}

interface Run {
  userId: string;
  sourceId: string;
  q: Q;
  /** "table:deviceId" -> server id */
  ids: Map<string, number>;
  warnings: string[];
  warned: number;
}

function warn(run: Run, msg: string): void {
  run.warned++;
  if (run.warnings.length < MAX_WARNINGS) run.warnings.push(msg);
}

function key(table: string, oldId: number): string {
  return table + ":" + oldId;
}

async function remember(run: Run, table: string, oldId: number, newId: number): Promise<void> {
  await run.q("INSERT INTO import_map (user_id, source_id, table_name, old_id, new_id) VALUES (?, ?, ?, ?, ?)", [run.userId, run.sourceId, table, oldId, newId]);
  run.ids.set(key(table, oldId), newId);
}

/** A server row that already holds the same natural key (unique per user), or -1. */
async function findExisting(run: Run, table: string, c: Record<string, unknown>): Promise<number> {
  let sql = "";
  let params: unknown[] = [];
  if (table === "zakat_tracker") {
    sql = "SELECT id FROM zakat_tracker WHERE user_id = ? AND category = ? LIMIT 1";
    params = [run.userId, c.category];
  } else if (table === "tax_relief_caps") {
    sql = "SELECT id FROM tax_relief_caps WHERE user_id = ? AND assessment_year = ? AND category_key = ? LIMIT 1";
    params = [run.userId, c.assessment_year, c.category_key];
  } else if (table === "capture_account_rules") {
    sql = "SELECT id FROM capture_account_rules WHERE user_id = ? AND source_app = ? AND account_hint = ? LIMIT 1";
    params = [run.userId, c.source_app, c.account_hint];
  } else if (table === "goal_sources") {
    sql = "SELECT id FROM goal_sources WHERE user_id = ? AND goal_id = ? AND allocation_id = ? LIMIT 1";
    params = [run.userId, c.goal_id, c.allocation_id];
  } else if (table === "pending_transactions") {
    sql = "SELECT id FROM pending_transactions WHERE user_id = ? AND fingerprint = ? LIMIT 1";
    params = [run.userId, c.fingerprint];
  } else {
    return -1;
  }
  const rows = (await run.q(sql, params)) as Row[];
  return rows.length > 0 ? (rows[0].id as number) : -1;
}

function hasBlob(t: TableDef): boolean {
  for (const c of t.columns) if (c.kind === "blob") return true;
  return false;
}

async function importTable(run: Run, spec: Spec, rows: unknown[]): Promise<Counts> {
  const name = spec.table.name;
  const counts: Counts = { imported: 0, already_imported: 0, merged: 0, skipped: 0 };
  for (let i = 0; i < rows.length; i++) {
    const where = name + "[" + i + "]";
    const raw = rows[i];
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
      warn(run, where + ": not an object");
      counts.skipped++;
      continue;
    }
    const row = raw as Record<string, unknown>;
    const oldId = row.id;
    if (typeof oldId !== "number" || !Number.isInteger(oldId)) {
      warn(run, where + ": missing integer id");
      counts.skipped++;
      continue;
    }
    if (run.ids.has(key(name, oldId))) {
      counts.already_imported++;
      continue;
    }

    // Only writable columns travel; ids and user_id are the server's.
    const copy: Record<string, unknown> = {};
    for (const c of spec.table.columns) {
      if (c.writable && row[c.name] !== undefined) copy[c.name] = row[c.name];
    }

    let skip = "";
    for (const ref of spec.refs) {
      const v = row[ref.col];
      if (v === undefined || v === null) {
        if (ref.required) skip = ref.col + " is empty";
        continue;
      }
      const target = typeof v === "number" ? run.ids.get(key(ref.to, v)) : undefined;
      if (target === undefined) {
        if (ref.required) skip = ref.col + " " + v + " has no matching " + ref.to + " row";
        else {
          copy[ref.col] = null;
          warn(run, where + ": " + ref.col + " " + v + " has no matching " + ref.to + " row, left empty");
        }
      } else {
        copy[ref.col] = target;
      }
    }
    if (skip !== "") {
      warn(run, where + ": skipped, " + skip);
      counts.skipped++;
      continue;
    }

    const existing = await findExisting(run, name, copy);
    if (existing > 0) {
      await remember(run, name, oldId, existing);
      counts.merged++;
      continue;
    }

    let storageKey: string | null = null;
    try {
      if (hasBlob(spec.table)) {
        base64Size("data", copy.data);
        storageKey = newStorageKey(run.userId);
        putObject(storageKey, Buffer.from(copy.data as string, "base64"));
        copy.data = "";
        copy.storage_key = storageKey;
      }
      const newId = await crud.insert(spec.table, run.userId, copy, run.q);
      await remember(run, name, oldId, newId);
      counts.imported++;
    } catch (err: unknown) {
      if (storageKey !== null) deleteObject(storageKey);
      if (err instanceof HttpError) {
        warn(run, where + ": skipped, " + err.message);
        counts.skipped++;
      } else {
        throw err;
      }
    }
  }
  return counts;
}

async function importSingleton(run: Run, t: TableDef, rows: unknown[]): Promise<Counts> {
  const counts: Counts = { imported: 0, already_imported: 0, merged: 0, skipped: 0 };
  if (rows.length === 0) return counts;
  if (run.ids.has(key(t.name, 1))) {
    counts.already_imported++;
    return counts;
  }
  const raw = rows[0];
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    warn(run, t.name + "[0]: not an object");
    counts.skipped++;
    return counts;
  }
  const row = raw as Record<string, unknown>;
  const patch: Record<string, unknown> = {};
  for (const c of t.columns) {
    if (c.writable && row[c.name] !== undefined) patch[c.name] = row[c.name];
  }
  try {
    await run.q("INSERT IGNORE INTO ?? (user_id) VALUES (?)", [t.name, run.userId]);
    const found = (await run.q("SELECT id FROM ?? WHERE user_id = ? LIMIT 1", [t.name, run.userId])) as Row[];
    await crud.update(t, run.userId, found[0].id as number, patch, run.q);
    await remember(run, t.name, 1, found[0].id as number);
    counts.imported++;
  } catch (err: unknown) {
    if (err instanceof HttpError) {
      warn(run, t.name + ": skipped, " + err.message);
      counts.skipped++;
    } else {
      throw err;
    }
  }
  return counts;
}

function tableRows(tables: Record<string, unknown>, name: string): unknown[] | null {
  const v = tables[name];
  if (v === undefined) return null;
  if (!Array.isArray(v)) throw new HttpError(400, "tables." + name + " must be an array of rows");
  return v;
}

// ------------------------------------------------------------ dev resets (dev builds only)

function assertDevEnabled(secretHeader: string | undefined): void {
  // Destructive dev endpoints, enabled only by a shared secret the caller must
  // present in x-dev-reset-secret (constant-time compare). Callers are already
  // authenticated (protect()), so resets only ever touch the caller's own data.
  const expected = config.devResetSecret;
  if (expected === "") {
    throw new HttpError(403, "Dev resets disabled: set DEV_RESET_SECRET on the server to enable them.");
  }
  const given = Buffer.from(secretHeader ?? "", "utf8");
  const want = Buffer.from(expected, "utf8");
  if (given.length !== want.length || !timingSafeEqual(given, want)) {
    throw new HttpError(403, "Invalid dev reset secret.");
  }
}

/** Clears the one-time seed flag so the replace push can be tried again. */
export async function devResetFlag(userId: string, secretHeader: string | undefined): Promise<Row> {
  assertDevEnabled(secretHeader);
  await query("DELETE FROM data_seed_state WHERE user_id = ?", [userId]);
  return { seeded: false };
}

/** Deletes every user-data row for this account (files included), seed flag too. */
export async function devResetAll(userId: string, secretHeader: string | undefined): Promise<Row> {
  assertDevEnabled(secretHeader);
  const keys = (await query(
    "SELECT storage_key FROM receipt_attachments WHERE user_id = ? AND storage_key IS NOT NULL UNION ALL SELECT storage_key FROM vault_documents WHERE user_id = ? AND storage_key IS NOT NULL",
    [userId, userId],
  )) as Row[];
  const counts: Record<string, number> = {};
  await transaction(async (q) => {
    for (const t of allTables) {
      if (t.name === "users" || t.name.indexOf("auth_") === 0 || t.name.indexOf("nisab_") === 0) continue;
      const r = (await q("DELETE FROM ?? WHERE user_id = ?", [t.name, userId])) as { affectedRows: number };
      if (r.affectedRows > 0) counts[t.name] = r.affectedRows;
    }
  });
  for (const k of keys) deleteObject(k.storage_key as string);
  return { deleted: counts, seeded: false };
}

/** Whether this account's data has already been replaced from a phone (one-time seed). */
export async function seedState(userId: string): Promise<Row> {
  const rows = (await query("SELECT source_id, seeded_at FROM data_seed_state WHERE user_id = ? LIMIT 1", [userId])) as Row[];
  if (rows.length === 0) return { seeded: false, source_id: null, seeded_at: null };
  return { seeded: true, source_id: rows[0].source_id, seeded_at: rows[0].seeded_at };
}

/**
 * Flips the seed latch for an account that starts empty on the server (device-mode
 * retirement onboarding): no phone replace ever happened, so there is no source
 * device and source_id stays NULL. Idempotent: an already-seeded account returns
 * its current state unchanged (seeded_at and any source_id are preserved), unlike
 * the one-time replace import below, which refuses a second replace with 409.
 */
export async function activateAccount(userId: string): Promise<Row> {
  const current = await seedState(userId);
  if (current.seeded === true) return current;
  try {
    await query("INSERT INTO data_seed_state (user_id, source_id) VALUES (?, NULL)", [userId]);
  } catch (err) {
    // A concurrent activate won the race for this row (duplicate primary key);
    // fall through and return that row, with its original seeded_at.
    if ((err as { code?: number }).code !== 1062) throw err;
  }
  return seedState(userId);
}

/**
 * body: { source_id, tables: { <device table>: [rows] }, dry_run?, replace? }.
 * dry_run runs everything and rolls it back, so the counts are exact but nothing is kept.
 * replace deletes the user's existing data first (one-time phone -> server seed, guarded by
 * data_seed_state: a second replace from any device is refused with 409).
 */
export async function importData(userId: string, d: Body): Promise<Row> {
  const sourceId = readString(d, "source_id");
  if (sourceId === undefined || sourceId === null || sourceId.trim() === "" || sourceId.length > 64) {
    throw new HttpError(400, "source_id is required (1-64 characters, one per device)");
  }
  const dryRun = readBool(d, "dry_run") === true;
  const replace = readBool(d, "replace") === true;
  if (typeof d.tables !== "object" || d.tables === null || Array.isArray(d.tables)) throw new HttpError(400, "tables must be an object");
  const tables = d.tables as Record<string, unknown>;

  const known: string[] = IGNORED.slice();
  for (const s of SPECS) known.push(s.table.name);
  for (const t of SINGLETONS) known.push(t.name);
  for (const k of Object.keys(tables)) {
    if (known.indexOf(k) < 0) throw new HttpError(400, "unknown table " + k);
  }

  if (replace) {
    let inputRows = 0;
    for (const s of SPECS) inputRows += tableRows(tables, s.table.name)?.length ?? 0;
    for (const t of SINGLETONS) inputRows += tableRows(tables, t.name)?.length ?? 0;
    if (inputRows === 0) throw new HttpError(400, "Refusing to replace the server's data with an empty phone.");
  }

  try {
    const out = (await transaction(async (q) => {
      const run: Run = { userId, sourceId, q, ids: new Map<string, number>(), warnings: [], warned: 0 };
      if (replace) {
        const seeded = (await q("SELECT user_id FROM data_seed_state WHERE user_id = ? FOR UPDATE", [userId])) as Row[];
        if (seeded.length > 0) {
          throw new HttpError(409, "This account's data was already replaced from a phone. The server is now the master copy; copy it down to this phone instead.");
        }
        for (const s of SPECS) await q("DELETE FROM ?? WHERE user_id = ?", [s.table.name, userId]);
        for (const t of SINGLETONS) await q("DELETE FROM ?? WHERE user_id = ?", [t.name, userId]);
        await q("DELETE FROM import_map WHERE user_id = ?", [userId]);
      } else {
        const prior = (await q("SELECT table_name, old_id, new_id FROM import_map WHERE user_id = ? AND source_id = ?", [userId, sourceId])) as Row[];
        for (const p of prior) run.ids.set(key(p.table_name as string, p.old_id as number), p.new_id as number);
      }

      const report: Record<string, Counts> = {};
      for (const spec of SPECS) {
        const rows = tableRows(tables, spec.table.name);
        if (rows !== null) report[spec.table.name] = await importTable(run, spec, rows);
      }
      for (const t of SINGLETONS) {
        const rows = tableRows(tables, t.name);
        if (rows !== null) report[t.name] = await importSingleton(run, t, rows);
      }
      const ignored: string[] = [];
      for (const k of IGNORED) if (tables[k] !== undefined) ignored.push(k);

      if (replace && !dryRun) {
        await q("INSERT INTO data_seed_state (user_id, source_id) VALUES (?, ?)", [userId, sourceId]);
      }
      const result: Row = { dry_run: dryRun, replace, seeded: replace, tables: report, ignored, warnings: run.warnings, warnings_total: run.warned };
      if (dryRun) throw new DryRunDone(JSON.stringify(result));
      return result;
    })) as Row;
    return out;
  } catch (err: unknown) {
    if (err instanceof DryRunDone) return JSON.parse(err.json) as Row;
    throw err;
  }
}
