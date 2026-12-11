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
import { recordRepeat, repeatMonthly, getRepeat } from "../recurring-service";
import { addReceipt } from "../receipt-service";
import { addVaultDocument } from "../vault-service";
import { discardOp, flushSyncOutbox, listFailedOps, pendingOutboxCount, retryFailedOps } from "../sync-outbox";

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
    const recordMatch = /\/api\/recurring\/(\d+)\/record/.exec(url);
    if (recordMatch) {
      const row = { ...txnRow(body, 9003), recurring_id: Number(recordMatch[1]) };
      return { ok: true, status: 201, text: async () => JSON.stringify(row), json: async () => row };
    }
    if (url.endsWith("/api/receipts")) {
      const row = {
        id: 9101,
        transaction_id: body.transaction_id,
        file_name: body.file_name,
        mime_type: body.mime_type,
        size_bytes: 3,
        created_at: "2026-12-11T00:00:00.000Z",
      };
      return { ok: true, status: 201, text: async () => JSON.stringify(row), json: async () => row };
    }
    if (url.endsWith("/api/vault")) {
      const row = {
        id: 9201,
        name: body.name,
        file_name: body.file_name,
        mime_type: body.mime_type,
        size_bytes: 3,
        expiry_date: body.expiry_date ?? null,
        note: body.note ?? null,
        folder: body.folder ?? null,
        created_at: "2026-12-11T00:00:00.000Z",
        updated_at: "2026-12-11T00:00:00.000Z",
      };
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

  test("offline recordRepeat applies locally, queues with a uuid, and flushes it", async () => {
    await setDataSource("device");
    const base = await createTransaction({
      type: "expense",
      amount: 40,
      category: "bills",
      description: "Gym offline",
      allocation_id: lineId,
      occurred_at: "2026-11-25T12:00:00.000Z",
    });
    const repeat = await repeatMonthly(base);
    expect(repeat.next_due).toBe("2026-12-25");

    await setDataSource("server");
    mode = "offline";
    const recorded = await recordRepeat(repeat.id);
    expect(recorded).toMatchObject({ amount: 40, recurring_id: repeat.id });
    expect((await getRepeat(repeat.id))?.next_due).toBe("2027-01-25");

    expect(await pendingOutboxCount()).toBe(1);
    const db = await getDb();
    const row = await db.getFirstAsync<{ kind: string; client_uuid: string; payload: string }>(
      "SELECT kind, client_uuid, payload FROM sync_outbox WHERE status = 'pending' ORDER BY id DESC LIMIT 1",
    );
    expect(row?.kind).toBe("recordRepeat");
    expect(row?.client_uuid).toBeTruthy();
    expect(JSON.parse(row!.payload)).toMatchObject({ repeatId: repeat.id, localTransactionId: recorded.id });

    posts.length = 0;
    mode = "online";
    await expect(flushSyncOutbox()).resolves.toBe(1);
    expect(await pendingOutboxCount()).toBe(0);
    const post = posts.find((p) => p.url.includes(`/api/recurring/${repeat.id}/record`));
    expect(post?.body.client_uuid).toBe(row?.client_uuid);
  });

  test("a receipt queued behind an offline transaction flushes against the server transaction id", async () => {
    await setDataSource("server");
    mode = "offline";
    const txn = await createTransaction({ type: "expense", amount: 55, category: "food", description: "With receipt", allocation_id: lineId });
    const receipt = await addReceipt({
      transaction_id: txn.id,
      file_name: "r.png",
      mime_type: "image/png",
      bytes: new Uint8Array([1, 2, 3]),
    });
    expect(receipt.transaction_id).toBe(txn.id);
    expect(await pendingOutboxCount()).toBe(2);

    const db = await getDb();
    const kinds = (await db.getAllAsync<{ kind: string }>("SELECT kind FROM sync_outbox WHERE status = 'pending' ORDER BY id")).map((r) => r.kind);
    expect(kinds).toEqual(["createTransaction", "createReceipt"]);

    posts.length = 0;
    mode = "online";
    await expect(flushSyncOutbox()).resolves.toBe(2);
    expect(await pendingOutboxCount()).toBe(0);

    const createPost = posts.find((p) => p.url.includes("/api/transactions"));
    expect(createPost?.body.localTransactionId).toBeUndefined();
    const receiptPost = posts.find((p) => p.url.endsWith("/api/receipts"));
    expect(receiptPost?.body).toMatchObject({ transaction_id: 9001, file_name: "r.png", mime_type: "image/png", data: "AQID" });
    expect(receiptPost?.body.transaction_id).not.toBe(txn.id);
    expect(receiptPost?.body.client_uuid).toBeTruthy();
    expect(receiptPost?.body.client_uuid).not.toBe(createPost?.body.client_uuid);
  });

  test("offline vault upload queues and flushes with its uuid", async () => {
    await setDataSource("server");
    mode = "offline";
    const doc = await addVaultDocument({
      name: "Passport",
      file_name: "p.pdf",
      mime_type: "application/pdf",
      bytes: new Uint8Array([104, 105]),
      expiry_date: "2030-01-01",
      note: "renew",
      folder: "ID",
    });
    expect(doc.name).toBe("Passport");
    expect(await pendingOutboxCount()).toBe(1);

    const db = await getDb();
    const row = await db.getFirstAsync<{ kind: string; payload: string }>(
      "SELECT kind, payload FROM sync_outbox WHERE status = 'pending' ORDER BY id DESC LIMIT 1",
    );
    expect(row?.kind).toBe("createVaultDocument");
    expect(JSON.parse(row!.payload)).toMatchObject({ name: "Passport", file_name: "p.pdf", data: "aGk=" });

    posts.length = 0;
    mode = "online";
    await expect(flushSyncOutbox()).resolves.toBe(1);
    expect(await pendingOutboxCount()).toBe(0);
    const post = posts.find((p) => p.url.endsWith("/api/vault"));
    expect(post?.body).toMatchObject({ name: "Passport", file_name: "p.pdf", mime_type: "application/pdf", data: "aGk=", expiry_date: "2030-01-01", note: "renew", folder: "ID" });
    expect(post?.body.client_uuid).toBeTruthy();
  });

  test("failed ops can be listed, retried with the same uuid, and discarded", async () => {
    // The dead-letter test above left a failed op behind; clear it so the
    // counts below are about this test's op only.
    for (const op of await listFailedOps()) await discardOp(op.id);
    expect(await listFailedOps()).toEqual([]);

    await setDataSource("server");
    mode = "offline";
    await createTransaction({ type: "expense", amount: 10, category: "food", description: "Retry me", allocation_id: lineId });
    const db = await getDb();
    const queued = await db.getFirstAsync<{ id: number; client_uuid: string }>(
      "SELECT id, client_uuid FROM sync_outbox WHERE status = 'pending' ORDER BY id DESC LIMIT 1",
    );
    expect(queued?.client_uuid).toBeTruthy();

    mode = "reject";
    await expect(flushSyncOutbox()).resolves.toBe(0);
    const failed = await listFailedOps();
    expect(failed).toHaveLength(1);
    expect(failed[0]).toMatchObject({ id: queued!.id, kind: "createTransaction" });
    expect(failed[0].last_error).toMatch(/bad allocation/);

    posts.length = 0;
    mode = "online";
    await expect(retryFailedOps()).resolves.toBe(1);
    expect(await listFailedOps()).toEqual([]);
    expect(await pendingOutboxCount()).toBe(0);
    const post = posts.find((p) => p.url.includes("/api/transactions"));
    expect(post?.body.client_uuid).toBe(queued?.client_uuid);

    mode = "offline";
    await createTransaction({ type: "expense", amount: 10, category: "food", description: "Discard me", allocation_id: lineId });
    mode = "reject";
    await expect(flushSyncOutbox()).resolves.toBe(0);
    const doomed = await listFailedOps();
    expect(doomed).toHaveLength(1);
    await discardOp(doomed[0].id);
    expect(await listFailedOps()).toEqual([]);
    expect(await pendingOutboxCount()).toBe(0);
  });
});
