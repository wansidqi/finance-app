/**
 * Schema drift: the phone's SQLite tables (after every migration has run, loaded from
 * nitroui/src/local/db.ts — the ported Expo device schema) and the server's MySQL tables
 * (src/shared/schema.ts) must stay in step, because the import and the export move rows
 * between them as they are. A table or column added on one side only fails here until it
 * is added to the other side, or listed below with the reason it is allowed to differ.
 */
import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, test } from "vitest";

// "nitro-sqlite" is aliased to test/shared/nitro-sqlite-stub.ts (see vitest.config.ts): an
// in-memory node:sqlite, so nitroui/src/local/db.ts runs its real schema and migrations here.

import { getDb } from "../../../nitroui/src/local/db";
import { allTables } from "../../src/shared/schema";

// The app's import list lives in a React Native module; read the names from its source.
const importSource = readFileSync(new URL("../../../nitroui/src/services/server-import.ts", import.meta.url), "utf8");
const IMPORT_TABLES = [...importSource.slice(importSource.indexOf("export const IMPORT_TABLES"), importSource.indexOf("export const IMPORT_SINGLETONS")).matchAll(/name: "(\w+)"/g)].map((m) => m[1]);
const IMPORT_SINGLETONS = [...(/IMPORT_SINGLETONS = \[([^\]]*)\]/.exec(importSource)?.[1] ?? "").matchAll(/"(\w+)"/g)].map((m) => m[1]);

/** Tables that exist only on the phone, on purpose (caches and device settings that never go to the server). */
const DEVICE_ONLY: Record<string, string> = {
  nisab_cache: "BNM gold/silver price cache",
  nisab_rates_cache: "per-state nisab cache fetched from the server",
  nisab_state_sync_state: "when the nisab sync last ran on this phone",
  hijri_cache: "Hijri date cache",
  user_location: "saved GPS state",
  transactions_new: "temporary table used inside a migration",
  server_import_state: "which server this phone moved its data to, and when",
  sync_outbox: "queued offline writes waiting to push to the server",
  commitment_checklist_overrides: "manual paid/unpaid overrides for the monthly commitment checklist, local to this phone",
};

/** Tables that exist only on the server, on purpose. */
const SERVER_ONLY: Record<string, string> = {
  users: "accounts",
  auth_sessions: "sign-in sessions",
  auth_login_codes: "email sign-in codes",
  auth_failures: "sign-in throttle",
  nisab_meta: "server nisab refresh bookkeeping",
  import_map: "device id -> server id map kept by the import",
  data_seed_state: "activation latch per account",
  sync_dedup: "client uuid -> server row id for offline write retries",
};

/** Same name, different purpose or shape on purpose: not compared column by column. */
const DIFFERENT_ON_PURPOSE: Record<string, string> = {
  nisab_state_rates: "phone: local cache of the server's rates; server: the rates themselves (global reference data)",
};

/** Columns the server adds or the phone keeps, per table, on purpose. */
const SERVER_ONLY_COLUMNS: Record<string, string[]> = {
  // File bytes live in object storage on the server; the phone mirrors them as BLOBs.
  receipt_attachments: ["storage_key"],
  vault_documents: ["storage_key"],
  ui_settings: ["state_key", "tz_offset_minutes"],
};
const DEVICE_ONLY_COLUMNS: Record<string, string[]> = {
  lhdn_sync_state: ["id"], // the phone keeps one row with id = 1; the server keeps one row per user (user_id)
};

/**
 * created_at / updated_at are audit columns the server fills in itself (NOT NULL with a default).
 * The phone may not have them at all, or may allow NULL, and the import never needs to send them.
 */
const SERVER_AUDIT_COLUMNS = ["created_at", "updated_at"];

type Class = "int" | "real" | "text" | "time" | "blob";
const sqliteClass = (t: string): Class => {
  const u = t.toUpperCase();
  if (u.startsWith("INT")) return "int";
  if (u.startsWith("REAL")) return "real";
  if (u.startsWith("BLOB")) return "blob";
  return "text"; // TEXT, and datetime stored as text
};
const mysqlClass = (t: string): Class => {
  const u = t.toUpperCase();
  if (u.startsWith("INT") || u.startsWith("TINYINT") || u.startsWith("BIGINT") || u.startsWith("SMALLINT")) return "int";
  if (u.startsWith("DOUBLE") || u.startsWith("DECIMAL") || u.startsWith("FLOAT")) return "real";
  if (u.endsWith("BLOB")) return "blob";
  if (u.startsWith("DATETIME") || u.startsWith("TIMESTAMP")) return "time";
  return "text";
};

/** Columns of a MySQL CREATE TABLE: name, type word and whether it is NOT NULL. */
function mysqlColumns(ddl: string): { name: string; type: string; notNull: boolean; hasDefault: boolean }[] {
  const body = ddl.slice(ddl.indexOf("(") + 1, ddl.lastIndexOf(")"));
  const out: { name: string; type: string; notNull: boolean; hasDefault: boolean }[] = [];
  for (const raw of body.split(/,\s*\n/)) {
    const line = raw.trim();
    if (!line || /^(PRIMARY|UNIQUE|KEY|INDEX|CONSTRAINT)\b/i.test(line)) continue;
    const m = /^`?(\w+)`?\s+([A-Za-z]+)/.exec(line);
    if (!m) continue;
    out.push({ name: m[1], type: m[2], notNull: /\bNOT NULL\b/i.test(line) || /PRIMARY KEY/i.test(line), hasDefault: /\bDEFAULT\b/i.test(line) });
  }
  return out;
}

describe("phone and server schemas stay in step", () => {
  let deviceTables: Record<string, { name: string; type: string; notnull: number; pk: number }[]>;

  beforeAll(async () => {
    const db = await getDb();
    const names = (await db.getAllAsync<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")).map((r) => r.name);
    deviceTables = {};
    for (const n of names) deviceTables[n] = await db.getAllAsync(`PRAGMA table_info(${n})`);
  });

  const server = () => Object.fromEntries(allTables.map((t) => [t.name, t]));

  test("every table is on both sides, or listed as on one side on purpose", () => {
    const dev = Object.keys(deviceTables);
    const srv = Object.keys(server());
    const unexpectedDevice = dev.filter((n) => !srv.includes(n) && !(n in DEVICE_ONLY) && n !== "schema_version" && n !== "meta");
    const unexpectedServer = srv.filter((n) => !dev.includes(n) && !(n in SERVER_ONLY));
    expect({ unexpectedDevice, unexpectedServer }).toEqual({ unexpectedDevice: [], unexpectedServer: [] });
    // The lists must not rot: a table named there must still exist.
    for (const n of Object.keys(DEVICE_ONLY)) if (n !== "transactions_new") expect(dev).toContain(n);
    for (const n of Object.keys(SERVER_ONLY)) expect(srv).toContain(n);
  });

  test("shared tables have the same columns, the same kind of type and the same NOT NULL", () => {
    const problems: string[] = [];
    for (const t of allTables) {
      const dev = deviceTables[t.name];
      if (!dev || t.name in DIFFERENT_ON_PURPOSE || t.name in SERVER_ONLY) continue;
      const srvCols = mysqlColumns(t.ddl).filter((c) => c.name !== "user_id");
      const devCols = dev.filter((c) => c.name !== "user_id");
      const srvOnly = SERVER_ONLY_COLUMNS[t.name] ?? [];
      const devOnly = DEVICE_ONLY_COLUMNS[t.name] ?? [];
      for (const c of devCols) {
        if (devOnly.includes(c.name)) continue;
        const s = srvCols.find((x) => x.name === c.name);
        if (!s) {
          problems.push(`${t.name}.${c.name}: on the phone, missing on the server`);
          continue;
        }
        const a = sqliteClass(c.type);
        const b = mysqlClass(s.type);
        // A phone TEXT column may be a datetime on the server (ISO strings are converted at the edge).
        const same = a === b || (a === "text" && b === "time");
        if (!same) problems.push(`${t.name}.${c.name}: phone ${c.type}, server ${s.type}`);
        const audit = SERVER_AUDIT_COLUMNS.includes(c.name) && s.hasDefault;
        if (!audit && c.pk === 0 && !!c.notnull !== s.notNull) problems.push(`${t.name}.${c.name}: NOT NULL is ${!!c.notnull} on the phone, ${s.notNull} on the server`);
      }
      for (const s of srvCols) {
        if (srvOnly.includes(s.name) || (SERVER_AUDIT_COLUMNS.includes(s.name) && s.hasDefault)) continue;
        if (!devCols.some((c) => c.name === s.name)) problems.push(`${t.name}.${s.name}: on the server, missing on the phone`);
      }
    }
    expect(problems).toEqual([]);
  });

  test("the server's column list (used to validate bodies) matches its own CREATE TABLE", () => {
    const problems: string[] = [];
    for (const t of allTables) {
      if (t.columns.length === 0) continue; // hand-written tables (auth, nisab, import map) have no column list
      const ddl = mysqlColumns(t.ddl).map((c) => c.name).filter((n) => n !== "id" && n !== "user_id").sort();
      const cols = t.columns.map((c) => c.name).filter((n) => n !== "id" && n !== "user_id").sort();
      const noMeta = ddl.filter((n) => !cols.includes(n));
      const noDdl = cols.filter((n) => !ddl.includes(n));
      if (noMeta.length || noDdl.length) problems.push(`${t.name}: only in CREATE TABLE [${noMeta}], only in column list [${noDdl}]`);
    }
    expect(problems).toEqual([]);
  });

  test("the app's import list covers every shared data table the server imports", () => {
    const imported = [...IMPORT_TABLES, ...IMPORT_SINGLETONS];
    const shared = allTables.map((t) => t.name).filter((n) => n in deviceTables && !(n in DIFFERENT_ON_PURPOSE));
    // Tables deliberately not moved: caches and bookkeeping that are rebuilt on the other side.
    const NOT_IMPORTED: Record<string, string> = {
      lhdn_sync_state: "relief amounts are re-checked on the server",
    };
    const missing = shared.filter((n) => !imported.includes(n) && !(n in NOT_IMPORTED));
    expect(missing).toEqual([]);
    for (const n of imported) expect(deviceTables[n]).toBeDefined();
  });
});
