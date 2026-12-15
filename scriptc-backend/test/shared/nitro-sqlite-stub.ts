// Stand-in for "nitro-sqlite" in backend tests: the device db.ts
// (nitroui/src/local/db.ts, via its sqlite-adapter) runs against node:sqlite
// in memory, so the schema-drift test can execute the real schema+migrations.
import { DatabaseSync } from "node:sqlite";

export type SQLiteValue = string | number | null | Uint8Array | ArrayBuffer;

export interface QueryResultRow {
  [key: string]: SQLiteValue;
}

export interface QueryResult<Row extends QueryResultRow = QueryResultRow> {
  rows: {
    _array: Row[];
    item: (index: number) => Row | undefined;
  };
  rowsAffected: number;
  insertId?: number;
}

export interface Transaction {
  executeAsync: <Row extends QueryResultRow = QueryResultRow>(
    query: string,
    params?: SQLiteValue[],
  ) => Promise<QueryResult<Row>>;
}

export interface Connection extends Transaction {
  transaction: <T>(fn: (tx: Transaction) => Promise<T>) => Promise<T>;
  close: () => void;
}

export function open(_opts: { name: string; location?: string }): Connection {
  const db = new DatabaseSync(":memory:");

  const connection: Connection = {
    async executeAsync(query, params = []) {
      const stmt = db.prepare(query);
      const bound = params as any[];
      const first = query.trim().split(/\s+/)[0]?.toUpperCase();
      if (first === "SELECT" || first === "PRAGMA" || first === "WITH" || first === "EXPLAIN") {
        const rows = stmt.all(...bound) as QueryResultRow[];
        return {
          rows: { _array: rows, item: (i: number) => rows[i] },
          rowsAffected: 0,
        } as unknown as QueryResult<never>;
      }
      const info = stmt.run(...bound);
      return {
        rows: { _array: [], item: () => undefined },
        rowsAffected: Number(info.changes),
        insertId: Number(info.lastInsertRowid),
      } as unknown as QueryResult<never>;
    },
    async transaction(fn) {
      db.exec("BEGIN");
      try {
        const result = await fn(connection);
        db.exec("COMMIT");
        return result;
      } catch (err) {
        db.exec("ROLLBACK");
        throw err;
      }
    },
    close() {
      db.close();
    },
  };

  return connection;
}
