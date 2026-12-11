/**
 * Server-mode capture dispatch: the local capture services talk to
 * /api/capture/* in Server mode (reads fall back to the SQLite mirror when
 * offline), and stay purely local in Device mode.
 */
jest.mock("expo-sqlite", () => {
  const { DatabaseSync } = require("node:sqlite");
  const db = new DatabaseSync(":memory:");
  const facade = {
    execAsync: async (sql: string) => {
      db.exec(sql);
    },
    getAllAsync: async (sql: string, ...params: any[]) => db.prepare(sql).all(...params),
    getFirstAsync: async (sql: string, ...params: any[]) => db.prepare(sql).get(...params) ?? null,
    runAsync: async (sql: string, ...params: any[]) => {
      const info = db.prepare(sql).run(...params);
      return { lastInsertRowId: Number(info.lastInsertRowid), changes: Number(info.changes) };
    },
  };
  return {
    openDatabaseAsync: async () => ({
      ...facade,
      withExclusiveTransactionAsync: async (task: (txn: typeof facade) => Promise<void>) => {
        await task(facade);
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

import { getDb } from "../../db";
import { setDataSource } from "../../data-source";
import { cacheSeeded } from "../../seed-state-cache";
import { clearServerSession, setServerSession } from "../../server-session";
import {
  getCaptureRulesForAccount,
  getLinkableAccounts,
  learnAccountRule,
  suggestAccount,
} from "../../capture-account-service";
import { linkWaitingCaptures } from "../../capture-recorder";
import { getCapturesAfter, getLastCaptureId, pruneCaptureLog } from "../../pending-transaction-service";
import * as remoteCapture from "../capture";
import { getLastOfflineFallbackAt } from "../offline";

/** Signed-in + seeded: reads go remote-first (offline falls back to the mirror). */
async function useServerReads(): Promise<void> {
  await setServerSession({ token: "tok", userId: "u1", email: "me@example.com" });
  await cacheSeeded(true);
}

type Call = { url: string; method: string; body: any; headers: Record<string, string> };
let calls: Call[] = [];
let responses: { status: number; body?: unknown }[] = [];
let offline = false;
const reply = (body: unknown, status = 200) => responses.push({ status, body });
const path = (c: Call) => c.url.replace("http://srv.test", "");

beforeEach(async () => {
  calls = [];
  responses = [];
  offline = false;
  process.env.EXPO_PUBLIC_DATA_API_URL = "http://srv.test";
  (global as any).fetch = jest.fn(async (url: string, init: any) => {
    calls.push({ url, method: init.method, body: init.body ? JSON.parse(init.body) : undefined, headers: init.headers });
    if (offline) throw new TypeError("network down");
    const r = responses.shift() ?? { status: 204 };
    return { ok: r.status < 400, status: r.status, text: async () => (r.body === undefined ? "" : JSON.stringify(r.body)) };
  });
  await getDb();
  await setDataSource("device");
  await clearServerSession();
  await cacheSeeded(false);
});

afterEach(async () => {
  await setDataSource("device");
});

const linkableRow = {
  allocation_id: 11,
  asset_id: 1,
  account_name: "Maybank Savings",
  account_platform: null,
  label: "",
  is_mine: true,
  is_default: true,
  display_name: "Maybank Savings",
};

const txnRow = (over: any = {}) => ({
  id: 9, user_id: "u", type: "expense", amount: 46, occurred_at: "2026-03-10T04:00:00.000Z", description: "TESCO",
  note: null, tax_relief_category: null, assessment_year: null, category: "groceries", allocation_id: 11,
  applied_delta: -46, to_allocation_id: null, to_applied_delta: null,
  capture_source: "android_notification", capture_app: "com.maybank", capture_hint: "1155",
  liability_id: null, recurring_id: null,
  created_at: "2026-03-10T04:00:01.000Z", updated_at: "2026-03-10T04:00:01.000Z", ...over,
});

test("ingestEvent posts the raw alert without the native queue id and maps the transaction", async () => {
  await setDataSource("server");
  await useServerReads();
  reply({ status: "recorded", transaction: txnRow() });
  const res = await remoteCapture.ingestEvent({
    source: "android_notification",
    app: "com.maybank",
    appLabel: "MAE",
    title: "MAE",
    text: "You have spent RM46 at TESCO",
    amount: undefined,
    merchant: undefined,
    postedAt: 1700000000000,
  });
  expect(res.status).toBe("recorded");
  expect(res.transaction?.id).toBe(9);
  expect(calls).toHaveLength(1);
  expect(path(calls[0])).toBe("/api/capture/events");
  expect(calls[0].body).toEqual({
    source: "android_notification",
    app: "com.maybank",
    appLabel: "MAE",
    title: "MAE",
    text: "You have spent RM46 at TESCO",
    amount: null,
    merchant: null,
    postedAt: 1700000000000,
  });
  expect(calls[0].body).not.toHaveProperty("id");
  expect(calls[0].headers["x-api-version"]).toBe("1");
});

test("server mode: linkable accounts, rules and suggest come from the server", async () => {
  await setDataSource("server");
  await useServerReads();
  reply([linkableRow]);
  await expect(getLinkableAccounts()).resolves.toEqual([linkableRow]);
  expect(path(calls[0])).toBe("/api/capture/accounts");

  reply([{ source_app: "com.maybank", account_hint: "1155" }]);
  await expect(getCaptureRulesForAccount(1)).resolves.toEqual([{ source_app: "com.maybank", account_hint: "1155" }]);
  expect(path(calls[1])).toBe("/api/capture/accounts/1/rules");

  reply({ allocation_id: 11, via: "rule" });
  await expect(suggestAccount("com.maybank", "1155", "MAE")).resolves.toEqual({ allocation_id: 11, via: "rule" });
  expect(calls[2].body).toEqual({ source_app: "com.maybank", account_hint: "1155", source_label: "MAE" });

  responses.push({ status: 204 });
  await expect(suggestAccount("com.unknown.app", null, null)).resolves.toBeNull();
});

test("server mode: learn posts the rule; linkWaiting returns the server count", async () => {
  await setDataSource("server");
  await useServerReads();
  reply([]);
  await learnAccountRule("com.maybank", "1155", 11);
  expect(path(calls[0])).toBe("/api/capture/rules/learn");
  expect(calls[0].body).toEqual({ source_app: "com.maybank", account_hint: "1155", allocation_id: 11 });

  reply({ linked: 3 });
  await expect(linkWaitingCaptures()).resolves.toBe(3);
  expect(path(calls[1])).toBe("/api/capture/link-waiting");
});

test("server mode: capture log reads and prune dispatch to the server, rows mapped to device shape", async () => {
  await setDataSource("server");
  await useServerReads();
  reply([
    {
      id: 7, user_id: "u", source: "ios_shortcut", source_label: "Maybank Visa", type: "expense", amount: "18.5",
      merchant: "7-Eleven", occurred_at: "2026-03-10T04:00:00.000Z", raw_text: "RM18", source_app: "apple_pay",
      account_hint: "1234", fingerprint: "abc", status: "accepted", transaction_id: 9,
      created_at: "2026-03-10T04:00:01.000Z",
    },
  ]);
  const rows = await getCapturesAfter(4);
  expect(path(calls[0])).toBe("/api/capture/log/after/4");
  expect(rows).toEqual([
    {
      id: 7, source: "ios_shortcut", source_label: "Maybank Visa", type: "expense", amount: 18.5,
      merchant: "7-Eleven", occurred_at: "2026-03-10T04:00:00.000Z", raw_text: "RM18", source_app: "apple_pay",
      account_hint: "1234", status: "accepted", transaction_id: 9, created_at: "2026-03-10T04:00:01.000Z",
    },
  ]);

  reply({ id: 42 });
  await expect(getLastCaptureId()).resolves.toBe(42);
  expect(path(calls[1])).toBe("/api/capture/log/last-id");

  reply({ removed: 5 });
  await pruneCaptureLog();
  expect(path(calls[2])).toBe("/api/capture/log/prune");
});

test("server mode offline: linkable accounts fall back to the local mirror and record it", async () => {
  await setDataSource("server");
  await useServerReads();
  offline = true;
  await expect(getLinkableAccounts()).resolves.toEqual([]);
  expect(getLastOfflineFallbackAt()).not.toBeNull();
});

test("device mode: capture services stay local, no server traffic", async () => {
  await expect(getLinkableAccounts()).resolves.toEqual([]);
  await expect(getCapturesAfter(0)).resolves.toEqual([]);
  await expect(getLastCaptureId()).resolves.toBe(0);
  expect(calls).toHaveLength(0);
});
