import { decryptText, encryptText } from "./crypto-box";
import { HttpError } from "./errors";
import { query } from "./db";
import type { Q } from "./db";
import { escapeId } from "./mysql/format";
import { MysqlError } from "./mysql/client";

// Column kinds, as the JSON API sees them:
//   str/text  string          num  finite number        int   integer
//   bool      true/false/0/1  (stored and returned as 0/1, like the device)
//   ts        ISO-8601 UTC string <-> DATETIME(3)
//   blob      base64 string   <-> LONGBLOB (never returned by list)
export type Kind = "str" | "text" | "num" | "int" | "bool" | "ts" | "blob";

export interface Column {
  name: string;
  kind: Kind;
  /** NOT NULL with no default: must be present on create. */
  required: boolean;
  /** NULL is an acceptable value. */
  nullable: boolean;
  /** A client may set it (id, user_id and updated_at are server-managed). */
  writable: boolean;
}

export interface TableDef {
  name: string;
  columns: Column[];
  ddl: string;
  /** One row per user (UNIQUE user_id): read with GET, written with PUT. */
  singleton?: boolean;
  /** Text columns encrypted at rest (shared/crypto-box.ts) when a store key is set. */
  encryptedColumns?: string[];
}

export type Row = Record<string, unknown>;

const TS_RE = /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2}:\d{2})(?:\.(\d{1,3})\d*)?)?(Z|[+-]00:?00)?$/;
const B64_RE = /^[A-Za-z0-9+/]*={0,2}$/;

/** ISO-8601 (UTC) -> 'YYYY-MM-DD HH:MM:SS.mmm'. */
export function isoToDb(v: string): string | null {
  const m = TS_RE.exec(v);
  if (m === null) return null;
  const time = m[2] === undefined ? "00:00:00" : m[2];
  const ms = m[3] === undefined ? "000" : (m[3] + "00").slice(0, 3);
  return m[1] + " " + time + "." + ms;
}

/** 'YYYY-MM-DD HH:MM:SS.mmm' -> 'YYYY-MM-DDTHH:MM:SS.mmmZ'. */
function dbToIso(v: string): string {
  const [date, rest] = v.split(" ");
  if (rest === undefined) return v;
  const [time, frac] = rest.split(".");
  const ms = frac === undefined ? "000" : (frac + "000").slice(0, 3);
  return date + "T" + time + "." + ms + "Z";
}

interface Coerced {
  expr: string;
  value: unknown;
}

function coerce(c: Column, v: unknown): Coerced {
  if (v === null) {
    if (!c.nullable) throw new HttpError(400, c.name + " cannot be null");
    return { expr: "?", value: null };
  }
  switch (c.kind) {
    case "str":
    case "text":
      if (typeof v !== "string") throw new HttpError(400, c.name + " must be a string");
      if (c.kind === "str" && v.length > 255) throw new HttpError(400, c.name + " is too long (max 255)");
      return { expr: "?", value: v };
    case "num":
      if (typeof v !== "number" || !Number.isFinite(v)) throw new HttpError(400, c.name + " must be a number");
      return { expr: "?", value: v };
    case "int":
      if (typeof v !== "number" || !Number.isInteger(v)) throw new HttpError(400, c.name + " must be an integer");
      return { expr: "?", value: v };
    case "bool":
      if (v === true || v === 1) return { expr: "?", value: 1 };
      if (v === false || v === 0) return { expr: "?", value: 0 };
      throw new HttpError(400, c.name + " must be a boolean");
    case "ts": {
      const db = typeof v === "string" ? isoToDb(v) : null;
      if (db === null) throw new HttpError(400, c.name + " must be an ISO-8601 UTC timestamp");
      return { expr: "?", value: db };
    }
    case "blob":
      if (typeof v !== "string" || !B64_RE.test(v)) throw new HttpError(400, c.name + " must be a base64 string");
      return { expr: "FROM_BASE64(?)", value: v };
  }
}

function selectList(t: TableDef, withBlobs: boolean): string {
  const parts: string[] = [];
  for (const c of t.columns) {
    const id = escapeId(c.name);
    if (c.kind !== "blob") parts.push(id);
    else if (withBlobs) parts.push("REPLACE(TO_BASE64(" + id + "), CHAR(10), '') AS " + id);
  }
  return parts.join(", ");
}

function isEncryptedColumn(t: TableDef, name: string): boolean {
  return t.encryptedColumns !== undefined && t.encryptedColumns.includes(name);
}

export function shape(t: TableDef, row: Row): Row {
  for (const c of t.columns) {
    const v = row[c.name];
    if (c.kind === "ts" && typeof v === "string") row[c.name] = dbToIso(v);
    else if (isEncryptedColumn(t, c.name) && typeof v === "string") row[c.name] = decryptText(v);
  }
  return row;
}

/** MySQL constraint errors are the client's fault, not a 500. */
async function run(sql: string, params: unknown[], q: Q): Promise<unknown> {
  try {
    return await q(sql, params);
  } catch (err: unknown) {
    if (err instanceof MysqlError) {
      if (err.code === 1062) throw new HttpError(409, "Already exists (unique constraint)");
      if (err.code === 1048 || err.code === 1364 || err.code === 1406 || err.code === 1264 || err.code === 1265) {
        throw new HttpError(400, "Invalid value: " + err.message);
      }
    }
    throw err;
  }
}

function writableColumns(t: TableDef): Column[] {
  return t.columns.filter((c) => c.writable);
}

function collect(t: TableDef, data: Record<string, unknown>): { cols: Column[]; vals: Coerced[] } {
  const cols: Column[] = [];
  const vals: Coerced[] = [];
  for (const c of writableColumns(t)) {
    if (data[c.name] === undefined) continue;
    cols.push(c);
    const coerced = coerce(c, data[c.name]);
    if (isEncryptedColumn(t, c.name) && typeof coerced.value === "string") coerced.value = encryptText(coerced.value);
    vals.push(coerced);
  }
  return { cols, vals };
}

/** order is trusted SQL from callers (never from a request). */
export async function list(t: TableDef, userId: string, order = "id", q: Q = query): Promise<Row[]> {
  const rows = (await run("SELECT " + selectList(t, false) + " FROM ?? WHERE user_id = ? ORDER BY " + order, [t.name, userId], q)) as Row[];
  return rows.map((r) => shape(t, r));
}

/** Like list, but blob columns come back as base64 (for export). */
export async function listWithBlobs(t: TableDef, userId: string, order = "id", q: Q = query): Promise<Row[]> {
  const rows = (await run("SELECT " + selectList(t, true) + " FROM ?? WHERE user_id = ? ORDER BY " + order, [t.name, userId], q)) as Row[];
  return rows.map((r) => shape(t, r));
}

/**
 * forUpdate locks the row until the caller's transaction ends and reads its latest committed state (not the
 * transaction's snapshot), so a value read here and written back cannot be overwritten in between.
 */
export async function getById(t: TableDef, userId: string, id: number, q: Q = query, forUpdate: boolean = false): Promise<Row | null> {
  const rows = (await run("SELECT " + selectList(t, true) + " FROM ?? WHERE id = ? AND user_id = ? LIMIT 1" + (forUpdate ? " FOR UPDATE" : ""), [t.name, id, userId], q)) as Row[];
  return rows.length > 0 ? shape(t, rows[0]) : null;
}

/** INSERT one row and return its new id. Validates like create but does not read the row back. */
export async function insert(t: TableDef, userId: string, data: Record<string, unknown>, q: Q = query): Promise<number> {
  const { cols, vals } = collect(t, data);
  for (const c of t.columns) {
    if (c.required && c.writable && data[c.name] === undefined) throw new HttpError(400, c.name + " is required");
  }
  const names: unknown[] = ["user_id"];
  const exprs: string[] = ["?"];
  const params: unknown[] = [];
  for (let i = 0; i < cols.length; i++) {
    names.push(cols[i].name);
    exprs.push(vals[i].expr);
  }
  params.push(userId);
  for (const v of vals) params.push(v.value);
  const sql = "INSERT INTO ?? (" + names.map(() => "??").join(", ") + ") VALUES (" + exprs.join(", ") + ")";
  const result = (await run(sql, [t.name as unknown].concat(names, params), q)) as { insertId: number };
  return result.insertId;
}

export async function create(t: TableDef, userId: string, data: Record<string, unknown>, q: Q = query): Promise<Row | null> {
  const id = await insert(t, userId, data, q);
  return getById(t, userId, id, q);
}

/** Applies the update without reading the row back (callers that do not need blobs can query metadata themselves). */
export async function updateOnly(t: TableDef, userId: string, id: number, data: Record<string, unknown>, q: Q = query): Promise<void> {
  const { cols, vals } = collect(t, data);
  if (cols.length === 0) return;
  const sets: string[] = [];
  const params: unknown[] = [t.name];
  for (let i = 0; i < cols.length; i++) {
    sets.push("?? = " + vals[i].expr);
    params.push(cols[i].name);
    params.push(vals[i].value);
  }
  params.push(id);
  params.push(userId);
  await run("UPDATE ?? SET " + sets.join(", ") + " WHERE id = ? AND user_id = ?", params, q);
}

export async function update(t: TableDef, userId: string, id: number, data: Record<string, unknown>, q: Q = query): Promise<Row | null> {
  await updateOnly(t, userId, id, data, q);
  return getById(t, userId, id, q);
}

export async function remove(t: TableDef, userId: string, id: number, q: Q = query): Promise<void> {
  await run("DELETE FROM ?? WHERE id = ? AND user_id = ?", [t.name, id, userId], q);
}

/** Singleton tables: the row is created from column defaults on first read. */
export async function getSingleton(t: TableDef, userId: string): Promise<Row> {
  await run("INSERT IGNORE INTO ?? (user_id) VALUES (?)", [t.name, userId], query);
  const rows = (await run("SELECT " + selectList(t, true) + " FROM ?? WHERE user_id = ? LIMIT 1", [t.name, userId], query)) as Row[];
  return shape(t, rows[0]);
}

export async function putSingleton(t: TableDef, userId: string, data: Record<string, unknown>): Promise<Row> {
  const current = await getSingleton(t, userId);
  const row = await update(t, userId, current.id as number, data);
  return row === null ? current : row;
}
