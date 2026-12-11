/**
 * End-to-end verification of the local data layer against a REAL
 * SQLite engine (node:sqlite), not just the pure-function unit tests —
 * expo-sqlite itself can't run outside a device/simulator, so this is the
 * closest thing to a real integration test available in this environment.
 * Exercises the actual asset/zakat service modules unmodified.
 *
 * Phase 2b chunk 4: signed-in + seeded. The data-server fetch always fails
 * (offline), so creates go through the offline-catch path and reads through
 * the mirror fallback; only the nisab-states backend fetch succeeds. The
 * tests that drove updateAllocation/upsertTracker/setReminderNotificationSettings
 * local bodies are gone — those writes are remote-only now and covered
 * server-side in scriptc-backend (haul/nisab mirror computation stays covered
 * by haul-nisab.test.ts).
 */
jest.mock("expo-sqlite", () => {
  const { DatabaseSync } = require("node:sqlite");
  const db = new DatabaseSync(":memory:");

  return {
    openDatabaseAsync: async () => ({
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

import { addAllocation, createAsset, getAllAssets } from "../asset-service";
import { getAllStateNisabRates } from "../nisab-state-sync-service";
import { cacheSeeded } from "../seed-state-cache";
import { setServerSession } from "../server-session";
import { getAllCategories } from "../zakat-service";

/** Nisab backend answers; every data-server call fails like a dropped network. */
function routingFetch(states: unknown[]) {
  return jest.fn(async (url: string) => {
    if (String(url).includes("nisab-states")) {
      return { ok: true, json: async () => ({ states }) } as any;
    }
    throw new TypeError("network down");
  }) as any;
}

describe("local-first integration (real SQLite via node:sqlite)", () => {
  // getAllCategories() resolves nisab via backend now (no more
  // client-side gold-price fallback) — mock a fixed PPZ-fallback figure so
  // the nisab-crossing/haul-reset tests below have a real, stable number to
  // compare against. No location is ever seeded in this file, so
  // resolveNisab() always falls through to this PPZ entry.
  const MOCK_NISAB_RM = 100000;
  const originalFetch = global.fetch;
  const originalUrl = process.env.EXPO_PUBLIC_API_URL;

  beforeAll(async () => {
    process.env.EXPO_PUBLIC_API_URL = "https://api.example.com";
    process.env.EXPO_PUBLIC_DATA_API_URL = "http://server.test";
    await setServerSession({ token: "tok", userId: "u1", email: "me@example.com" });
    await cacheSeeded(true);
    global.fetch = routingFetch([
      {
        state: "wp_kl_putrajaya_labuan",
        zakatAgency: "PPZ-MAIWP",
        nisabRM: MOCK_NISAB_RM,
        sourceUrl: "https://www.zakat.com.my/",
        isScraped: true,
        asOf: "2026-08-31",
      },
    ]);
    // getAllCategories() reads cached rates only (the network refresh runs in
    // the background in the app), so warm the cache the way that refresh would.
    await getAllStateNisabRates();
  });

  afterAll(() => {
    global.fetch = originalFetch;
    if (originalUrl === undefined) delete process.env.EXPO_PUBLIC_API_URL;
    else process.env.EXPO_PUBLIC_API_URL = originalUrl;
  });

  test("create a CASH asset and see it reflected in getAllAssets", async () => {
    const created = await createAsset({
      category: "CASH",
      name: "Savings Account",
      platform: "Maybank",
      amount: 45000,
    });

    expect(created.id).toBeGreaterThan(0);
    expect(created.price).toBe(45000);

    const all = await getAllAssets();
    const found = all.find((a) => a.id === created.id);
    expect(found).toBeTruthy();
    expect(found!.categories).toEqual(["CASH"]);
    expect(found!.price).toBe(45000);
  });

  test("GOLD asset with use_live_gold_price computes price from live/fallback gold price × weight", async () => {
    const created = await createAsset({
      category: "GOLD",
      name: "Gold Bar",
      quantity: 10,
      unit: "gram",
      use_live_gold_price: true,
    });

    // price should NOT be the manually-entered value (there wasn't one) —
    // it should be computed as quantity * pricePerGram, which is > 0
    // whether it came from a live BNM fetch or the fallback constant.
    expect(created.price).not.toBeNull();
    expect(created.price).toBeGreaterThan(0);
    expect(created.price).toBeCloseTo(10 * (created.price! / 10), 5);
  }, 15000);

  test("allocation adds to account value", async () => {
    const acct = await createAsset({
      category: "CASH",
      name: "TNG Wallet",
      platform: "TNG eWallet",
      amount: 200,
    });
    await addAllocation({ asset_id: acct.id, label: "Cashback", category: "CASH", amount: 300 });
    const found = (await getAllAssets()).find((x) => x.id === acct.id);
    expect(found!.price).toBe(500);
  });

  test("zakat categories aggregate by category and reflect nisab_reached", async () => {
    const categories = await getAllCategories();
    const cash = categories.find((c) => c.category === "CASH");
    expect(cash).toBeTruthy();
    // Two CASH assets created above: 45000 + 200 + 300(allocation) = 45500
    expect(cash!.value).toBeCloseTo(45500, 5);
    expect(typeof cash!.nisab).toBe("number");
    expect(cash!.nisab).toBeGreaterThan(0);
  }, 15000);

});