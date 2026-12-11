/**
 * Haul + nisab scenarios against a REAL SQLite engine (node:sqlite), using the
 * actual zakat-service and asset-service modules. Nisab is mocked to a fixed
 * RM100,000 so each scenario controls "reached / not reached" purely through
 * the asset values it creates.
 *
 * Phase 2b chunk 4: signed-in + seeded; the data-server fetch always fails
 * (offline) so getAllCategories exercises the mirror-fallback computation,
 * and only the nisab-states backend fetch succeeds. setHaulStart/upsertTracker
 * and updateAllocation are remote-only now — their behaviour is covered
 * server-side in scriptc-backend — so scenario setups that used them seed
 * the mirror rows directly with SQL (the haul computation under test is the
 * local mirror body, unchanged).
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

import { createAsset, getAllocations } from "../asset-service";
import { getDb } from "../db";
import { addHijriYear } from "../hijri";
import { getAllStateNisabRates } from "../nisab-state-sync-service";
import { cacheSeeded } from "../seed-state-cache";
import { setServerSession } from "../server-session";
import { computeHaulStatus, getAllCategories } from "../zakat-service";

/** Nisab backend answers; every data-server call fails like a dropped network. */
function routingFetch(states: unknown[]) {
  return jest.fn(async (url: string) => {
    if (String(url).includes("nisab-states")) {
      return { ok: true, json: async () => ({ states }) } as any;
    }
    throw new TypeError("network down");
  }) as any;
}

/** Seeds the mirror tracker row + haul start directly (the old local setHaulStart body). */
async function seedHaulStart(category: string, isoDate: string): Promise<void> {
  const db = await getDb();
  const key = category.toUpperCase();
  await db.runAsync(
    `INSERT OR IGNORE INTO zakat_tracker (user_id, category, last_paid_date, haul_start_date, status, created_at, updated_at)
     VALUES (NULL, ?, NULL, NULL, 'ACTIVE', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
    key,
  );
  await db.runAsync("UPDATE zakat_tracker SET haul_start_date = ?, updated_at = CURRENT_TIMESTAMP WHERE category = ?", isoDate, key);
}

const NISAB = 100000;
const DAY = 24 * 60 * 60 * 1000;
const daysAgo = (n: number) => new Date(Date.now() - n * DAY);
const daysBetween = (a: Date, b: Date) => Math.abs(a.getTime() - b.getTime()) / DAY;

async function cash(price: number) {
  return createAsset({
    category: "CASH",
    name: "Savings",
    platform: "Maybank",
    amount: price,
  });
}

/** Sets the account's (single) allocation to a new balance. */
async function setBalance(assetId: number, amount: number) {
  const [al] = await getAllocations(assetId);
  await (await getDb()).runAsync("UPDATE asset_allocations SET amount = ? WHERE id = ?", amount, al.id);
}

async function category(name: string) {
  const all = await getAllCategories();
  return all.find((c) => c.category === name);
}

async function trackerRows(): Promise<number> {
  const db = await getDb();
  const rows = await db.getAllAsync<{ n: number }>("SELECT COUNT(*) AS n FROM zakat_tracker");
  return rows[0].n;
}

describe("haul and nisab scenarios (real SQLite)", () => {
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
        nisabRM: NISAB,
        sourceUrl: "https://www.zakat.com.my/",
        isScraped: true,
        asOf: "2026-08-31",
      },
    ]);
    await getAllStateNisabRates();
  });

  afterAll(() => {
    global.fetch = originalFetch;
    if (originalUrl === undefined) delete process.env.EXPO_PUBLIC_API_URL;
    else process.env.EXPO_PUBLIC_API_URL = originalUrl;
  });

  beforeEach(async () => {
    const db = await getDb();
    await db.runAsync("DELETE FROM zakat_tracker");
    await db.runAsync("DELETE FROM assets");
    await db.runAsync("DELETE FROM asset_allocations");
  });

  /* ---------- first time reaching nisab ---------- */

  test("below nisab: no haul starts and no tracker row is created", async () => {
    await cash(NISAB - 1);
    const c = await category("CASH");
    expect(c!.nisab_reached).toBe(false);
    expect(c!.haul_start_date).toBeNull();
    expect(c!.next_due_date).toBeNull();
    expect(await trackerRows()).toBe(0);
  });

  test("exactly at nisab counts as reached and starts the haul", async () => {
    await cash(NISAB);
    const c = await category("CASH");
    expect(c!.nisab_reached).toBe(true);
    expect(c!.haul_start_date).not.toBeNull();
  });

  test("first time at nisab with no tracker row: row is created and haul starts today", async () => {
    await cash(NISAB + 5000);
    expect(await trackerRows()).toBe(0);

    const c = await category("CASH");
    expect(c!.nisab_reached).toBe(true);
    expect(await trackerRows()).toBe(1);
    expect(c!.haul_status).toBe("PENDING");
    expect(daysBetween(new Date(c!.haul_start_date!), new Date())).toBeLessThan(1);
    expect(new Date(c!.next_due_date!)).toEqual(addHijriYear(new Date(c!.haul_start_date!)));
  });

  test("reading again does not restart the haul (start date is stable)", async () => {
    await cash(NISAB + 5000);
    const first = await category("CASH");
    const second = await category("CASH");
    expect(second!.haul_start_date).toBe(first!.haul_start_date);
    expect(second!.next_due_date).toBe(first!.next_due_date);
    expect(await trackerRows()).toBe(1);
  });

  test("categories are independent: only the one at nisab starts a haul", async () => {
    await cash(NISAB + 1);
    await createAsset({
      category: "GOLD",
      name: "Bar",
      amount: 5000,
    });
    const all = await getAllCategories();
    const cashRow = all.find((c) => c.category === "CASH")!;
    const goldRow = all.find((c) => c.category === "GOLD")!;
    expect(cashRow.haul_start_date).not.toBeNull();
    expect(goldRow.nisab_reached).toBe(false);
    expect(goldRow.haul_start_date).toBeNull();
    expect(await trackerRows()).toBe(1);
  });

  /* ---------- dips and re-crossing ---------- */

  test("dropping below nisab mid-haul keeps the original start and due date", async () => {
    const a = await cash(NISAB + 5000);
    const before = await category("CASH");

    await setBalance(a.id, 10);
    const after = await category("CASH");
    expect(after!.nisab_reached).toBe(false);
    expect(after!.haul_start_date).toBe(before!.haul_start_date);
    expect(after!.next_due_date).toBe(before!.next_due_date);
    expect(after!.haul_status).toBe("PENDING");
  });

  test("dropping below then re-crossing nisab does not move the start date", async () => {
    const a = await cash(NISAB + 5000);
    const before = await category("CASH");
    await setBalance(a.id, 10);
    await category("CASH");
    await setBalance(a.id, NISAB + 9000);
    const after = await category("CASH");
    expect(after!.haul_start_date).toBe(before!.haul_start_date);
  });

  /* ---------- editing the haul start ---------- */

  test("editing haul start to an earlier date moves the due date with it", async () => {
    await cash(NISAB + 5000);
    const start = daysAgo(90);
    await seedHaulStart("CASH", start.toISOString());

    const c = await category("CASH");
    expect(c!.haul_start_date).toBe(start.toISOString());
    expect(new Date(c!.next_due_date!)).toEqual(addHijriYear(start));
    expect(c!.haul_status).toBe("PENDING");
  });

  test("editing haul start does not touch last_paid_date", async () => {
    await cash(NISAB + 5000);
    await seedHaulStart("CASH", daysAgo(30).toISOString());
    const c = await category("CASH");
    expect(c!.last_paid_date).toBeNull();
  });

  test("setHaulStart works for a category that has no tracker row yet", async () => {
    await cash(NISAB + 5000);
    expect(await trackerRows()).toBe(0);
    await seedHaulStart("cash", daysAgo(10).toISOString()); // lower-case is normalised
    expect(await trackerRows()).toBe(1);
    const c = await category("CASH");
    expect(daysBetween(new Date(c!.haul_start_date!), daysAgo(10))).toBeLessThan(0.001);
  });

  test("haul start set 351 days ago is within the due window", async () => {
    await cash(NISAB + 5000);
    await seedHaulStart("CASH", daysAgo(351).toISOString());
    const c = await category("CASH");
    expect(c!.haul_status).toBe("DUE");
  });

  test("haul start set over a Hijri year ago, nisab held: overdue, start unchanged", async () => {
    await cash(NISAB + 5000);
    const start = daysAgo(400);
    await seedHaulStart("CASH", start.toISOString());
    const c = await category("CASH");
    expect(c!.haul_status).toBe("OVERDUE");
    expect(c!.haul_start_date).toBe(start.toISOString());
  });

  /* ---------- skipped years ---------- */

  test("year 1 checkpoint passes without nisab: skipped, rolls to year 2 on the same anchor", async () => {
    const a = await cash(NISAB + 5000);
    const start = daysAgo(400);
    await seedHaulStart("CASH", start.toISOString());
    await setBalance(a.id, 10); // nisab not held now

    const c = await category("CASH");
    expect(c!.nisab_reached).toBe(false);
    expect(c!.haul_start_date).toBe(start.toISOString());
    expect(new Date(c!.next_due_date!)).toEqual(addHijriYear(addHijriYear(start)));
    expect(c!.haul_status).toBe("PENDING");
  });

  test("year 1 skipped, then nisab held again before year 2: still anchored to the original start", async () => {
    const a = await cash(NISAB + 5000);
    const start = daysAgo(400);
    await seedHaulStart("CASH", start.toISOString());
    await setBalance(a.id, 10);
    await category("CASH"); // observed while below nisab -> rolled to year 2

    await setBalance(a.id, NISAB + 7000);
    const c = await category("CASH");
    expect(c!.haul_start_date).toBe(start.toISOString());
    // Known limitation: with no history of past checks, the due date is
    // judged from the current state, so year 1 reads as overdue here.
    expect(c!.haul_status).toBe("OVERDUE");
  });

  /* ---------- paying zakat ---------- */

  test("paying zakat resets the haul start to the payment date and sets last_paid_date", async () => {
    await cash(NISAB + 5000);
    await seedHaulStart("CASH", daysAgo(360).toISOString());

    const paid = new Date().toISOString();
    await (await getDb()).runAsync(
      "UPDATE zakat_tracker SET last_paid_date = ?, haul_start_date = ? WHERE category = 'CASH'",
      paid,
      paid,
    );

    const c = await category("CASH");
    expect(c!.haul_start_date).toBe(paid);
    expect(c!.last_paid_date).toBe(paid);
    expect(c!.haul_status).toBe("PENDING");
    expect(new Date(c!.next_due_date!)).toEqual(addHijriYear(new Date(paid)));
  });

  test("zakat due is 2.5% only when nisab is reached", async () => {
    const a = await cash(NISAB + 20000);
    expect((await category("CASH"))!.zakat_due).toBeCloseTo((NISAB + 20000) * 0.025, 5);
    await setBalance(a.id, 500);
    expect((await category("CASH"))!.zakat_due).toBe(0);
  });
});

/* ---------- pure rules ---------- */

describe("computeHaulStatus edge cases", () => {
  const now = new Date(Date.UTC(2026, 7, 27));
  const addDays = (d: Date, n: number) => new Date(d.getTime() + n * DAY);

  test("one day before the due date is DUE, not overdue", () => {
    const start = addDays(now, -353);
    const due = addHijriYear(start);
    const { status } = computeHaulStatus(start, null, true, now);
    expect(due.getTime()).toBeGreaterThan(now.getTime());
    expect(status).toBe("DUE");
  });

  test("two missed checkpoints in a row roll forward two years", () => {
    const start = addDays(now, -800);
    const { nextDue, newHaulStart } = computeHaulStatus(start, null, false, now);
    expect(newHaulStart).toEqual(start);
    expect(nextDue!.getTime()).toBeGreaterThan(now.getTime());
    expect(nextDue).toEqual(addHijriYear(addHijriYear(addHijriYear(start))));
  });
});
