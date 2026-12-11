/**
 * Real-SQLite integration test (see integration.test.ts) for the Tax
 * Relief cap/summary math: default cap seeding and claimed-vs-cap
 * aggregation grouped by category.
 *
 * Phase 2b chunk 4: signed-in + seeded with an unreachable server, so reads
 * exercise the mirror fallback. updateCap is now a remote-only passthrough —
 * editing/persisting caps is covered server-side in scriptc-backend and by
 * the wire-mapping tests in local/remote/__tests__/tax-relief.test.ts.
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
    openDatabaseAsync: async () => ({
      ...facade,
      withExclusiveTransactionAsync: async (task: (txn: typeof facade) => Promise<void>) => {
        await task(facade);
      },
    }),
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

import { DEFAULT_TAX_RELIEF_CAPS } from "@/interface/tax-relief";
import { cacheSeeded } from "../seed-state-cache";
import { setServerSession } from "../server-session";
import { getCapsForYear, getReliefSummary, getReliefTransactions } from "../tax-relief-service";
import { createTransaction } from "../transaction-service";

beforeEach(async () => {
  await setServerSession({ token: "tok", userId: "u1", email: "me@example.com" });
  await cacheSeeded(true);
  process.env.EXPO_PUBLIC_DATA_API_URL = "http://server.test";
  (global as any).fetch = jest.fn(async () => {
    throw new TypeError("network down");
  });
});

describe("tax relief caps + summary (real SQLite via node:sqlite)", () => {
  test("seeds default caps for a year not yet touched", async () => {
    const caps = await getCapsForYear(2026);
    expect(caps).toHaveLength(Object.keys(DEFAULT_TAX_RELIEF_CAPS).length);
    const lifestyle = caps.find((c) => c.category_key === "lifestyle");
    expect(lifestyle?.cap_amount).toBe(DEFAULT_TAX_RELIEF_CAPS.lifestyle);
  });

  test("summary aggregates claimed amounts per category and flags over-cap", async () => {
    await createTransaction({
      type: "expense",
      amount: 1500,
      tax_relief_category: "lifestyle",
      assessment_year: 2027,
    });
    await createTransaction({
      type: "expense",
      amount: 1200,
      tax_relief_category: "lifestyle",
      assessment_year: 2027,
    });
    // Different year — must not leak into the 2027 summary.
    await createTransaction({
      type: "expense",
      amount: 999,
      tax_relief_category: "lifestyle",
      assessment_year: 2099,
    });
    // Untagged expense — must not appear in any relief summary.
    await createTransaction({ type: "expense", amount: 50 });

    const summary = await getReliefSummary(2027);
    const lifestyle = summary.find((s) => s.category_key === "lifestyle")!;
    expect(lifestyle.claimed).toBe(2700);
    expect(lifestyle.cap).toBe(DEFAULT_TAX_RELIEF_CAPS.lifestyle);
    expect(lifestyle.over_cap).toBe(2700 > DEFAULT_TAX_RELIEF_CAPS.lifestyle);

    const other = summary.find((s) => s.category_key === "medical_self_spouse_child")!;
    expect(other.claimed).toBe(0);

    const transactions = await getReliefTransactions(2027);
    expect(transactions).toHaveLength(2);
    expect(transactions.every((t) => t.category_key === "lifestyle")).toBe(true);
  });
});
