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

import { resolveNisab } from "../nisab-resolver";
import { invalidateStateNisabCache } from "../nisab-state-sync-service";
import { STATIC_NISAB_FALLBACK } from "../nisab-static-fallback";

const originalFetch = global.fetch;
const originalUrl = process.env.EXPO_PUBLIC_DATA_API_URL;

beforeEach(() => {
  mockStore.clear();
  invalidateStateNisabCache();
});

afterEach(() => {
  global.fetch = originalFetch;
  if (originalUrl === undefined) delete process.env.EXPO_PUBLIC_DATA_API_URL;
  else process.env.EXPO_PUBLIC_DATA_API_URL = originalUrl;
  invalidateStateNisabCache();
});

function mockBackendStates(states: object[]) {
  process.env.EXPO_PUBLIC_DATA_API_URL = "https://api.example.com";
  global.fetch = jest.fn().mockResolvedValue({
    ok: true,
    json: async () => ({ states }),
  }) as any;
}

async function seedLocation(state: string): Promise<void> {
  const db = await require("../db").getDb();
  await db.runAsync(
    `INSERT INTO user_location (id, state_key, method, raw_region, detected_at) VALUES (1, ?, 'gps', ?, ?)
     ON CONFLICT(id) DO UPDATE SET state_key = excluded.state_key, raw_region = excluded.raw_region, detected_at = excluded.detected_at`,
    state,
    state,
    new Date().toISOString(),
  );
}

// The static local fallback (nisab-static-fallback.ts) now covers all 14
// states plus PPZ, so with no location detected and no backend reachable,
// resolveNisab still finds PPZ's static figure rather than coming up empty
// — "unavailable" is reserved for the (no longer normally reachable) case
// where even that local snapshot has nothing.
test("falls back to PPZ's static figure when no location has ever been detected", async () => {
  global.fetch = jest.fn().mockRejectedValue(new Error("network down")) as any;
  const result = await resolveNisab();
  const ppz = STATIC_NISAB_FALLBACK.find((r) => r.state === "wp_kl_putrajaya_labuan")!;
  expect(result.nisabRM).toBe(ppz.nisabRM);
  expect(result.source).toEqual({ kind: "ppz_fallback", sourceUrl: ppz.sourceUrl, asOf: ppz.asOf });
});

test("resolves the detected state's static fallback rate when the backend isn't reachable", async () => {
  await seedLocation("johor");
  delete process.env.EXPO_PUBLIC_DATA_API_URL;
  global.fetch = jest.fn().mockRejectedValue(new Error("network down")) as any;

  const result = await resolveNisab();
  const johor = STATIC_NISAB_FALLBACK.find((r) => r.state === "johor")!;
  expect(result.nisabRM).toBe(johor.nisabRM);
  expect(result.source).toMatchObject({ kind: "state", state: "johor", sourceUrl: johor.sourceUrl });
});

test("uses the state's scraped rate (isScraped: true) when the backend has one for the detected state", async () => {
  await seedLocation("johor");
  mockBackendStates([
    { state: "johor", zakatAgency: "MAIJ", nisabRM: 45825.48, sourceUrl: "https://www.maij.gov.my/", isScraped: true, asOf: "2026-08-31" },
  ]);

  const result = await resolveNisab();
  expect(result.nisabRM).toBe(45825.48);
  expect(result.source).toMatchObject({ kind: "state", state: "johor", sourceUrl: "https://www.maij.gov.my/" });
});

test("uses the AI-fallback rate (isScraped: false) for the detected state when that's all the backend has for it", async () => {
  await seedLocation("kelantan");
  mockBackendStates([
    { state: "kelantan", zakatAgency: "MAIK", nisabRM: 37401, isScraped: false, asOf: "2026-08" },
  ]);

  const result = await resolveNisab();
  expect(result.nisabRM).toBe(37401);
  expect(result.source).toMatchObject({ kind: "ai_fallback", state: "kelantan" });
});

// "perlis" has no live-scraped backend entry here, but the local static
// fallback (nisab-static-fallback.ts) has a figure for every one of the 14
// states, so the detected state itself resolves rather than falling all the
// way through to PPZ — PPZ-fallback is only reached today for a detected
// state genuinely missing from that local snapshot, which no longer happens
// for any real MalaysiaStateKey.
test("resolves the detected state's static fallback rate even when the backend only has PPZ", async () => {
  await seedLocation("perlis");
  mockBackendStates([
    { state: "wp_kl_putrajaya_labuan", zakatAgency: "PPZ-MAIWP", nisabRM: 33996, sourceUrl: "https://www.zakat.com.my/", isScraped: true, asOf: "2026-08-31" },
  ]);

  const result = await resolveNisab();
  const perlis = STATIC_NISAB_FALLBACK.find((r) => r.state === "perlis")!;
  expect(result.nisabRM).toBe(perlis.nisabRM);
  expect(result.source).toMatchObject({ state: "perlis" });
});

test("resolves the detected state's static fallback rate when the backend has nothing at all", async () => {
  await seedLocation("perlis");
  mockBackendStates([]);

  const result = await resolveNisab();
  const perlis = STATIC_NISAB_FALLBACK.find((r) => r.state === "perlis")!;
  expect(result.nisabRM).toBe(perlis.nisabRM);
  expect(result.source).toMatchObject({ state: "perlis" });
});

test("allowNetwork: false never fetches, and uses the persisted backend rates once the in-memory cache is gone", async () => {
  mockBackendStates([
    { state: "wp_kl_putrajaya_labuan", zakatAgency: "PPZ-MAIWP", nisabRM: 77777, isScraped: true, asOf: "2026-08-31" },
  ]);
  await seedLocation("wp_kl_putrajaya_labuan");
  await resolveNisab(); // normal path: fetches and persists
  await new Promise((r) => setTimeout(r, 20)); // persistence is fire-and-forget

  invalidateStateNisabCache(); // simulates a fresh process
  global.fetch = jest.fn() as any;
  const result = await resolveNisab({ allowNetwork: false });
  expect(global.fetch).not.toHaveBeenCalled();
  expect(result.nisabRM).toBe(77777);
});
