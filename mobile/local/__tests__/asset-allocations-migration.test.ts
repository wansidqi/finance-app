/** Migration 15 freezes platform_total catch-alls into a stored price. */
jest.mock("expo-sqlite", () => {
  const { DatabaseSync } = require("node:sqlite");
  const db = new DatabaseSync(":memory:");
  // Seed a v14-era database before the app's schema/migrations run.
  db.exec(`
    CREATE TABLE assets (
      id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NULL, platform TEXT NULL,
      category TEXT NOT NULL, name TEXT NOT NULL, quantity REAL NULL, price REAL NULL,
      unit TEXT NULL, goal REAL NULL, cost_basis REAL NULL, note TEXT NULL,
      is_calculate INTEGER NOT NULL DEFAULT 1, platform_total REAL NULL,
      use_live_gold_price INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'ACTIVE',
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), updated_at TEXT NULL
    );
    INSERT INTO assets (category, name, platform, price) VALUES ('CASH','Sub','TNG',200);
    INSERT INTO assets (category, name, platform, price, platform_total) VALUES ('CASH','Total','TNG',0,500);
    INSERT INTO assets (category, name, platform, price) VALUES ('CASH','Over','Big',800);
    INSERT INTO assets (category, name, platform, price, platform_total) VALUES ('CASH','OverTotal','Big',0,500);
    PRAGMA user_version = 14;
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

import { getAllAssets } from "../asset-service";
import { getDb } from "../db";
import { cacheSeeded } from "../seed-state-cache";
import { setServerSession } from "../server-session";

beforeEach(async () => {
  await setServerSession({ token: "tok", userId: "u1", email: "me@example.com" });
  await cacheSeeded(true);
  process.env.EXPO_PUBLIC_DATA_API_URL = "http://server.test";
  (global as any).fetch = jest.fn(async () => {
    throw new TypeError("network down");
  });
});

test("catch-all price is frozen at what the app showed, platform_total cleared", async () => {
  const all = await getAllAssets();
  const by = (n: string) => all.find((a) => a.name === n)!;
  expect(by("Total").price).toBe(300);
  expect(by("OverTotal").price).toBe(0);
  expect(by("Sub").price).toBe(200);
  // migration 17 folds the frozen base into one allocation
  expect(by("Total").allocation_count).toBe(1);
  expect(by("Sub").allocation_count).toBe(1);
  expect(by("OverTotal").allocation_count).toBe(0);

  const db = await getDb();
  const left = await db.getAllAsync("SELECT id FROM assets WHERE platform_total IS NOT NULL");
  expect(left).toHaveLength(0);
  const [{ user_version }] = await db.getAllAsync<{ user_version: number }>("PRAGMA user_version");
  expect(user_version).toBeGreaterThanOrEqual(16);
  // Migration 16 adds asset_items to a database that predates it.
  expect(await db.getAllAsync("SELECT name FROM sqlite_master WHERE name = 'asset_items'")).toHaveLength(1);
});
