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
// Server mode must never touch SQLite or the BNM price feed.
jest.mock("../../db", () => ({
  getDb: () => {
    throw new Error("SQLite used in server mode");
  },
}));
const mockGram = jest.fn(async () => 400);
jest.mock("../../nisab", () => ({ pricePerGram: () => mockGram() }));

import { setDataSource } from "../../data-source";
import { cacheSeeded } from "../../seed-state-cache";
import { setServerSession } from "../../server-session";
import * as svc from "../../asset-service";

type Call = { url: string; method: string; body: any; headers: Record<string, string> };
let calls: Call[] = [];
let responses: { status: number; body?: unknown }[] = [];

beforeAll(async () => {
  process.env.EXPO_PUBLIC_DATA_API_URL = "http://srv.test";
  await setDataSource("server");
  await setServerSession({ token: "key-1", userId: "u_1", email: "me@example.com" });
  await cacheSeeded(true);
});
beforeEach(() => {
  calls = [];
  responses = [];
  mockGram.mockClear();
  (global as any).fetch = jest.fn(async (url: string, init: any) => {
    calls.push({ url, method: init.method, body: init.body ? JSON.parse(init.body) : undefined, headers: init.headers });
    const r = responses.shift() ?? { status: 204 };
    return {
      ok: r.status < 400,
      status: r.status,
      text: async () => (r.body === undefined ? "" : JSON.stringify(r.body)),
    };
  });
});
const reply = (body: unknown, status = 200) => responses.push({ status, body });
const path = (c: Call) => c.url.replace("http://srv.test", "");

const accountRow = (over: any = {}) => ({
  id: 5, user_id: "u", platform: "Maybank", category: "CASH", name: "Savings", note: null, status: "ACTIVE",
  created_at: "2026-01-01T00:00:00.000Z", updated_at: "2026-01-02T00:00:00.000Z", sort_order: 1,
  price: 1, allocation_count: 9, not_mine_total: 0, profit_percent: null, categories: [], ...over,
});
const allocRow = (over: any = {}) => ({
  id: 11, user_id: "u", asset_id: 5, label: "Main", amount: 100, is_mine: 1, category: "cash", quantity: null,
  unit: null, cost_basis: null, is_zakatable: 1, use_live_gold_price: 0, note: null, is_default: 1,
  created_at: "2026-01-01T00:00:00.000Z", updated_at: "2026-01-02T00:00:00.000Z", ...over,
});

test("every call carries the session key, timezone and today headers", async () => {
  reply([]);
  await svc.getAssetHistory(5);
  expect(calls[0].headers.authorization).toBe("Bearer key-1");
  expect(calls[0].headers["x-user-id"]).toBeUndefined();
  expect(calls[0].headers["x-tz-offset"]).toBeDefined();
  expect(calls[0].headers["x-today"]).toMatch(/^\d{4}-\d{2}-\d{2}$/);
});

test("getAssetHistory maps rows", async () => {
  reply([{ id: "3", asset_id: 5, quantity: null, price: "12.5", recorded_at: "2026-01-01T00:00:00.000Z", user_id: "u" }]);
  const h = await svc.getAssetHistory(5);
  expect(path(calls[0])).toBe("/api/assets/5/history");
  expect(h).toEqual([{ id: 3, asset_id: 5, quantity: null, price: 12.5, recorded_at: "2026-01-01T00:00:00.000Z" }]);
});

test("getAllAssets rebuilds the account totals from the allocations, in id order", async () => {
  reply([accountRow({ id: 9, name: "B" }), accountRow({ id: 5, name: "A" })]);
  reply([
    allocRow({ id: 1, asset_id: 5, amount: 100, cost_basis: 80 }),
    allocRow({ id: 2, asset_id: 5, amount: 40, is_mine: 0, category: "GOLD" }),
  ]);
  const list = await svc.getAllAssets();
  expect(calls.map((c) => `${c.method} ${path(c)}`).sort()).toEqual(["GET /api/assets", "GET /api/assets/allocations"]);
  expect(list.map((a) => a.id)).toEqual([5, 9]);
  expect(list[0]).toEqual({
    id: 5, name: "A", platform: "Maybank", note: null, status: "ACTIVE",
    created_at: "2026-01-01T00:00:00.000Z", updated_at: "2026-01-02T00:00:00.000Z", sort_order: 1,
    price: 100, allocation_count: 2, not_mine_total: 40, profit_percent: 25, categories: ["CASH", "GOLD"],
  });
  expect(list[1].allocation_count).toBe(0);
  expect(mockGram).not.toHaveBeenCalled();
});

test("live gold lines are valued from quantity x today's gram price on top of the server rows", async () => {
  reply([accountRow()]);
  reply([allocRow({ category: "GOLD", amount: 1, quantity: 10, use_live_gold_price: 1 })]);
  const [a] = await svc.getAllAssets();
  expect(mockGram).toHaveBeenCalledTimes(1);
  expect(a.price).toBe(4000);
});

test("getAssetById fetches the account and its allocations; 404 gives null", async () => {
  reply(accountRow());
  reply([allocRow()]);
  const a = await svc.getAssetById(5);
  expect(calls.map(path)).toEqual(["/api/assets/5", "/api/assets/5/allocations"]);
  expect(a?.price).toBe(100);
  reply({ error: "account not found" }, 404);
  expect(await svc.getAssetById(99)).toBeNull();
});

test("createAsset posts the form and reloads the account", async () => {
  reply(accountRow(), 201);
  reply(accountRow());
  reply([allocRow({ amount: 250 })]);
  const a = await svc.createAsset({ name: "Savings", platform: "Maybank", amount: 250, category: "CASH" });
  expect(calls[0]).toMatchObject({ method: "POST", url: "http://srv.test/api/assets" });
  expect(calls[0].body).toMatchObject({ name: "Savings", platform: "Maybank", amount: 250, category: "CASH" });
  expect(a.price).toBe(250);
});

test("a server validation error surfaces as an Error with the server's message", async () => {
  reply({ error: "account name is required" }, 400);
  await expect(svc.createAsset({ name: " " })).rejects.toThrow("account name is required");
});

test("updateAsset patches then reloads", async () => {
  reply(accountRow({ name: "New" }));
  reply(accountRow({ name: "New" }));
  reply([]);
  const a = await svc.updateAsset(5, { name: "New", note: null });
  expect(calls[0]).toMatchObject({ method: "PATCH", body: { name: "New", note: null } });
  expect(path(calls[0])).toBe("/api/assets/5");
  expect(a.name).toBe("New");
  expect(a.price).toBe(0);
});

test("deleteAsset / deleteAllocation / setDefaultAllocation / reorderAssets", async () => {
  await svc.deleteAsset(5);
  await svc.deleteAllocation(11);
  await svc.setDefaultAllocation(11);
  await svc.reorderAssets([3, 1, 2]);
  expect(calls.map((c) => `${c.method} ${path(c)}`)).toEqual([
    "DELETE /api/assets/5",
    "DELETE /api/assets/allocations/11",
    "POST /api/assets/allocations/11/default",
    "PUT /api/assets/order",
  ]);
  expect(calls[3].body).toEqual({ ids: [3, 1, 2] });
});

test("getAllocations / getAllAllocations map flags and account names", async () => {
  reply([allocRow({ is_mine: 0, is_zakatable: 0, is_default: 0 })]);
  const [a] = await svc.getAllocations(5);
  expect(path(calls[0])).toBe("/api/assets/5/allocations");
  expect(a).toEqual({
    id: 11, asset_id: 5, label: "Main", category: "CASH", amount: 100, quantity: null, unit: null, cost_basis: null,
    is_zakatable: false, is_mine: false, use_live_gold_price: false, note: null, is_default: false,
    created_at: "2026-01-01T00:00:00.000Z", updated_at: "2026-01-02T00:00:00.000Z",
  });
  reply([{ ...allocRow(), account_name: "Savings", account_platform: null }]);
  const [b] = await svc.getAllAllocations();
  expect(path(calls[1])).toBe("/api/assets/allocations");
  expect(b).toMatchObject({ id: 11, account_name: "Savings", account_platform: null, is_mine: true });
});

test("addAllocation / updateAllocation send the fields and map the row", async () => {
  reply(allocRow({ id: 12, amount: 30 }), 201);
  const a = await svc.addAllocation({ asset_id: 5, label: "Pot", category: "CASH", amount: 30 });
  expect(calls[0]).toMatchObject({ method: "POST", body: { asset_id: 5, label: "Pot", category: "CASH", amount: 30 } });
  expect(a.id).toBe(12);
  reply(allocRow({ amount: 60, is_mine: 0 }));
  const u = await svc.updateAllocation(11, { amount: 60, is_mine: false });
  expect(calls[1]).toMatchObject({ method: "PATCH", body: { amount: 60, is_mine: false } });
  expect(path(calls[1])).toBe("/api/assets/allocations/11");
  expect(u.is_mine).toBe(false);
});

test("adjustAllocationBalance posts the delta once and returns whether the server applied it", async () => {
  reply({ applied: true });
  expect(await svc.adjustAllocationBalance(11, -0.2)).toBe(true);
  expect(calls[0]).toMatchObject({ method: "POST", body: { delta: -0.2 } });
  expect(path(calls[0])).toBe("/api/assets/allocations/11/adjust");
  reply({ applied: false });
  expect(await svc.adjustAllocationBalance(99, 5)).toBe(false);
  // nothing to send for a zero or non-finite delta
  expect(await svc.adjustAllocationBalance(11, 0)).toBe(false);
  expect(await svc.adjustAllocationBalance(11, NaN)).toBe(false);
  expect(calls).toHaveLength(2);
});

test("setAccountTotal posts the total and returns the delta", async () => {
  reply({ delta: -12.5 });
  expect(await svc.setAccountTotal(5, 100, 11)).toBe(-12.5);
  expect(calls[0]).toMatchObject({ method: "POST", body: { total: 100, allocation_id: 11 } });
  expect(path(calls[0])).toBe("/api/assets/5/total");
  await expect(svc.setAccountTotal(5, NaN, 11)).rejects.toThrow("total must be a number");
});

test("moveBetweenAllocations validates then posts", async () => {
  await svc.moveBetweenAllocations(1, 2, 10.004);
  expect(calls[0]).toMatchObject({ method: "POST", body: { from_id: 1, to_id: 2, amount: 10 } });
  expect(path(calls[0])).toBe("/api/assets/allocations/move");
  await expect(svc.moveBetweenAllocations(1, 1, 5)).rejects.toThrow("pick two different lines");
  await expect(svc.moveBetweenAllocations(1, 2, 0)).rejects.toThrow("amount must be more than zero");
});
