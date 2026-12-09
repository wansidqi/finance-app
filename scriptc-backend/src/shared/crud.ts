import { HttpError } from "./errors";
import { query } from "./db";

export interface TableDef {
  name: string;
  /** Columns a client may set. Everything else in a request body is dropped. */
  writable: string[];
  ddl: string;
}

export type Row = Record<string, unknown>;

function pick(t: TableDef, data: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of t.writable) {
    if (data[key] !== undefined) out[key] = data[key];
  }
  return out;
}

export async function list(t: TableDef, userId: string): Promise<Row[]> {
  return (await query("SELECT * FROM ?? WHERE user_id = ?", [t.name, userId])) as Row[];
}

export async function getById(t: TableDef, userId: string, id: number): Promise<Row | null> {
  const rows = (await query("SELECT * FROM ?? WHERE id = ? AND user_id = ? LIMIT 1", [t.name, id, userId])) as Row[];
  return rows.length > 0 ? rows[0] : null;
}

export async function create(t: TableDef, userId: string, data: Record<string, unknown>): Promise<Row | null> {
  const values = pick(t, data);
  if (Object.keys(values).length === 0) throw new HttpError(400, "No valid fields in body");
  values.user_id = userId;
  const result = (await query("INSERT INTO ?? SET ?", [t.name, values])) as { insertId: number };
  return getById(t, userId, result.insertId);
}

export async function update(t: TableDef, userId: string, id: number, data: Record<string, unknown>): Promise<Row | null> {
  const values = pick(t, data);
  if (Object.keys(values).length > 0) {
    await query("UPDATE ?? SET ? WHERE id = ? AND user_id = ?", [t.name, values, id, userId]);
  }
  return getById(t, userId, id);
}

export async function remove(t: TableDef, userId: string, id: number): Promise<void> {
  await query("DELETE FROM ?? WHERE id = ? AND user_id = ?", [t.name, id, userId]);
}
