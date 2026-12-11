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
// Server mode must never touch SQLite.
jest.mock("../../db", () => ({
  getDb: () => {
    throw new Error("SQLite used in server mode");
  },
}));
import { setDataSource } from "../../data-source";
import { cacheSeeded } from "../../seed-state-cache";
import { setServerSession } from "../../server-session";

type Call = { url: string; method: string; body: any; headers: Record<string, string> };
let calls: Call[] = [];
let responses: { status: number; body?: unknown }[] = [];
const reply = (body: unknown, status = 200) => responses.push({ status, body });
const path = (c: Call) => c.url.replace("http://srv.test", "");
const sig = (c: Call) => `${c.method} ${path(c)}`;

beforeAll(async () => {
  process.env.EXPO_PUBLIC_DATA_API_URL = "http://srv.test";
  await setDataSource("server");
  // Signed-in + seeded: writes dispatch remote-first unconditionally (phase 2b chunk 4).
  await setServerSession({ token: "tok", userId: "u1", email: "me@example.com" });
  await cacheSeeded(true);
});
beforeEach(() => {
  calls = [];
  responses = [];
  (global as any).fetch = jest.fn(async (url: string, init: any) => {
    calls.push({ url, method: init.method, body: init.body ? JSON.parse(init.body) : undefined, headers: init.headers });
    const r = responses.shift() ?? { status: 204 };
    return { ok: r.status < 400, status: r.status, text: async () => (r.body === undefined ? "" : JSON.stringify(r.body)) };
  });
});

const txnRow = (over: any = {}) => ({
  id: 1, user_id: "u", type: "expense", amount: 12.5, occurred_at: "2026-03-10T04:00:00.000Z", description: "Lunch",
  note: null, tax_relief_category: null, assessment_year: null, category: "food", allocation_id: 11,
  applied_delta: -12.5, to_allocation_id: null, to_applied_delta: null, capture_source: null, capture_app: null,
  capture_hint: null, attention: null, liability_id: null, recurring_id: null,
  created_at: "2026-03-10T04:00:01.000Z", updated_at: "2026-03-10T04:00:01.000Z", ...over,
});

import * as pm from "../../payment-matching";
// Retirement phase 2b chunk 3: the alert-side matching wrappers
// (findPlannedTwin/markConfirmedByAlert) are gone from local/payment-matching
// — the server runs them during capture ingest — so those cases exercise the
// remote module directly; findCapturedTwin/linkTransaction still go through
// the local wrappers above.
import * as remotePm from "../payment-matching";

const accounts = [
  { allocation_id: 11, asset_id: 1 },
  { allocation_id: 12, asset_id: 2 },
  { allocation_id: 13, asset_id: 3 },
];
const at = "2026-03-10T04:00:00.000Z";
const daysAway = (d: number) => new Date(new Date(at).getTime() + d * 86_400_000).toISOString();

/** accounts first, then the transaction list. */
function seed(rows: any[]) {
  reply(accounts);
  reply(rows);
}

test("findCapturedTwin picks the closest captured payment of the same amount and account", async () => {
  seed([
    txnRow({ id: 1, capture_source: "android_notification", occurred_at: daysAway(2) }),
    txnRow({ id: 2, capture_source: "android_notification", occurred_at: daysAway(1) }),
    txnRow({ id: 3, capture_source: "android_notification", occurred_at: daysAway(1), amount: 99 }),
    txnRow({ id: 4, capture_source: "android_notification", occurred_at: daysAway(4) }),
  ]);
  const twin = await pm.findCapturedTwin({ type: "expense", amount: 12.5, asset: 1, around: at });
  expect(calls.map(sig)).toEqual(["GET /api/capture/accounts", "GET /api/transactions"]);
  expect(twin?.id).toBe(2);
});

test("findCapturedTwin ignores hand-recorded, linked, other-account and other-direction rows", async () => {
  seed([
    txnRow({ id: 1 }), // not captured
    txnRow({ id: 2, capture_source: "x", liability_id: 5 }),
    txnRow({ id: 3, capture_source: "x", recurring_id: 5 }),
    txnRow({ id: 4, capture_source: "x", allocation_id: 12 }), // another account
    txnRow({ id: 5, capture_source: "x", type: "income" }),
  ]);
  expect(await pm.findCapturedTwin({ type: "expense", amount: 12.5, asset: 1, around: at })).toBeNull();
});

test("findCapturedTwin accepts an alert that found no account", async () => {
  seed([txnRow({ id: 6, capture_source: "x", allocation_id: null })]);
  expect((await pm.findCapturedTwin({ type: "expense", amount: 12.5, asset: 1, around: at }))?.id).toBe(6);
});

test("findCapturedTwin for a transfer matches a transfer, the out alert or the in alert", async () => {
  seed([txnRow({ id: 1, type: "transfer", capture_source: "x", allocation_id: 11, to_allocation_id: 12, category: null })]);
  expect((await pm.findCapturedTwin({ type: "transfer", amount: 12.5, asset: 1, toAsset: 2, around: at }))?.id).toBe(1);
  seed([txnRow({ id: 2, type: "expense", capture_source: "x", allocation_id: 11 })]);
  expect((await pm.findCapturedTwin({ type: "transfer", amount: 12.5, asset: 1, toAsset: 2, around: at }))?.id).toBe(2);
  seed([txnRow({ id: 3, type: "income", capture_source: "x", allocation_id: 12 })]);
  expect((await pm.findCapturedTwin({ type: "transfer", amount: 12.5, asset: 1, toAsset: 2, around: at }))?.id).toBe(3);
  seed([txnRow({ id: 4, type: "income", capture_source: "x", allocation_id: 13 })]);
  expect(await pm.findCapturedTwin({ type: "transfer", amount: 12.5, asset: 1, toAsset: 2, around: at })).toBeNull();
});

test("findPlannedTwin finds a hand-recorded payment (linked to a commitment or repeat) without an alert yet", async () => {
  seed([
    txnRow({ id: 1 }), // plain hand-recorded, not linked
    txnRow({ id: 2, liability_id: 4, capture_source: "x" }), // already confirmed by an alert
    txnRow({ id: 3, recurring_id: 9 }),
  ]);
  expect((await remotePm.findPlannedTwin("expense", 12.5, 11, at))?.id).toBe(3);
});

test("findPlannedTwin: a hand-recorded transfer takes its out alert (expense) or in alert (income)", async () => {
  seed([txnRow({ id: 1, type: "transfer", recurring_id: 2, allocation_id: 11, to_allocation_id: 12, capture_source: "x" })]);
  expect((await remotePm.findPlannedTwin("expense", 12.5, 11, at))?.id).toBe(1);
  seed([txnRow({ id: 1, type: "transfer", recurring_id: 2, allocation_id: 11, to_allocation_id: 12 })]);
  expect((await remotePm.findPlannedTwin("income", 12.5, 12, at))?.id).toBe(1);
  seed([txnRow({ id: 1, type: "transfer", recurring_id: 2, allocation_id: 11, to_allocation_id: 12 })]);
  expect(await remotePm.findPlannedTwin("income", 12.5, null, at)).toBeNull();
});

test("linkTransaction posts only the ids given; markConfirmedByAlert posts the alert", async () => {
  reply({ id: 1 });
  await pm.linkTransaction(1, { liability_id: 2 });
  expect(calls[0]).toMatchObject({ method: "POST", body: { liability_id: 2 } });
  expect(calls[0].url).toContain("/api/transactions/1/link");
  expect(calls[0].body).not.toHaveProperty("recurring_id");
  reply({ id: 1 });
  await pm.linkTransaction(1, { recurring_id: 5 });
  expect(calls[1].body).toEqual({ recurring_id: 5 });
  await pm.linkTransaction(1, {});
  expect(calls).toHaveLength(2);
  reply({ id: 1 });
  await remotePm.markConfirmedByAlert(1, "notification", "my.bank", null);
  expect(calls[2]).toMatchObject({ method: "POST", body: { source: "notification", app: "my.bank", hint: null } });
  expect(calls[2].url).toContain("/api/transactions/1/capture");
});
