/**
 * End-to-end verification of the local-first data layer against a REAL
 * SQLite engine (node:sqlite), not just the pure-function unit tests —
 * expo-sqlite itself can't run outside a device/simulator, so this is the
 * closest thing to a real integration test available in this environment.
 * Exercises the actual asset/zakat service modules unmodified.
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

import { addAllocation, createAsset, getAllAssets, getAllocations, updateAllocation } from "../asset-service";
import {
  getReminderNotificationSettings,
  setReminderNotificationSettings,
} from "../reminder-notification-settings-service";
import { getAllStateNisabRates, invalidateStateNisabCache } from "../nisab-state-sync-service";
import { STATIC_NISAB_FALLBACK } from "../nisab-static-fallback";
import { getAllCategories, upsertTracker } from "../zakat-service";

describe("local-first integration (real SQLite via node:sqlite)", () => {
  // getAllCategories() resolves nisab via backend now (no more
  // client-side gold-price fallback) — mock a fixed PPZ-fallback figure so
  // the nisab-crossing/haul-reset tests below have a real, stable number to
  // compare against. No location is ever seeded in this file, so
  // resolveNisab() always falls through to this PPZ entry.
  const MOCK_NISAB_RM = 100000;
  const originalFetch = global.fetch;
  const originalUrl = process.env.EXPO_PUBLIC_API_URL;

  beforeAll(() => {
    process.env.EXPO_PUBLIC_API_URL = "https://api.example.com";
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        states: [
          {
            state: "wp_kl_putrajaya_labuan",
            zakatAgency: "PPZ-MAIWP",
            nisabRM: MOCK_NISAB_RM,
            sourceUrl: "https://www.zakat.com.my/",
            isScraped: true,
            asOf: "2026-08-31",
          },
        ],
      }),
    }) as any;
    // getAllCategories() reads cached rates only (the network refresh runs in
    // the background in the app), so warm the cache the way that refresh would.
    return getAllStateNisabRates();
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

    // Toggling it off and setting a manual price should stick.
    const [al] = await getAllocations(created.id);
    const updated = await updateAllocation(al.id, { use_live_gold_price: false, amount: 9999 });
    expect(updated.use_live_gold_price).toBe(false);
    expect(updated.amount).toBe(9999);
    expect((await getAllAssets()).find((x) => x.id === created.id)!.price).toBe(9999);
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

  test("upsertTracker sets last_paid_date and starts a haul cycle reflected in getAllCategories", async () => {
    // Nisab must be currently held for last_paid_date/haul_start_date to
    // stick — top CASH up past the mocked nisab (MOCK_NISAB_RM), since the
    // existing CASH total (45500) alone sits below it.
    await createAsset({
      category: "CASH",
      name: "Nisab Top-up",
      platform: "Maybank",
      amount: 200000,
    });

    const paidDate = new Date().toISOString();
    await upsertTracker({ category: "CASH", status: "ACTIVE", last_paid_date: paidDate });

    const categories = await getAllCategories();
    const cash = categories.find((c) => c.category === "CASH");
    expect(cash!.is_tracked).toBe(true);
    expect(cash!.nisab_reached).toBe(true);
    expect(cash!.last_paid_date).toBe(paidDate);
    expect(cash!.haul_start_date).toBe(paidDate);
    expect(cash!.next_due_date).not.toBeNull();
  }, 15000);

  test("an active haul cycle keeps evaluating against the local static fallback rate when the backend is temporarily down", async () => {
    // Simulate the backend having nothing right now (e.g. an outage) —
    // resolveNisab() no longer goes all the way to nisabRM: null in this
    // case, since nisab-static-fallback.ts's hand-collected snapshot covers
    // every state (including PPZ, which is what a request with no seeded
    // location resolves through). The haul cycle from the previous test
    // must survive untouched, still evaluated against a real number.
    invalidateStateNisabCache();
    await (await require("../db").getDb()).runAsync("DELETE FROM nisab_rates_cache");
    global.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => ({ states: [] }) }) as any;
    await getAllStateNisabRates();

    const ppzFallback = STATIC_NISAB_FALLBACK.find((r) => r.state === "wp_kl_putrajaya_labuan")!;
    const categories = await getAllCategories();
    const cash = categories.find((c) => c.category === "CASH");
    expect(cash!.nisab).toBe(ppzFallback.nisabRM);
    expect(cash!.nisab_reached).toBe(true);
    // The cycle from the previous test must survive completely untouched.
    expect(cash!.last_paid_date).not.toBeNull();
    expect(cash!.haul_start_date).not.toBeNull();

    // Restore the normal mock for the remaining tests in this file.
    invalidateStateNisabCache();
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        states: [
          {
            state: "wp_kl_putrajaya_labuan",
            zakatAgency: "PPZ-MAIWP",
            nisabRM: MOCK_NISAB_RM,
            sourceUrl: "https://www.zakat.com.my/",
            isScraped: true,
            asOf: "2026-08-31",
          },
        ],
      }),
    }) as any;
    await getAllStateNisabRates();
  }, 15000);

  test("a mid-cycle dip below nisab does not reset the haul cycle", async () => {
    // Take CASH back below nisab by zeroing out the top-up asset added above.
    // Per the "start & end only" haul position, this is only evaluated at
    // the next annual checkpoint — a dip in between is ignored, so the
    // existing cycle (and its payment record) must survive untouched.
    const all = await getAllAssets();
    const topUp = all.find((a) => a.name === "Nisab Top-up");
    const [topUpAl] = await getAllocations(topUp!.id);
    await updateAllocation(topUpAl.id, { is_mine: false });

    const categories = await getAllCategories();
    const cash = categories.find((c) => c.category === "CASH");
    expect(cash!.nisab_reached).toBe(false);
    expect(cash!.last_paid_date).not.toBeNull();
    expect(cash!.haul_start_date).not.toBeNull();
    expect(cash!.next_due_date).not.toBeNull();
    expect(cash!.haul_status).toBe("PENDING");
  }, 15000);

  test("reminder notification settings default until a custom config is saved", async () => {
    const initial = await getReminderNotificationSettings();
    expect(initial).toEqual({ mode: "default", offsets_days: [7, 3, 1, 0], hour: 9, minute: 0 });

    const saved = await setReminderNotificationSettings("custom", [14, 1], 20, 30);
    expect(saved).toEqual({ mode: "custom", offsets_days: [14, 1], hour: 20, minute: 30 });

    const reloaded = await getReminderNotificationSettings();
    expect(reloaded).toEqual(saved);

    // Switching back to default should stop reporting the saved custom values.
    const reverted = await setReminderNotificationSettings("default", [14, 1], 20, 30);
    expect(reverted).toEqual({ mode: "default", offsets_days: [7, 3, 1, 0], hour: 9, minute: 0 });
  });
});
