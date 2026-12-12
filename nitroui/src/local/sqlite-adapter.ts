import {
  open,
  type Connection,
  type QueryResult,
  type QueryResultRow,
  type SQLiteValue,
  type Transaction,
} from "nitro-sqlite";

/**
 * expo-sqlite-compatible facade over nitro-sqlite.
 *
 * The Expo app (`mobile/local/db.ts` and its callers) uses
 * `openDatabaseAsync` / `execAsync` / `getAllAsync` / `getFirstAsync` /
 * `runAsync` / `withExclusiveTransactionAsync` on one shared connection.
 * This adapter keeps that exact surface so `db.ts` ports with only its
 * import line changed:
 *
 * - nitro-sqlite executes exactly one statement per call, so `execAsync`
 *   splits multi-statement SQL (quote/comment-aware) and runs the pieces
 *   sequentially as one queued unit.
 * - nitro-sqlite queues async work per connection in submission order; the
 *   adapter adds a promise-chain queue so a multi-statement `execAsync` and
 *   a whole `withExclusiveTransactionAsync` are each one atomic unit, and
 *   `closeAsync` drains pending work before closing.
 * - `Uint8Array` binds become `ArrayBuffer` (nitro has no Uint8Array bind);
 *   `ArrayBuffer` results become `Uint8Array` again, so BLOB round-trips
 *   (`instanceof Uint8Array` checks in the app) behave as they did on Expo.
 * - The database lives under a `SQLite` subdirectory of the platform
 *   database directory — the same path expo-sqlite used
 *   (`files/SQLite/<name>` on Android, `Documents/SQLite/<name>` on iOS) —
 *   so an in-place upgrade over the Expo build finds the existing file.
 */

export type SQLiteBindValue = string | number | null | Uint8Array;

export interface SQLiteRunResult {
  lastInsertRowId: number;
  changes: number;
}

export interface SQLiteDatabase {
  execAsync(source: string): Promise<void>;
  getAllAsync<T>(source: string, ...params: SQLiteBindValue[]): Promise<T[]>;
  getFirstAsync<T>(source: string, ...params: SQLiteBindValue[]): Promise<T | null>;
  runAsync(
    source: string,
    ...params: SQLiteBindValue[]
  ): Promise<SQLiteRunResult>;
  withExclusiveTransactionAsync(
    task: (txn: SQLiteDatabase) => Promise<void>,
  ): Promise<void>;
  closeAsync(): Promise<void>;
}

type Executor = {
  executeAsync: <Row extends QueryResultRow = QueryResultRow>(
    query: string,
    params?: SQLiteValue[],
  ) => Promise<QueryResult<Row>>;
};

function toNitroParams(params: SQLiteBindValue[]): SQLiteValue[] {
  if (params.length === 1 && Array.isArray(params[0])) {
    return toNitroParams(params[0] as unknown as SQLiteBindValue[]);
  }
  return params.map((p) => {
    if (p instanceof Uint8Array) {
      return p.buffer.slice(p.byteOffset, p.byteOffset + p.byteLength) as ArrayBuffer;
    }
    return (p ?? null) as SQLiteValue;
  });
}

function convertRow<T>(row: T): T {
  if (row === null || typeof row !== "object") return row;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row as Record<string, unknown>)) {
    out[k] = v instanceof ArrayBuffer ? new Uint8Array(v) : v;
  }
  return out as T;
}

/**
 * Split a multi-statement SQL string on top-level semicolons, respecting
 * single-quoted strings ('' escape), quoted identifiers, and comments.
 * Throws on CREATE TRIGGER bodies, whose inner BEGIN…END semicolons this
 * splitter cannot safely divide (none exist in the app schema).
 */
export function splitStatements(source: string): string[] {
  if (/create\s+(temp\s+|temporary\s+)?trigger/i.test(source)) {
    throw new Error("sqlite-adapter: CREATE TRIGGER is not supported by the statement splitter");
  }
  const statements: string[] = [];
  let current = "";
  let hasCode = false;
  let i = 0;
  const n = source.length;
  type State = "normal" | "single" | "double" | "backtick" | "bracket" | "lineComment" | "blockComment";
  let state: State = "normal";

  const push = () => {
    const sql = current.trim();
    if (hasCode && sql) statements.push(sql);
    current = "";
    hasCode = false;
  };

  while (i < n) {
    const ch = source[i];
    const next = i + 1 < n ? source[i + 1] : "";
    switch (state) {
      case "normal":
        if (ch === "'") {
          state = "single";
          hasCode = true;
          current += ch;
        } else if (ch === '"') {
          state = "double";
          hasCode = true;
          current += ch;
        } else if (ch === "`") {
          state = "backtick";
          hasCode = true;
          current += ch;
        } else if (ch === "[") {
          state = "bracket";
          hasCode = true;
          current += ch;
        } else if (ch === "-" && next === "-") {
          state = "lineComment";
          current += ch;
        } else if (ch === "/" && next === "*") {
          state = "blockComment";
          current += ch;
        } else if (ch === ";") {
          push();
        } else {
          if (!/\s/.test(ch)) hasCode = true;
          current += ch;
        }
        break;
      case "single":
        current += ch;
        if (ch === "'") {
          if (next === "'") {
            current += next;
            i++;
          } else {
            state = "normal";
          }
        }
        break;
      case "double":
        current += ch;
        if (ch === '"') {
          if (next === '"') {
            current += next;
            i++;
          } else {
            state = "normal";
          }
        }
        break;
      case "backtick":
        current += ch;
        if (ch === "`") state = "normal";
        break;
      case "bracket":
        current += ch;
        if (ch === "]") state = "normal";
        break;
      case "lineComment":
        current += ch;
        if (ch === "\n") state = "normal";
        break;
      case "blockComment":
        current += ch;
        if (ch === "*" && next === "/") {
          current += next;
          i++;
          state = "normal";
        }
        break;
    }
    i++;
  }
  push();
  return statements;
}

class Facade implements SQLiteDatabase {
  private tail: Promise<unknown> = Promise.resolve();
  private closed = false;

  constructor(
    private readonly executor: Executor,
    private readonly enqueueTopLevel: boolean,
    private readonly transactionOwner?: Connection,
  ) {}

  private run<T>(task: () => Promise<T>): Promise<T> {
    if (this.closed) {
      return Promise.reject(new Error("SQLiteDatabase is closed"));
    }
    if (!this.enqueueTopLevel) return task();
    const result = this.tail.then(task, task);
    this.tail = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  private async execDirect(source: string): Promise<void> {
    const statements = splitStatements(source);
    for (let idx = 0; idx < statements.length; idx++) {
      try {
        await this.executor.executeAsync(statements[idx]);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        throw new Error(
          `execAsync statement ${idx + 1} failed: ${message} :: ${statements[idx].slice(0, 80)}`,
          { cause: err },
        );
      }
    }
  }

  execAsync(source: string): Promise<void> {
    return this.run(() => this.execDirect(source));
  }

  async getAllAsync<T>(
    source: string,
    ...params: SQLiteBindValue[]
  ): Promise<T[]> {
    return this.run(async () => {
      const result = await this.executor.executeAsync(
        source,
        toNitroParams(params),
      );
      return result.rows._array.map((row) => convertRow(row)) as T[];
    });
  }

  async getFirstAsync<T>(
    source: string,
    ...params: SQLiteBindValue[]
  ): Promise<T | null> {
    return this.run(async () => {
      const result = await this.executor.executeAsync(
        source,
        toNitroParams(params),
      );
      const row = result.rows.item(0);
      return row === undefined ? null : (convertRow(row) as T);
    });
  }

  async runAsync(
    source: string,
    ...params: SQLiteBindValue[]
  ): Promise<SQLiteRunResult> {
    return this.run(async () => {
      const result = await this.executor.executeAsync(
        source,
        toNitroParams(params),
      );
      return {
        lastInsertRowId: result.insertId ?? 0,
        changes: result.rowsAffected,
      };
    });
  }

  withExclusiveTransactionAsync(
    task: (txn: SQLiteDatabase) => Promise<void>,
  ): Promise<void> {
    const owner = this.transactionOwner;
    if (!owner) {
      // Inside a transaction already: nitro reserves the connection for the
      // outer transaction, so a nested call just runs inline on the same tx.
      return task(this);
    }
    return this.run(() =>
      owner.transaction(async (tx: Transaction) => {
        await task(txFacade(tx));
      }),
    );
  }

  async closeAsync(): Promise<void> {
    this.closed = true;
    await this.tail.catch(() => undefined);
    if (this.transactionOwner) {
      this.transactionOwner.close();
    }
  }
}

function txFacade(tx: Transaction): SQLiteDatabase {
  return new Facade(tx as unknown as Executor, false);
}

export async function openDatabaseAsync(name: string): Promise<SQLiteDatabase> {
  const connection: Connection = open({ name, location: "SQLite" });
  // nitro-sqlite's native open sets no pragmas; expo-sqlite callers assume
  // WAL (backup flow checkpoints WAL files) and a busy timeout.
  await connection.executeAsync("PRAGMA journal_mode = WAL");
  await connection.executeAsync("PRAGMA busy_timeout = 5000");
  return new Facade(connection as unknown as Executor, true, connection);
}
