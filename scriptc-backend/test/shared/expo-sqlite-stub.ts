// Stand-in for "expo-sqlite" in backend tests: the phone's db.ts runs against node:sqlite in memory.
import { DatabaseSync } from "node:sqlite";

const db = new DatabaseSync(":memory:");

export async function openDatabaseAsync(): Promise<unknown> {
  return {
    execAsync: async (sql: string) => {
      db.exec(sql);
    },
    getAllAsync: async (sql: string, ...params: any[]) => db.prepare(sql).all(...params),
    getFirstAsync: async (sql: string, ...params: any[]) => db.prepare(sql).get(...params) ?? null,
    runAsync: async (sql: string, ...params: any[]) => {
      const info = db.prepare(sql).run(...params);
      return { lastInsertRowId: Number(info.lastInsertRowid), changes: Number(info.changes) };
    },
  };
}
