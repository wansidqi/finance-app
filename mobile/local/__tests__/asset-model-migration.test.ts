/** Migration 17 (account -> allocations) on realistic seeded v16 data: totals must be identical. */
jest.mock("expo-sqlite", () => {
  const { DatabaseSync } = require("node:sqlite");
  const db = new DatabaseSync(":memory:");
  db.exec(`
    CREATE TABLE assets (
      id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NULL, platform TEXT NULL,
      category TEXT NOT NULL, name TEXT NOT NULL, quantity REAL NULL, price REAL NULL,
      unit TEXT NULL, goal REAL NULL, cost_basis REAL NULL, note TEXT NULL,
      is_calculate INTEGER NOT NULL DEFAULT 1, platform_total REAL NULL,
      use_live_gold_price INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'ACTIVE',
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), updated_at TEXT NULL
    );
    CREATE TABLE asset_allocations (
      id INTEGER PRIMARY KEY AUTOINCREMENT, asset_id INTEGER NOT NULL, label TEXT NOT NULL,
      amount REAL NOT NULL, is_mine INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), updated_at TEXT NULL
    );
    CREATE TABLE asset_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT, asset_id INTEGER NOT NULL, name TEXT NOT NULL,
      quantity REAL NULL, unit TEXT NULL, value REAL NULL, cost_basis REAL NULL,
      use_live_gold_price INTEGER NOT NULL DEFAULT 0, note TEXT NULL,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), updated_at TEXT NULL
    );
    CREATE TABLE asset_value_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT, asset_id INTEGER NOT NULL, quantity REAL NULL, price REAL NULL,
      recorded_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    );
    -- 1 plain cash
    INSERT INTO assets (id, category, name, platform, price) VALUES (1,'CASH','Plain','Maybank',1000);
    -- 2 crypto: base + items + allocations (one not mine)
    INSERT INTO assets (id, category, name, platform, price, cost_basis, quantity, unit) VALUES (2,'CRYPTO','Luno','Luno',100,80,1,'RM');
    INSERT INTO asset_items (asset_id, name, quantity, unit, value, cost_basis, note) VALUES (2,'BTC',0.5,'BTC',1000,900,'cold');
    INSERT INTO asset_items (asset_id, name, value) VALUES (2,'ETH',200);
    INSERT INTO asset_items (asset_id, name) VALUES (2,'Empty');
    INSERT INTO asset_allocations (asset_id, label, amount, is_mine) VALUES (2,'Bonus',10,1);
    INSERT INTO asset_allocations (asset_id, label, amount, is_mine) VALUES (2,'Friend',999,0);
    -- 3 live gold base (no stored price) + live gold item
    INSERT INTO assets (id, category, name, quantity, unit, use_live_gold_price) VALUES (3,'GOLD','Gold',2,'gram',1);
    INSERT INTO asset_items (asset_id, name, quantity, unit, value, use_live_gold_price) VALUES (3,'Bar',10,'gram',1,1);
    -- 4 is_calculate = 0 gold with an allocation
    INSERT INTO assets (id, category, name, price, is_calculate) VALUES (4,'GOLD','Jewellery',7600,0);
    INSERT INTO asset_allocations (asset_id, label, amount) VALUES (4,'Extra',50);
    -- 5 base + not-mine allocation only
    INSERT INTO assets (id, category, name, price) VALUES (5,'CASH','Held',500);
    INSERT INTO asset_allocations (asset_id, label, amount, is_mine) VALUES (5,'Not mine',400,0);
    -- 6 null price, nothing else
    INSERT INTO assets (id, category, name) VALUES (6,'CASH','Empty account');
    -- 7 inactive account is left alone
    INSERT INTO assets (id, category, name, price, status) VALUES (7,'CASH','Closed',77,'INACTIVE');
    -- history with consecutive duplicates (migration 18 collapses them); asset 2 is a separate account
    INSERT INTO asset_value_history (asset_id, price, recorded_at) VALUES
      (1,1000,'2026-01-01T00:00:00.000Z'), (1,1000,'2026-01-02T00:00:00.000Z'),
      (1,1500,'2026-01-03T00:00:00.000Z'), (1,1500,'2026-01-03T00:00:00.000Z'),
      (1,1000,'2026-01-04T00:00:00.000Z'), (2,1000,'2026-01-02T00:00:00.000Z');
    -- transactions in the old eight-type model (migration 26 folds them into three)
    CREATE TABLE transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT, type TEXT NOT NULL, amount REAL NOT NULL,
      occurred_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      description TEXT NULL, note TEXT NULL, tax_relief_category TEXT NULL, assessment_year INTEGER NULL,
      category TEXT NULL,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), updated_at TEXT NULL
    );
    INSERT INTO transactions (type, amount, category) VALUES
      ('expense', 1, 'food'), ('income', 2, NULL), ('debt_payment', 3, NULL),
      ('zakat_payment', 4, NULL), ('investment_purchase', 5, NULL), ('investment_sale', 6, NULL),
      ('dividend', 7, NULL), ('interest', 8, NULL);
    PRAGMA user_version = 16;
  `);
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
  resolveNisab: async () => ({ nisabRM: 1, source: { kind: "unavailable" } }),
}));

// Phase 2b chunk 4: signed-in + seeded with an unreachable server, so the
// public reads exercise the mirror fallback over the migrated data.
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
jest.mock("expo-crypto", () => ({ randomUUID: () => "uuid-test" }));

import { getAllAllocations, getAllAssets, getAllocations } from "../asset-service";
import { CURRENT_SCHEMA_VERSION, getDb } from "../db";
import { cacheSeeded } from "../seed-state-cache";
import { setServerSession } from "../server-session";
import { getAllCategories } from "../zakat-service";

beforeEach(async () => {
  await setServerSession({ token: "tok", userId: "u1", email: "me@example.com" });
  await cacheSeeded(true);
  process.env.EXPO_PUBLIC_DATA_API_URL = "http://server.test";
  (global as any).fetch = jest.fn(async () => {
    throw new TypeError("network down");
  });
});

// Totals the pre-migration code computed (base, live-gold aware, + items + is_mine allocations).
const OLD_TOTALS: Record<string, number> = {
  Plain: 1000,
  Luno: 100 + 1000 + 200 + 0 + 10,
  Gold: 2 * 300 + 10 * 300,
  Jewellery: 7600 + 50,
  Held: 500,
  "Empty account": 0,
};

test("every account keeps its effective total; counts, not-mine and categories carry over", async () => {
  const all = await getAllAssets();
  for (const [name, total] of Object.entries(OLD_TOTALS)) {
    expect(all.find((a) => a.name === name)!.price).toBe(total);
  }
  expect(all.find((a) => a.name === "Closed")).toBeUndefined();

  const by = (n: string) => all.find((a) => a.name === n)!;
  expect(by("Luno").allocation_count).toBe(6); // 2 allocations + 3 items + base
  expect(by("Luno").not_mine_total).toBe(999);
  expect(by("Luno").categories).toEqual(["CRYPTO"]);
  expect(by("Held").not_mine_total).toBe(400);
  expect(by("Empty account").allocation_count).toBe(0);
  expect(by("Gold").allocation_count).toBe(2);
});

test("item and base fields land on allocations losslessly", async () => {
  const luno = (await getAllAssets()).find((a) => a.name === "Luno")!;
  const als = await getAllocations(luno.id);
  const btc = als.find((a) => a.label === "BTC")!;
  expect(btc).toMatchObject({
    category: "CRYPTO", amount: 1000, quantity: 0.5, unit: "BTC", cost_basis: 900,
    is_zakatable: true, is_mine: true, use_live_gold_price: false, note: "cold",
  });
  expect(als.find((a) => a.label === "Empty")!.amount).toBe(0);
  const base = als.find((a) => a.label === "")!;
  expect(base).toMatchObject({ amount: 100, quantity: 1, unit: "RM", cost_basis: 80, category: "CRYPTO" });
  expect(als.find((a) => a.label === "Friend")).toMatchObject({ is_mine: false, category: "CRYPTO" });
  expect(als.find((a) => a.label === "Bonus")).toMatchObject({ is_mine: true, is_zakatable: true });
  // the base allocation keeps the account's own creation time
  expect(base.created_at).toBe(luno.created_at);

  const gold = (await getAllAssets()).find((a) => a.name === "Gold")!;
  const g = await getAllocations(gold.id);
  expect(g.every((a) => a.use_live_gold_price && a.category === "GOLD")).toBe(true);
  expect(g.map((a) => a.amount).sort((x, y) => x - y)).toEqual([600, 3000]);
});

test("is_calculate = 0 becomes non-zakatable; zakat per category matches the old rules", async () => {
  const jewellery = (await getAllAssets()).find((a) => a.name === "Jewellery")!;
  expect((await getAllocations(jewellery.id)).every((a) => !a.is_zakatable)).toBe(true);

  const cats = await getAllCategories();
  const value = (c: string) => cats.find((x) => x.category === c)?.value;
  expect(value("CASH")).toBe(1500); // Plain + Held (not-mine excluded)
  expect(value("CRYPTO")).toBe(1310);
  expect(value("GOLD")).toBe(3600); // Jewellery excluded (is_calculate = 0)
});

test("migration 18 drops consecutive duplicate history rows per account, keeping value changes", async () => {
  const db = await getDb();
  const rows = await db.getAllAsync<{ asset_id: number; price: number }>(
    "SELECT asset_id, price FROM asset_value_history ORDER BY asset_id, recorded_at, id",
  );
  expect(rows.filter((r) => r.asset_id === 1).map((r) => r.price)).toEqual([1000, 1500, 1000]);
  expect(rows.filter((r) => r.asset_id === 2).map((r) => r.price)).toEqual([1000]);
});

test("legacy columns and asset_items are left in place; version bumped; null-price account has no allocation", async () => {
  const db = await getDb();
  expect(CURRENT_SCHEMA_VERSION).toBe(35);
  const [{ user_version }] = await db.getAllAsync<{ user_version: number }>("PRAGMA user_version");
  expect(user_version).toBe(35);
  expect((await db.getAllAsync("SELECT id FROM asset_items"))).toHaveLength(4);
  expect((await db.getFirstAsync<{ price: number }>("SELECT price FROM assets WHERE id = 2"))!.price).toBe(100);
  expect(await db.getAllAsync("SELECT id FROM asset_allocations WHERE asset_id = 6")).toHaveLength(0);
  // inactive account still got its allocation (data is not lost), but is not listed
  expect(await db.getAllAsync("SELECT id FROM asset_allocations WHERE asset_id = 7")).toHaveLength(1);
  const total = await db.getFirstAsync<{ n: number }>("SELECT COUNT(*) AS n FROM asset_allocations");
  expect(total!.n).toBe(1 + 6 + 2 + 2 + 2 + 0 + 1);
  expect((await getAllAllocations()).every((a) => a.account_name !== "Closed")).toBe(true);
});

test("migration 25 gives every existing account exactly one default line: its first allocation", async () => {
  const db = await getDb();
  const rows = await db.getAllAsync<{ asset_id: number; id: number; is_default: number }>(
    "SELECT asset_id, id, is_default FROM asset_allocations ORDER BY asset_id, created_at, id",
  );
  const byAccount = new Map<number, { id: number; is_default: number }[]>();
  for (const r of rows) byAccount.set(r.asset_id, [...(byAccount.get(r.asset_id) ?? []), r]);
  expect(byAccount.size).toBeGreaterThan(1);
  for (const lines of byAccount.values()) {
    expect(lines.filter((l) => l.is_default)).toHaveLength(1);
    expect(lines[0].is_default).toBe(1);
  }
});

test("migration 26 folds the old transaction types into income/expense + category, keeping direction", async () => {
  const db = await getDb();
  const rows = await db.getAllAsync<{ amount: number; type: string; category: string | null }>(
    "SELECT amount, type, category FROM transactions ORDER BY amount",
  );
  expect(rows.map((r) => [r.amount, r.type, r.category])).toEqual([
    [1, "expense", "food"],
    [2, "income", null],
    [3, "expense", "debt"],
    [4, "expense", "zakat"],
    [5, "expense", "investment"],
    [6, "income", "investment"],
    [7, "income", "dividend"],
    [8, "income", "interest"],
  ]);
});
