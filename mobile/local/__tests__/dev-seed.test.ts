/** The dev seed: its transactions go through the real service, so the seeded balances must add up. */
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

import { getAllAssets, getAllocations } from "../asset-service";
import { seedAll, wipeAllData } from "../dev-seed";
import { getDb } from "../db";

describe("dev seed", () => {
  it("seeds 3 accounts at RM1,000 and 4 transactions that move them", async () => {
    expect(await seedAll()).toEqual({ assets: 3, transactions: 4, liabilities: 3 });

    const lines: Record<string, { amount: number; is_default: boolean }> = {};
    for (const a of await getAllAssets()) {
      for (const l of await getAllocations(a.id)) {
        lines[l.label ? `${a.name} · ${l.label}` : a.name] = { amount: l.amount, is_default: l.is_default };
      }
    }
    expect(lines).toEqual({
      // 1000 + 3000 salary - 100 transfer - 25 lunch
      "Maybank Savings": { amount: 3875, is_default: true },
      "Touch 'n Go eWallet · Default": { amount: 1000, is_default: true },
      "Touch 'n Go eWallet · Parents' money": { amount: 1100, is_default: false },
      // 1000 - 500 rent
      "CIMB Current": { amount: 500, is_default: true },
    });

    const db = await getDb();
    const types = await db.getAllAsync<{ type: string }>("SELECT type FROM transactions ORDER BY occurred_at");
    expect(types.map((t) => t.type)).toEqual(["income", "expense", "transfer", "expense"]);

    await wipeAllData();
    expect(await getAllAssets()).toEqual([]);
  });
});
