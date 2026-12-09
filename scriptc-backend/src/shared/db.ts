import { config } from "./config";
import { MysqlPool, parseMysqlUrl } from "./mysql/client";

// Own MySQL client (see ./mysql/client.ts). Use `??` for identifiers and `?`
// for values; an object value expands to `a = 1, b = 2` for SET clauses.
// SELECT -> Row[]; INSERT/UPDATE/DELETE/DDL -> { affectedRows, insertId }.
const pool = new MysqlPool(parseMysqlUrl(config.databaseUrl), 4);

export function query(sql: string, params: unknown[] = []): Promise<unknown> {
  return pool.query(sql, params);
}

export type Q = (sql: string, params?: unknown[]) => Promise<unknown>;

/** All queries made through q commit together, or roll back if fn throws. */
export function transaction(fn: (q: Q) => Promise<unknown>): Promise<unknown> {
  return pool.transaction(fn);
}
