/**
 * Real-SQLite integration test (see integration.test.ts) for the
 * account-less transaction model: plain CRUD with no balance/account
 * side effects to verify (that concept was removed — see plan.md Phase 3).
 *
 * Phase 2b chunk 4: signed-in + seeded with an unreachable server, so creates
 * go through the offline-catch path (local apply + outbox queue) and reads
 * through the mirror fallback. updateTransaction/deleteTransaction are now
 * remote-only passthroughs — their local bodies are deleted and that behaviour
 * is covered server-side (scriptc-backend transaction integration tests) and
 * by the wire-mapping tests in local/remote/__tests__/transaction.test.ts.
 */
jest.mock("expo-sqlite", () => {
  const { DatabaseSync } = require("node:sqlite");
  const db = new DatabaseSync(":memory:");

  const facade = {
    execAsync: async (sql: string) => {
      db.exec(sql);
    },
    getAllAsync: async (sql: string, ...params: any[]) => {
      return db.prepare(sql).all(...params);
    },
    getFirstAsync: async (sql: string, ...params: any[]) => {
      return db.prepare(sql).get(...params) ?? null;
    },
    runAsync: async (sql: string, ...params: any[]) => {
      const info = db.prepare(sql).run(...params);
      return { lastInsertRowId: Number(info.lastInsertRowid), changes: Number(info.changes) };
    },
  };

  return {
    openDatabaseAsync: async () => facade,
  };
});

const mockStore = new Map<string, string>();
jest.mock("expo-secure-store", () => ({
  getItemAsync: async (k: string) => mockStore.get(k) ?? null,
  setItemAsync: async (k: string, v: string) => {
    mockStore.set(k, v);
  },
  deleteItemAsync: async (k: string) => {
    mockStore.delete(k);
  },
}));
jest.mock("expo-constants", () => ({ __esModule: true, default: { expoConfig: { extra: {} } } }));
let mockUuidCounter = 0;
jest.mock("expo-crypto", () => ({ randomUUID: () => `uuid-${++mockUuidCounter}` }));

import { cacheSeeded } from "../seed-state-cache";
import { setServerSession } from "../server-session";
import { createTransaction, getAllTransactions } from "../transaction-service";

beforeEach(async () => {
  await setServerSession({ token: "tok", userId: "u1", email: "me@example.com" });
  await cacheSeeded(true);
  process.env.EXPO_PUBLIC_DATA_API_URL = "http://server.test";
  (global as any).fetch = jest.fn(async () => {
    throw new TypeError("network down");
  });
});

describe("transactions (real SQLite via node:sqlite)", () => {
  test("creates and lists a transaction", async () => {
    const created = await createTransaction({ type: "income", amount: 100, description: "Salary" });
    expect(created.id).toBeGreaterThan(0);

    const all = await getAllTransactions();
    expect(all.find((t) => t.id === created.id)).toMatchObject({ type: "income", amount: 100 });
  });

  test("rejects a non-positive amount", async () => {
    await expect(createTransaction({ type: "expense", amount: 0 })).rejects.toThrow();
  });

  test("keeps a category on income and expenses, never on transfers", async () => {
    const expense = await createTransaction({ type: "expense", amount: 30, category: "food" });
    expect(expense.category).toBe("food");

    const income = await createTransaction({ type: "income", amount: 30, category: "salary" });
    expect(income.category).toBe("salary");

    const transfer = await createTransaction({ type: "transfer", amount: 30, category: "food" });
    expect(transfer.category).toBeNull();
  });
});
