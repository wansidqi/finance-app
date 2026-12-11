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

import { applySyncDiffs, checkForUpdates, dismissPendingDiffs, getSyncState, runAndRecordSyncCheck, shouldRunScheduledCheck } from "../lhdn-relief-sync";
import { setServerSession } from "../../server-session";

const state = {
  last_checked_at: "2026-01-01T00:00:00.000Z",
  pending_diffs: [{ category_key: "lifestyle", current_cap: 2500, scraped_amount: "3000" }],
  unmatched: ["prs"],
  last_error: null,
  due: false,
};

test("getSyncState maps to the device camelCase shape", async () => {
  reply(200, state);
  expect(await getSyncState()).toEqual({
    lastCheckedAt: "2026-01-01T00:00:00.000Z",
    pendingDiffs: [{ category_key: "lifestyle", current_cap: 2500, scraped_amount: 3000 }],
    unmatched: ["prs"],
    lastError: null,
  });
  expect(calls[0]).toMatchObject({ method: "GET", url: "http://server.test:3000/api/tax-relief/sync" });
});

test("shouldRunScheduledCheck uses the server's due flag", async () => {
  reply(200, state);
  expect(await shouldRunScheduledCheck()).toBe(false);
  reply(200, { ...state, due: true });
  expect(await shouldRunScheduledCheck()).toBe(true);
});

test("runAndRecordSyncCheck and checkForUpdates POST the check; failures come back empty", async () => {
  reply(200, { checked_at: "t", diffs: state.pending_diffs, unmatched: [] });
  const r = await runAndRecordSyncCheck(2026);
  expect(r).toEqual({ checked_at: "t", diffs: [{ category_key: "lifestyle", current_cap: 2500, scraped_amount: 3000 }], unmatched: [] });
  expect(calls[0]).toMatchObject({ method: "POST", url: "http://server.test:3000/api/tax-relief/years/2026/sync/check" });
  reply(200, { checked_at: "p", diffs: state.pending_diffs, unmatched: [] });
  expect((await checkForUpdates(2026)).checked_at).toBe("p");
  // a check that only looks: its own endpoint, nothing recorded
  expect(calls[calls.length - 1]).toMatchObject({ method: "POST", url: "http://server.test:3000/api/tax-relief/years/2026/sync/preview" });
  reply(502, { error: "LHDN down" });
  await expect(checkForUpdates(2026)).rejects.toThrow("LHDN down");
  reply(500, { error: "boom" });
  const failed = await runAndRecordSyncCheck(2026);
  expect(failed).toMatchObject({ diffs: [], unmatched: [] });
});

test("applySyncDiffs and dismissPendingDiffs", async () => {
  reply(200, state);
  await applySyncDiffs(2026, ["lifestyle"]);
  expect(calls[0]).toMatchObject({ method: "POST", url: "http://server.test:3000/api/tax-relief/years/2026/sync/apply", body: { category_keys: ["lifestyle"] } });
  await dismissPendingDiffs();
  expect(calls[1]).toMatchObject({ method: "POST", url: "http://server.test:3000/api/tax-relief/sync/dismiss" });
});
