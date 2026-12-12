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
jest.mock("expo-crypto", () => ({ randomUUID: () => "device-uuid-1" }));
// Server mode must never touch SQLite.
jest.mock("../../db", () => ({
  getDb: () => {
    throw new Error("SQLite used in server mode");
  },
}));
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

import * as svc from "../../transaction-service";

test("getAllTransactions maps rows and orders by local day then newest id", async () => {
  const day = (d: number) => new Date(2026, 2, d, 12).toISOString();
  reply([
    txnRow({ id: 3, occurred_at: day(9) }),
    txnRow({ id: 1, occurred_at: day(10) }),
    txnRow({ id: 2, occurred_at: day(10) }),
  ]);
  const list = await svc.getAllTransactions();
  expect(sig(calls[0])).toBe("GET /api/transactions");
  expect(list.map((t) => t.id)).toEqual([2, 1, 3]);
  expect(list[0]).toEqual({
    id: 2, type: "expense", amount: 12.5, occurred_at: day(10), description: "Lunch", note: null,
    tax_relief_category: null, assessment_year: null, category: "food", allocation_id: 11, applied_delta: -12.5,
    to_allocation_id: null, to_applied_delta: null, capture_source: null, capture_app: null, capture_hint: null,
    attention: null,
    liability_id: null, recurring_id: null, created_at: "2026-03-10T04:00:01.000Z", updated_at: "2026-03-10T04:00:01.000Z",
  });
  expect((list[0] as any).user_id).toBeUndefined();
  expect(list[0].attention).toBeNull();
});

test("getTransactionById returns null on 404", async () => {
  reply(txnRow({ id: 7, amount: "3.5" }));
  expect((await svc.getTransactionById(7))?.amount).toBe(3.5);
  expect(sig(calls[0])).toBe("GET /api/transactions/7");
  reply({ error: "transaction not found" }, 404);
  expect(await svc.getTransactionById(8)).toBeNull();
});

test("createTransaction posts the editable fields only", async () => {
  reply(txnRow(), 201);
  const t = await svc.createTransaction({
    type: "expense", amount: 12.5, occurred_at: "2026-03-10T04:00:00.000Z", description: "Lunch",
    category: "food", allocation_id: 11,
  });
  expect(sig(calls[0])).toBe("POST /api/transactions");
  expect(calls[0].body).toEqual({
    type: "expense", amount: 12.5, occurred_at: "2026-03-10T04:00:00.000Z", description: "Lunch", note: null,
    tax_relief_category: null, assessment_year: null, category: "food", allocation_id: 11, to_allocation_id: null,
    device_id: "device-uuid-1",
  });
  expect(t.applied_delta).toBe(-12.5);
});

test("createTransaction defaults occurred_at to now", async () => {
  reply(txnRow(), 201);
  await svc.createTransaction({ type: "income", amount: 1 });
  expect(calls[0].body.occurred_at).toMatch(/^\d{4}-\d{2}-\d{2}T/);
});

test("createTransaction sends commitment, repeat and capture ties only when set", async () => {
  reply(txnRow(), 201);
  await svc.createTransaction({ type: "expense", amount: 5 });
  for (const k of ["liability_id", "recurring_id", "capture_source", "capture_app", "capture_hint"]) {
    expect(calls[0].body).not.toHaveProperty(k);
  }
  reply(txnRow(), 201);
  await svc.createTransaction({
    type: "expense", amount: 5, liability_id: 3, recurring_id: 4, capture_source: "ios_shortcut", capture_app: "a", capture_hint: "h",
  });
  expect(calls[1].body).toMatchObject({ liability_id: 3, recurring_id: 4, capture_source: "ios_shortcut", capture_app: "a", capture_hint: "h" });
});

test("server errors surface with the server's message", async () => {
  reply({ error: "amount must be greater than zero" }, 400);
  await expect(svc.createTransaction({ type: "expense", amount: 0 })).rejects.toThrow("amount must be greater than zero");
});

test("updateTransaction patches only the given keys (null kept, undefined dropped)", async () => {
  reply(txnRow({ amount: 20, note: null }));
  const t = await svc.updateTransaction(1, { amount: 20, note: null, description: undefined, allocation_id: 12 });
  expect(sig(calls[0])).toBe("PATCH /api/transactions/1");
  expect(calls[0].body).toEqual({ amount: 20, note: null, allocation_id: 12 });
  expect(t?.amount).toBe(20);
});

test("updateTransaction on a missing transaction throws", async () => {
  reply({ error: "transaction not found" }, 404);
  await expect(svc.updateTransaction(99, { amount: 1 })).rejects.toThrow("transaction not found");
});

test("deleteTransaction", async () => {
  await svc.deleteTransaction(4);
  expect(sig(calls[0])).toBe("DELETE /api/transactions/4");
});
