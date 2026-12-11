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

import * as svc from "../../recurring-service";

const repeatRow = (over: any = {}) => ({
  id: 4, user_id: "u", type: "expense", amount: 54.9, description: "Netflix", category: "entertainment",
  allocation_id: 27, to_allocation_id: null, day_of_month: 5, frequency: "MONTHLY", next_due: "2027-01-05",
  status: "ACTIVE", created_at: "2026-12-01T00:00:00.000Z", updated_at: "2026-12-01T00:00:00.000Z", ...over,
});

test("repeatTransaction creates a repeat from the transaction id", async () => {
  reply(repeatRow(), 201);
  const r = await svc.repeatTransaction({ id: 9 } as any, "MONTHLY");
  expect(sig(calls[0])).toBe("POST /api/recurring");
  expect(calls[0].body).toEqual({ transaction_id: 9, frequency: "MONTHLY" });
  expect(r).toMatchObject({ id: 4, amount: 54.9, day_of_month: 5, frequency: "MONTHLY", next_due: "2027-01-05" });
  expect((r as any).user_id).toBeUndefined();
  reply(repeatRow({ frequency: "DAILY" }), 201);
  await svc.repeatMonthly({ id: 9 } as any);
  expect(calls[1].body.frequency).toBe("MONTHLY");
});

test("getRepeat / getRepeats / getDueRepeats", async () => {
  reply(repeatRow());
  expect((await svc.getRepeat(4))?.id).toBe(4);
  reply({ error: "recurring_transactions not found" }, 404);
  expect(await svc.getRepeat(5)).toBeNull();
  reply([repeatRow(), repeatRow({ id: 5 })]);
  expect((await svc.getRepeats()).map((r) => r.id)).toEqual([4, 5]);
  reply([repeatRow()]);
  await svc.getDueRepeats("2027-02-01");
  expect(sig(calls[3])).toBe("GET /api/recurring/due");
  expect(calls[3].headers["x-today"]).toBe("2027-02-01");
});

test("recordRepeat posts to /record and returns the transaction", async () => {
  reply(txnRow({ id: 30, recurring_id: 4 }), 201);
  const t = await svc.recordRepeat(4);
  expect(sig(calls[0])).toBe("POST /api/recurring/4/record");
  expect(t).toMatchObject({ id: 30, recurring_id: 4, amount: 12.5 });
  reply({ error: "recurring_transactions not found" }, 404);
  await expect(svc.recordRepeat(99)).rejects.toThrow("repeat not found");
});

test("skipRepeat sends `all`, and ignores a missing repeat like the device", async () => {
  reply(repeatRow());
  await svc.skipRepeat(4);
  await svc.skipRepeat(4, true);
  expect(calls.map(sig)).toEqual(["POST /api/recurring/4/skip", "POST /api/recurring/4/skip"]);
  expect(calls[0].body).toEqual({ all: false });
  expect(calls[1].body).toEqual({ all: true });
  reply({ error: "x" }, 404);
  await expect(svc.skipRepeat(99)).resolves.toBeUndefined();
});

test("stopRepeat", async () => {
  reply(repeatRow({ status: "STOPPED" }));
  await svc.stopRepeat(4);
  expect(sig(calls[0])).toBe("POST /api/recurring/4/stop");
  reply({ error: "x" }, 404);
  await expect(svc.stopRepeat(99)).resolves.toBeUndefined();
});

test("updateRepeat patches the repeat's fields", async () => {
  reply(repeatRow({ amount: 60, next_due: "2027-02-05" }));
  const r = await svc.updateRepeat(4, { amount: 60, next_due: "2027-02-05" });
  expect(sig(calls[0])).toBe("PATCH /api/recurring/4");
  expect(calls[0].body).toEqual({ amount: 60, next_due: "2027-02-05" });
  expect(r).toMatchObject({ id: 4, amount: 60, next_due: "2027-02-05" });
  reply({ error: "x" }, 404);
  await expect(svc.updateRepeat(99, { amount: 1 })).rejects.toThrow("repeat not found");
});

test("a 409 from the server (e.g. the repeat was just recorded elsewhere) surfaces as an error", async () => {
  reply({ error: "This repeat was just recorded" }, 409);
  await expect(svc.recordRepeat(4)).rejects.toThrow("This repeat was just recorded");
});
