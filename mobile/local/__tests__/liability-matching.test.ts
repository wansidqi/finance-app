/**
 * Phase 2b chunk 4: applyLiabilityMatch/undoLiabilityMatch and the
 * updateTransaction/deleteTransaction side effects on liabilities are now
 * remote-only passthroughs (the server applies the link + settlement
 * atomically) — that behaviour is covered server-side by the scriptc-backend
 * liability-match integration tests and by the wire-mapping tests in
 * local/remote/__tests__/liabilities.test.ts. What stays here is the offline
 * mirror behaviour signed-in sessions still rely on: canUndoLiabilityMatch
 * reads the local payment log when the server is unreachable, and the
 * transaction list ordering. Signed-in + seeded with an unreachable server.
 */
jest.mock("expo-sqlite", () => {
  const { DatabaseSync } = require("node:sqlite");
  const db = new DatabaseSync(":memory:");
  return {
    openDatabaseAsync: async () => ({
      execAsync: async (sql: string) => {
        db.exec(sql);
      },
      getAllAsync: async (sql: string, ...params: any[]) => db.prepare(sql).all(...params),
      getFirstAsync: async (sql: string, ...params: any[]) => db.prepare(sql).get(...params) ?? null,
      runAsync: async (sql: string, ...params: any[]) => {
        const info = db.prepare(sql).run(...params);
        return { lastInsertRowId: Number(info.lastInsertRowid), changes: Number(info.changes) };
      },
    }),
  };
});
jest.mock("../nisab", () => ({ pricePerGram: async () => 300 }));
jest.mock("../nisab-resolver", () => ({
  resolveNisab: async () => ({ nisabRM: 1000, source: { kind: "unavailable" } }),
}));
jest.mock("../reminder-service", () => ({
  advanceOverdueRecurringReminders: async () => {},
  createReminder: async () => ({ id: 1 }),
  deleteReminder: async () => {},
  pauseReminder: async () => {},
  updateReminder: async () => {},
}));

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

import { getDb } from "../db";
import { createLiability } from "../liability-service";
import { canUndoLiabilityMatch } from "../liability-matching";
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
  const db = await getDb();
  for (const table of ["assets", "asset_allocations", "asset_value_history", "transactions", "liabilities", "liability_payments"]) {
    await db.runAsync(`DELETE FROM ${table}`);
  }
});

test("a payment logged before links were tracked cannot be undone (mirror read)", async () => {
  const car = await createLiability({ name: "Car loan", category: "debt" as any, total_balance: 7200, monthly_payment: 800 });
  const t = await createTransaction({ type: "expense", amount: 800, liability_id: car.id });
  expect(await canUndoLiabilityMatch(t.id)).toBe(false);
});

test("all transactions list newest first, whatever the date format", async () => {
  const a = await createTransaction({ type: "expense", amount: 1, occurred_at: "2026-12-05" });
  const b = await createTransaction({ type: "expense", amount: 2, occurred_at: "2026-12-05T10:00:00.000Z" });
  const c = await createTransaction({ type: "expense", amount: 3, occurred_at: "2026-12-06T08:00:00+08:00" });
  expect((await getAllTransactions()).map((x) => x.id)).toEqual([c.id, b.id, a.id]);
});
