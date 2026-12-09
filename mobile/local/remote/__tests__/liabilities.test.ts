jest.mock("expo-secure-store", () => ({
  getItemAsync: async () => null,
  setItemAsync: async () => {},
  deleteItemAsync: async () => {},
}));
jest.mock("expo-constants", () => ({ __esModule: true, default: { expoConfig: { extra: {} } } }));

import {
  applyLiabilityMatch,
  canUnsettle,
  createLiability,
  deleteLiability,
  getAllLiabilities,
  getLiabilityById,
  payLiability,
  previousFieldsOf,
  resettleLiability,
  settleLiability,
  undoLiabilityMatch,
  unsettleLiability,
  updateLiability,
} from "../liabilities";

type Call = { url: string; method: string; body: any };
let calls: Call[];
let responder: (c: Call) => { status?: number; json?: any };

beforeEach(() => {
  process.env.EXPO_PUBLIC_DATA_API_URL = "http://srv:3000";
  calls = [];
  responder = () => ({ json: {} });
  (global as any).fetch = jest.fn(async (url: string, init: any) => {
    const c = { url: url.replace("http://srv:3000", ""), method: init.method, body: init.body ? JSON.parse(init.body) : undefined };
    calls.push(c);
    const r = responder(c);
    const status = r.status ?? 200;
    return { status, ok: status < 400, text: async () => (r.json === undefined ? "" : JSON.stringify(r.json)) };
  });
});

const liab = (over: any = {}) => ({
  id: 5, user_id: "u", category: "debt", name: "Car loan", total_balance: 1000, monthly_payment: 300, status: "ACTIVE",
  reminder_id: 8, pay_from_asset_id: null, created_at: "2026-01-01T00:00:00.000Z", updated_at: "2026-01-02T00:00:00.000Z",
  reminder_due_date: "2026-02-01", reminder_status: "ACTIVE", remaining_month: 4, ...over,
});
const txn = (over: any = {}) => ({
  id: 11, user_id: "u", type: "expense", amount: 300, occurred_at: "2026-01-05T00:00:00.000Z", description: "Car loan", note: null,
  tax_relief_category: null, assessment_year: null, category: "debt", allocation_id: 2, applied_delta: -300, to_allocation_id: null,
  to_applied_delta: null, capture_source: null, capture_app: null, capture_hint: null, attention: null, liability_id: 5, recurring_id: null,
  created_at: "2026-01-05T00:00:00.000Z", updated_at: "2026-01-05T00:00:00.000Z", ...over,
});

test("getAllLiabilities maps the server row to the device shape", async () => {
  responder = () => ({ json: [liab()] });
  const [l] = await getAllLiabilities();
  expect(calls[0]).toMatchObject({ url: "/api/liabilities", method: "GET" });
  expect(l).toEqual({
    id: 5, user_id: undefined, category: "debt", name: "Car loan", total_balance: 1000, monthly_payment: 300, remaining_month: 4,
    status: "ACTIVE", reminder_id: 8, pay_from_asset_id: null, reminder_due_date: "2026-02-01", reminder_status: "ACTIVE",
    created_at: "2026-01-01T00:00:00.000Z", updated_at: "2026-01-02T00:00:00.000Z",
  });
});

test("nulls: no reminder, null balance, null name", async () => {
  responder = () => ({ json: liab({ reminder_id: null, reminder_due_date: null, reminder_status: null, total_balance: null, name: null }) });
  const l = (await getLiabilityById(5))!;
  expect(l).toMatchObject({ reminder_id: null, reminder_due_date: null, reminder_status: null, total_balance: null, name: "" });
});

test("getLiabilityById null on 404", async () => {
  responder = () => ({ status: 404, json: { error: "liabilities not found" } });
  expect(await getLiabilityById(1)).toBeNull();
});

test("createLiability posts fields (+reminder date only when truthy)", async () => {
  responder = () => ({ status: 201, json: liab() });
  await createLiability({ name: "Car loan", category: "debt", total_balance: 1000, monthly_payment: 300, reminder_due_date: "2026-02-01" });
  expect(calls[0]).toMatchObject({ url: "/api/liabilities", method: "POST", body: { name: "Car loan", category: "debt", total_balance: 1000, monthly_payment: 300, reminder_due_date: "2026-02-01" } });
  await createLiability({ name: "Rent", category: "commitment" });
  expect(calls[1].body).toEqual({ name: "Rent", category: "commitment", total_balance: 0, monthly_payment: 0 });
});

test("updateLiability patches, keeps null reminder_due_date, 404 throws", async () => {
  responder = () => ({ json: liab() });
  await updateLiability(5, { status: "INACTIVE", reminder_due_date: null, pay_from_asset_id: 3 });
  expect(calls[0]).toMatchObject({ url: "/api/liabilities/5", method: "PATCH", body: { status: "INACTIVE", reminder_due_date: null, pay_from_asset_id: 3 } });
  responder = () => ({ status: 404, json: { error: "liabilities not found" } });
  await expect(updateLiability(5, { name: "x" })).rejects.toThrow("liability not found");
});

test("deleteLiability", async () => {
  responder = () => ({ status: 204 });
  await deleteLiability(5);
  expect(calls[0]).toMatchObject({ url: "/api/liabilities/5", method: "DELETE" });
});

test("payLiability posts to /pay and maps the transaction", async () => {
  responder = () => ({ status: 201, json: txn() });
  const t = await payLiability(5, { amount: 300, assetId: 2, paidAt: "2026-01-05T00:00:00.000Z" });
  expect(calls[0]).toMatchObject({ url: "/api/liabilities/5/pay", method: "POST", body: { amount: 300, asset_id: 2, paid_at: "2026-01-05T00:00:00.000Z" } });
  expect(t).toMatchObject({ id: 11, liability_id: 5, category: "debt", allocation_id: 2, applied_delta: -300 });
  expect(Object.keys(t)).not.toContain("attention");
  await payLiability(5, { amount: 10, assetId: null });
  expect(calls[1].body).toEqual({ amount: 10, asset_id: null });
  await expect(payLiability(5, { amount: 0, assetId: null })).rejects.toThrow("amount must be greater than zero");
  responder = () => ({ status: 404, json: { error: "liabilities not found" } });
  await expect(payLiability(5, { amount: 5, assetId: null })).rejects.toThrow("commitment not found");
});

test("settle / unsettle / resettle are no-ops (the server already did it)", async () => {
  await settleLiability(liab() as any, 10, "x", 1);
  expect(await unsettleLiability(1)).toBeNull();
  await resettleLiability(1, 10, "x");
  expect(calls).toHaveLength(0);
});

test("canUnsettle reads the match state", async () => {
  responder = () => ({ json: { can_undo: true } });
  expect(await canUnsettle(11)).toBe(true);
  expect(calls[0]).toMatchObject({ url: "/api/liabilities/matches/11", method: "GET" });
  responder = () => ({ json: { can_undo: false } });
  expect(await canUnsettle(11)).toBe(false);
});

test("previousFieldsOf takes the latest payment of that transaction", async () => {
  responder = () => ({
    json: [
      { id: 1, transaction_id: 11, previous_fields: JSON.stringify({ category: "food", description: "old" }) },
      { id: 3, transaction_id: 11, previous_fields: JSON.stringify({ category: "other", description: "newer" }) },
      { id: 4, transaction_id: 12, previous_fields: JSON.stringify({ category: "x", description: "y" }) },
    ],
  });
  expect(await previousFieldsOf(11)).toEqual({ category: "other", description: "newer" });
  expect(await previousFieldsOf(99)).toBeNull();
  responder = () => ({ json: [{ id: 1, transaction_id: 11, previous_fields: null }] });
  expect(await previousFieldsOf(11)).toBeNull();
});

test("apply and undo match", async () => {
  responder = () => ({ json: txn() });
  const t = await applyLiabilityMatch(11, 5);
  expect(calls[0]).toMatchObject({ url: "/api/liabilities/matches", method: "POST", body: { transaction_id: 11, liability_id: 5 } });
  expect(t.liability_id).toBe(5);
  responder = () => ({ json: txn({ liability_id: null, category: "food" }) });
  const u = await undoLiabilityMatch(11);
  expect(calls[1]).toMatchObject({ url: "/api/liabilities/matches/11", method: "DELETE" });
  expect(u).toMatchObject({ liability_id: null, category: "food" });
  responder = () => ({ status: 409, json: { error: "already counted toward a commitment" } });
  await expect(applyLiabilityMatch(11, 5)).rejects.toThrow("already counted toward a commitment");
});
