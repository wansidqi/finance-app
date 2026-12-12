/**
 * Layer 2 duplicate soft-flag, client side: the three transaction-creating
 * services (createTransaction, Pay now, record-repeat) stamp this device's
 * id onto direct remote attempts and into queued outbox payloads, the
 * remote modules pass it through only when present, and the server's
 * `attention` flag maps through to the transaction DTO.
 *
 * Against real (in-memory) SQLite, following local/__tests__/pay-and-repeat.test.ts.
 * Pins the direct bodies, the queued outbox payloads, and the flush
 * forwarding (local/sync-outbox.ts) for all three flows.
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
jest.mock("@/local/nisab", () => ({ pricePerGram: async () => 300 }));
jest.mock("@/local/nisab-resolver", () => ({
  resolveNisab: async () => ({ nisabRM: 1000, source: { kind: "unavailable" } }),
}));
jest.mock("@/local/reminder-service", () => ({
  advanceOverdueRecurringReminders: async () => {},
  createReminder: async () => ({ id: 1 }),
  deleteReminder: async () => {},
  pauseReminder: async () => {},
  updateReminder: async () => {},
}));
jest.mock("@/local/state-location-service", () => ({
  getStoredLocation: async () => ({ state: "selangor", method: "gps", rawRegion: "Selangor", detectedAt: "x" }),
}));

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

import { createAsset, getAllocations } from "@/local/asset-service";
import { payLiability } from "@/local/commitment-payment";
import { getDb } from "@/local/db";
import { createLiability } from "@/local/liability-service";
import * as remoteLiabilities from "@/local/remote/liabilities";
import * as remoteRecurring from "@/local/remote/recurring";
import { acknowledgeTransaction, createTransaction as remoteCreateTransaction, toTransaction } from "@/local/remote/transaction";
import { recordRepeat, repeatMonthly } from "@/local/recurring-service";
import { cacheSeeded } from "@/local/seed-state-cache";
import { setServerSession } from "@/local/server-session";
import { flushSyncOutbox } from "@/local/sync-outbox";
import { createTransaction } from "@/local/transaction-service";

type Call = { url: string; method: string; body: any };
let calls: Call[] = [];
let online = false;
let onlineRow: any = null;

function txnRow(over: any = {}) {
  return {
    id: 41, user_id: "u", type: "expense", amount: 12.5, occurred_at: "2026-03-10T04:00:00.000Z", description: "Lunch",
    note: null, tax_relief_category: null, assessment_year: null, category: "food", allocation_id: 11,
    applied_delta: -12.5, to_allocation_id: null, to_applied_delta: null, capture_source: null, capture_app: null,
    capture_hint: null, attention: null, liability_id: null, recurring_id: null,
    created_at: "2026-03-10T04:00:01.000Z", updated_at: "2026-03-10T04:00:01.000Z", ...over,
  };
}

beforeEach(async () => {
  await setServerSession({ token: "tok", userId: "u1", email: "me@example.com" });
  await cacheSeeded(true);
  process.env.EXPO_PUBLIC_DATA_API_URL = "http://server.test";
  calls = [];
  online = false;
  onlineRow = null;
  (global as any).fetch = jest.fn(async (url: string, init: any) => {
    if (!online) throw new TypeError("network down");
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push({ url: String(url).replace("http://server.test", ""), method: init.method, body });
    const json = onlineRow ?? txnRow();
    return { ok: true, status: 200, text: async () => (json === undefined ? "" : JSON.stringify(json)) };
  });
  const db = await getDb();
  for (const table of ["assets", "asset_allocations", "asset_value_history", "transactions", "liabilities", "liability_payments", "recurring_transactions", "sync_outbox"]) {
    await db.runAsync(`DELETE FROM ${table}`);
  }
});

const deviceId = () => mockStore.get("notification_device_id");

async function account(name: string, amount: number) {
  const a = await createAsset({ name, category: "CASH", amount });
  return { asset: a.id, line: (await getAllocations(a.id))[0].id };
}

async function queuedPayload(kind: string): Promise<any> {
  const db = await getDb();
  const rows = await db.getAllAsync<{ payload: string }>("SELECT payload FROM sync_outbox WHERE kind = ? ORDER BY id DESC", kind);
  return rows[0] ? JSON.parse(rows[0].payload) : null;
}

test("direct createTransaction sends this device's id, stable across calls", async () => {
  online = true;
  await createTransaction({ type: "expense", amount: 12.5, description: "Lunch", allocation_id: 11 });
  expect(calls[0]).toMatchObject({ method: "POST", url: "/api/transactions" });
  expect(calls[0].body.device_id).toBeTruthy();
  expect(calls[0].body.device_id).toBe(deviceId());
  await createTransaction({ type: "expense", amount: 1 });
  expect(calls[1].body.device_id).toBe(calls[0].body.device_id);
});

test("offline createTransaction queues the payload with device_id and stamps the local row", async () => {
  const { line } = await account("Cash", 1000);
  const created = await createTransaction({ type: "expense", amount: 25, allocation_id: line });
  const payload = await queuedPayload("createTransaction");
  expect(payload.device_id).toBeTruthy();
  expect(payload.device_id).toBe(deviceId());
  const db = await getDb();
  const row = await db.getFirstAsync<{ origin_device_id: string }>("SELECT origin_device_id FROM transactions WHERE id = ?", created.id);
  expect(row?.origin_device_id).toBe(payload.device_id);
});

test("offline Pay now queues the payload with device_id", async () => {
  const { asset } = await account("Cash", 1000);
  const debt = await createLiability({ name: "Loan", category: "debt", total_balance: 500, monthly_payment: 100 });
  await payLiability(debt.id, { amount: 100, assetId: asset });
  const payload = await queuedPayload("payLiability");
  expect(payload).toMatchObject({ liabilityId: debt.id, amount: 100 });
  expect(payload.device_id).toBeTruthy();
  expect(payload.device_id).toBe(deviceId());
});

test("offline record-repeat queues the payload with device_id", async () => {
  const { line } = await account("Cash", 1000);
  const txn = await createTransaction({ type: "expense", amount: 54.9, description: "Netflix", allocation_id: line, occurred_at: "2026-12-05T04:00:00.000Z" });
  const repeat = await repeatMonthly(txn);
  await recordRepeat(repeat.id);
  const payload = await queuedPayload("recordRepeat");
  expect(payload.repeatId).toBe(repeat.id);
  expect(payload.device_id).toBeTruthy();
  expect(payload.device_id).toBe(deviceId());
});

test("the outbox flush forwards the queued device_id for create, pay and record", async () => {
  const { asset, line } = await account("Cash", 1000);
  const debt = await createLiability({ name: "Loan", category: "debt", total_balance: 500, monthly_payment: 100 });
  const txn = await createTransaction({ type: "expense", amount: 54.9, description: "Netflix", allocation_id: line, occurred_at: "2026-12-05T04:00:00.000Z" });
  const repeat = await repeatMonthly(txn);
  await payLiability(debt.id, { amount: 100, assetId: asset });
  await recordRepeat(repeat.id);
  expect(deviceId()).toBeTruthy();

  online = true;
  onlineRow = txnRow();
  await flushSyncOutbox();

  const postTo = (re: RegExp) => calls.find((c) => c.method === "POST" && re.test(c.url));
  expect(postTo(/\/api\/transactions$/)).toMatchObject({ body: { device_id: deviceId() } });
  expect(postTo(/\/api\/liabilities\/\d+\/pay$/)).toMatchObject({ body: { device_id: deviceId() } });
  expect(postTo(/\/api\/recurring\/\d+\/record$/)).toMatchObject({ body: { device_id: deviceId() } });
});

test("remote modules pass device_id through only when present", async () => {
  online = true;
  await remoteCreateTransaction({ type: "expense", amount: 5 });
  expect(calls[0].body).not.toHaveProperty("device_id");
  await remoteCreateTransaction({ type: "expense", amount: 5, device_id: "dev-x" });
  expect(calls[1].body.device_id).toBe("dev-x");

  await remoteLiabilities.payLiability(5, { amount: 10, assetId: null });
  expect(calls[2].body).not.toHaveProperty("device_id");
  await remoteLiabilities.payLiability(5, { amount: 10, assetId: null, device_id: "dev-x" });
  expect(calls[3].body.device_id).toBe("dev-x");

  await remoteRecurring.recordRepeat(4, "uuid-9");
  expect(calls[4].body).toEqual({ client_uuid: "uuid-9" });
  await remoteRecurring.recordRepeat(4, "uuid-9", "dev-x");
  expect(calls[5].body).toEqual({ client_uuid: "uuid-9", device_id: "dev-x" });
});

test("toTransaction maps the server attention flag, and acknowledge posts to the endpoint", async () => {
  expect(toTransaction(txnRow({ attention: "possible_duplicate" })).attention).toBe("possible_duplicate");
  expect(toTransaction(txnRow({ attention: null })).attention).toBeNull();
  expect(toTransaction(txnRow({ attention: "needs_account" })).attention).toBe("needs_account");

  online = true;
  onlineRow = txnRow({ id: 7, attention: null });
  const kept = await acknowledgeTransaction(7);
  expect(calls[calls.length - 1]).toMatchObject({ method: "POST", url: "/api/transactions/7/acknowledge" });
  expect(kept.attention).toBeNull();
});
