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

process.env.EXPO_PUBLIC_DATA_API_URL = "http://server.test:3000";

interface Call {
  url: string;
  method: string;
  body: any;
  headers: Record<string, string>;
}
const calls: Call[] = [];
function reply(status: number, body?: unknown) {
  (global as any).fetch = jest.fn(async (url: string, init: any) => {
    calls.push({ url, method: init.method, body: init.body ? JSON.parse(init.body) : undefined, headers: init.headers });
    return { ok: status >= 200 && status < 300, status, text: async () => (body === undefined ? "" : JSON.stringify(body)) };
  });
}
beforeEach(async () => {
  calls.length = 0;
  await setServerSession({ token: "k", userId: "u_1", email: "me@example.com" });
});

import { getCapsForYear, getReliefSummary, getReliefTransactions, updateCap } from "../tax-relief";
import { setServerSession } from "../../server-session";

test("getCapsForYear maps rows", async () => {
  reply(200, [{ assessment_year: 2026, category_key: "lifestyle", cap_amount: "2500" }]);
  expect(await getCapsForYear(2026)).toEqual([{ assessment_year: 2026, category_key: "lifestyle", cap_amount: 2500 }]);
  expect(calls[0]).toMatchObject({ method: "GET", url: "http://server.test:3000/api/tax-relief/years/2026/caps" });
});

test("updateCap PUTs the amount to the category path", async () => {
  reply(200, []);
  await updateCap(2026, "prs", 4000);
  expect(calls[0]).toMatchObject({ method: "PUT", url: "http://server.test:3000/api/tax-relief/years/2026/caps/prs", body: { cap_amount: 4000 } });
});

test("getReliefSummary maps numbers and flags", async () => {
  reply(200, [{ category_key: "prs", label: "PRS & Deferred Annuity", claimed: "3500", cap: 3000, remaining: 0, over_cap: 1 }]);
  expect(await getReliefSummary(2026)).toEqual([
    { category_key: "prs", label: "PRS & Deferred Annuity", claimed: 3500, cap: 3000, remaining: 0, over_cap: true },
  ]);
  expect(calls[0].url).toBe("http://server.test:3000/api/tax-relief/years/2026/summary");
});

test("getReliefTransactions maps rows", async () => {
  reply(200, [{ id: 9, occurred_at: "2026-03-01T00:00:00.000Z", description: null, note: "n", amount: "120.5", category_key: "prs", category_label: "PRS & Deferred Annuity", receipt_count: "2" }]);
  expect(await getReliefTransactions(2026)).toEqual([
    { id: 9, occurred_at: "2026-03-01T00:00:00.000Z", description: null, note: "n", amount: 120.5, category_key: "prs", category_label: "PRS & Deferred Annuity", receipt_count: 2 },
  ]);
  expect(calls[0].url).toBe("http://server.test:3000/api/tax-relief/years/2026/transactions");
});
