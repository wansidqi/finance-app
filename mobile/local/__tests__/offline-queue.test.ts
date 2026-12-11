/**
 * Phase B1 offline write queue: in server mode an unreachable server means the
 * write is applied locally (optimistic) and queued in sync_outbox with a client
 * UUID; on reconnect the flush pushes it (server dedups on the UUID) and clears
 * the queue. Server rejections dead-letter instead of retrying forever.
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

jest.mock("expo-secure-store", () => ({
  getItemAsync: async () => null,
  setItemAsync: async () => {},
  deleteItemAsync: async () => {},
}));

jest.mock("expo-constants", () => ({ __esModule: true, default: { expoConfig: { extra: {} } } }));

let mockUuidCounter = 0;
jest.mock("expo-crypto", () => ({ randomUUID: () => `uuid-${++mockUuidCounter}` }));
jest.mock("../nisab", () => ({ pricePerGram: async () => 300 }));
jest.mock("../nisab-resolver", () => ({
  resolveNisab: async () => ({ nisabRM: 1000, source: { kind: "unavailable" } }),
}));
jest.mock("../state-location-service", () => ({
  getStoredLocation: async () => ({ state: "selangor", method: "gps", rawRegion: "Selangor", detectedAt: "x" }),
}));

import { getDb } from "../db";
import { setDataSource } from "../data-source";
import { resetDiscoveryState } from "../server-discovery";
import { createAsset, getAllocations } from "../asset-service";
import { createLiability, getLiabilityById } from "../liability-service";
import { createTransaction, getAllTransactions } from "../transaction-service";
import { payLiability } from "../commitment-payment";
import { flushSyncOutbox, pendingOutboxCount } from "../sync-outbox";

const posts: { url: string; body: any }[] = [];
let mode: "offline" | "online" | "reject" = "offline";

function txnRow(body: any, id: number) {
  return {
    id,
    type: body.type ?? "expense",
    amount: body.amount,
    occurred_at: body.occurred_at ?? "2026-12-11T00:00:00.000Z",
    description: body.description ?? null,
    note: null,
    tax_relief_category: body.tax_relief_category ?? null,
    assessment_year: body.assessment_year ?? null,
    category: body.category ?? null,
    allocation_id: body.allocation_id ?? null,
    applied_delta: -(body.amount ?? 0),
    to_allocation_id: null,
    to_applied_delta: null,
    capture_source: null,
    capture_app: null,
    capture_hint: null,
    liability_id: body.liability_id ?? null,
    recurring_id: null,
    created_at: "2026-12-11T00:00:00.000Z",
    updated_at: "2026-12-11T00:00:00.000Z",
  };
}

beforeEach(async () => {
  posts.length = 0;
  mode = "offline";
  resetDiscoveryState();
  process.env.EXPO_PUBLIC_DATA_API_URL = "http://server.test";
  (global as any).fetch = jest.fn(async (url: string, init: any) => {
    const body = init?.body ? JSON.parse(init.body) : undefined;
    posts.push({ url, body });
    if (mode === "offline") throw new TypeError("network down");
    if (mode === "reject") {
      return { ok: false, status: 400, text: async () => JSON.stringify({ error: "bad allocation" }), json: async () => ({ error: "bad allocation" }) };
    }
    if (url.includes("/api/transactions")) {
      const row = txnRow(body, 9001);
      return { ok: true, status: 201, text: async () => JSON.stringify(row), json: async () => row };
    }
    const payMatch = /\/api\/liabilities\/(\d+)\/pay/.exec(url);
    if (payMatch) {
      const row = txnRow({ ...body, type: "expense", liability_id: Number(payMatch[1]) }, 9002);
      return { ok: true, status: 201, text: async () => JSON.stringify(row), json: async () => row };
    }
    return { ok: true, status: 200, text: async () => "{}", json: async () => ({}) };
  });
  await getDb();
});

describe("offline write queue (phase B1)", () => {
  let assetId: number;
  let lineId: number;
  let debtId: number;

  beforeAll(async () => {
    await setDataSource("device");
    const asset = await createAsset({ name: "Bank", platform: "MaybankX", category: "CASH", amount: 1000 });
    assetId = asset.id;
    lineId = (await getAllocations(assetId))[0].id;
    const debt = await createLiability({ name: "Car", category: "debt", total_balance: 500, monthly_payment: 200 });
    debtId = debt.id;
  }, 60000);

  afterAll(async () => {
    await setDataSource("device");
  });

  test("offline creates apply locally and queue with client uuids", async () => {
    await setDataSource("server");

    const txn = await createTransaction({ type: "expense", amount: 100, category: "food", description: "Offline snack", allocation_id: lineId });
    expect(txn.amount).toBe(100);

    const paid = await payLiability(debtId, { amount: 200, assetId });
    expect(paid.amount).toBe(200);

    const db = await getDb();
    const line = await db.getFirstAsync<{ amount: number }>("SELECT amount FROM asset_allocations WHERE id = ?", lineId);
    expect(line?.amount).toBe(700); // optimistic: 1000 - 100 - 200
    expect((await getLiabilityById(debtId))?.total_balance).toBe(300);

    expect(await pendingOutboxCount()).toBe(2);
    const rows = await db.getAllAsync<{ kind: string; client_uuid: string }>("SELECT kind, client_uuid FROM sync_outbox ORDER BY id");
    expect(rows.map((r) => r.kind)).toEqual(["createTransaction", "payLiability"]);
    expect(rows.every((r) => r.client_uuid.length > 0)).toBe(true);
  });

  test("flush pushes both ops with their uuids, clears the queue, and a re-flush sends nothing", async () => {
    mode = "online";
    await expect(flushSyncOutbox()).resolves.toBe(2);
    expect(await pendingOutboxCount()).toBe(0);

    const createPost = posts.find((p) => p.url.includes("/api/transactions"));
    expect(createPost?.body).toMatchObject({ amount: 100, allocation_id: lineId });
    expect(createPost?.body.client_uuid).toBeTruthy();
    const payPost = posts.find((p) => p.url.includes("/pay"));
    expect(payPost?.body).toMatchObject({ amount: 200 });
    expect(payPost?.body.client_uuid).toBeTruthy();
    expect(payPost?.body.client_uuid).not.toBe(createPost?.body.client_uuid);

    const callsBefore = posts.length;
    await expect(flushSyncOutbox()).resolves.toBe(0);
    expect(posts.length).toBe(callsBefore);
  });

  test("a server rejection dead-letters the op instead of retrying forever", async () => {
    mode = "offline";
    await createTransaction({ type: "expense", amount: 10, category: "food", description: "Doomed", allocation_id: lineId });
    expect(await pendingOutboxCount()).toBe(1);

    mode = "reject";
    await expect(flushSyncOutbox()).resolves.toBe(0);
    expect(await pendingOutboxCount()).toBe(0);

    const db = await getDb();
    const row = await db.getFirstAsync<{ status: string; last_error: string | null }>("SELECT status, last_error FROM sync_outbox ORDER BY id DESC LIMIT 1");
    expect(row?.status).toBe("failed");
    expect(row?.last_error).toMatch(/bad allocation/);

    mode = "offline";
    expect((await getAllTransactions()).map((t) => t.description)).toContain("Doomed");
  });
});
