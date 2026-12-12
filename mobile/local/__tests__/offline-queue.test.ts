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
jest.mock("../nisab", () => ({ pricePerGram: async () => 300 }));
jest.mock("../nisab-resolver", () => ({
  resolveNisab: async () => ({ nisabRM: 1000, source: { kind: "unavailable" } }),
}));
jest.mock("../state-location-service", () => ({
  getStoredLocation: async () => ({ state: "selangor", method: "gps", rawRegion: "Selangor", detectedAt: "x" }),
}));

import { getDb } from "../db";
import { cacheSeeded } from "../seed-state-cache";
import { clearServerSession, setServerSession } from "../server-session";
import { createAsset, addAllocation, getAllocations } from "../asset-service";
import { createGoal } from "../goal-service";
import { createLiability, getLiabilityById } from "../liability-service";
import { createTransaction, getAllTransactions } from "../transaction-service";
import { payLiability } from "../commitment-payment";
import { recordRepeat, repeatMonthly, getRepeat } from "../recurring-service";
import { addReceipt } from "../receipt-service";
import { createReminder, deleteReminder, pauseReminder, updateReminder } from "../reminder-service";
import { addVaultDocument, deleteVaultDocument, updateVaultDocument } from "../vault-service";
import { discardOp, enqueueOp, flushSyncOutbox, listFailedOps, listPendingOps, pendingOutboxCount, retryFailedOps } from "../sync-outbox";

const posts: { url: string; body: any; method?: string }[] = [];
let mode: "offline" | "online" | "reject" | "failAfterFirst" = "offline";
let failAfterFirstUsed = false;
/** When set, POSTs to the URL ending with this string fail like a network drop (interrupted-flush tests). */
let failAtPost: string | null = null;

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

function reminderRow(body: any, id: number) {
  return {
    id,
    user_id: "u",
    name: body?.name ?? "Reminder",
    recurrence: body?.recurrence ?? "monthly",
    recurrence_interval_days: body?.recurrence_interval_days ?? null,
    next_due_date: body?.next_due_date ?? "2027-01-15T00:00:00.000Z",
    last_paid_date: null,
    note: body?.note ?? null,
    status: body?.status ?? "ACTIVE",
    notification_mode: body?.notification_mode ?? "global",
    notification_offsets_days: body?.notification_offsets_days ?? null,
    notification_hour: body?.notification_hour ?? null,
    notification_minute: body?.notification_minute ?? null,
    created_at: "2026-12-11T00:00:00.000Z",
    updated_at: "2026-12-11T00:00:00.000Z",
  };
}

/** Installs the mode-driven fetch mock (also used by the describe's beforeAll setup). */
function installFetchMock(): void {
  process.env.EXPO_PUBLIC_DATA_API_URL = "http://server.test";
  (global as any).fetch = jest.fn(async (url: string, init: any) => {
    const body = init?.body ? JSON.parse(init.body) : undefined;
    posts.push({ url, body, method: init?.method });
    if (mode === "offline") throw new TypeError("network down");
    if (failAtPost && init?.method === "POST" && url.endsWith(failAtPost)) throw new TypeError("network down");
    if (mode === "failAfterFirst") {
      if (failAfterFirstUsed) throw new TypeError("network down");
      failAfterFirstUsed = true;
    }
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
    if (url.endsWith("/api/reminders") && init?.method === "POST") {
      const row = reminderRow(body, 9301);
      return { ok: true, status: 201, text: async () => JSON.stringify(row), json: async () => row };
    }
    const reminderMatch = /\/api\/reminders\/(\d+)$/.exec(url);
    if (reminderMatch) {
      if (init?.method === "DELETE") {
        return { ok: true, status: 204, text: async () => "", json: async () => ({}) };
      }
      const row = reminderRow(body, Number(reminderMatch[1]));
      return { ok: true, status: 200, text: async () => JSON.stringify(row), json: async () => row };
    }
    const vaultMatch = /\/api\/vault\/(\d+)$/.exec(url);
    if (vaultMatch) {
      if (init?.method === "DELETE") {
        return { ok: true, status: 204, text: async () => "", json: async () => ({}) };
      }
      const row = {
        id: Number(vaultMatch[1]),
        name: body.name,
        file_name: body.file?.file_name ?? "file.pdf",
        mime_type: body.file?.mime_type ?? "application/pdf",
        size_bytes: 3,
        expiry_date: body.expiry_date ?? null,
        note: body.note ?? null,
        folder: body.folder ?? null,
        created_at: "2026-12-11T00:00:00.000Z",
        updated_at: "2026-12-11T00:00:00.000Z",
      };
      return { ok: true, status: 200, text: async () => JSON.stringify(row), json: async () => row };
    }
    if (url.endsWith("/api/assets") && init?.method === "POST") {
      const row = {
        id: 9401,
        name: body.name,
        platform: body.platform ?? null,
        category: body.category ?? "CASH",
        note: body.note ?? null,
        status: "ACTIVE",
        sort_order: null,
        created_at: "2026-12-11T00:00:00.000Z",
        updated_at: "2026-12-11T00:00:00.000Z",
      };
      return { ok: true, status: 201, text: async () => JSON.stringify(row), json: async () => row };
    }
    if (url.endsWith("/api/assets/allocations") && init?.method === "POST") {
      const row = {
        id: 9501,
        asset_id: body.asset_id,
        label: body.label ?? "",
        category: body.category ?? "CASH",
        amount: body.amount ?? 0,
        quantity: null,
        unit: null,
        cost_basis: null,
        is_zakatable: 1,
        is_mine: 1,
        use_live_gold_price: 0,
        note: null,
        is_default: 1,
        created_at: "2026-12-11T00:00:00.000Z",
        updated_at: "2026-12-11T00:00:00.000Z",
      };
      return { ok: true, status: 201, text: async () => JSON.stringify(row), json: async () => row };
    }
    // remote.createAsset reloads the account (GET account + its allocations) after the POST.
    if (/\/api\/assets\/\d+\/allocations$/.test(url)) {
      return { ok: true, status: 200, text: async () => "[]", json: async () => [] };
    }
    const assetMatch = /\/api\/assets\/(\d+)$/.exec(url);
    if (assetMatch) {
      const row = {
        id: Number(assetMatch[1]),
        name: "Server bank",
        platform: null,
        category: "CASH",
        note: null,
        status: "ACTIVE",
        sort_order: null,
        created_at: "2026-12-11T00:00:00.000Z",
        updated_at: "2026-12-11T00:00:00.000Z",
      };
      return { ok: true, status: 200, text: async () => JSON.stringify(row), json: async () => row };
    }
    if (url.endsWith("/api/liabilities") && init?.method === "POST") {
      const row = {
        id: 9601,
        name: body.name,
        category: body.category ?? "",
        total_balance: body.total_balance ?? 0,
        monthly_payment: body.monthly_payment ?? 0,
        remaining_month: 0,
        status: "ACTIVE",
        reminder_id: body.reminder_due_date ? 9602 : null,
        pay_from_asset_id: body.pay_from_asset_id ?? null,
        reminder_due_date: body.reminder_due_date ?? null,
        reminder_status: body.reminder_due_date ? "ACTIVE" : null,
        created_at: "2026-12-11T00:00:00.000Z",
        updated_at: "2026-12-11T00:00:00.000Z",
      };
      return { ok: true, status: 201, text: async () => JSON.stringify(row), json: async () => row };
    }
    if (url.endsWith("/api/goals") && init?.method === "POST") {
      const row = {
        id: 9701,
        name: body.name,
        icon: body.icon ?? null,
        target_amount: body.target_amount,
        target_date: body.target_date ?? null,
        note: body.note ?? null,
        folder: body.folder ?? null,
        priority: 0,
        status: "ACTIVE",
        completed_amount: null,
        completed_at: null,
        created_at: "2026-12-11T00:00:00.000Z",
        updated_at: null,
        sources: (body.sources ?? []).map((s: any, i: number) => ({
          id: i + 1,
          goal_id: 9701,
          allocation_id: s.allocation_id,
          earmark_amount: s.earmark_amount ?? null,
          allocation_label: "",
          account_id: null,
          account_name: null,
          backed: 0,
          shortfall: 0,
          missing: false,
        })),
        current: 0,
        progress: 0,
        shortfall: 0,
        reached: false,
      };
      return { ok: true, status: 201, text: async () => JSON.stringify(row), json: async () => row };
    }
    if (url.endsWith("/api/recurring") && init?.method === "POST") {
      const row = {
        id: 9801,
        type: "expense",
        amount: 40,
        description: null,
        category: null,
        allocation_id: null,
        to_allocation_id: null,
        day_of_month: 25,
        frequency: body.frequency ?? "MONTHLY",
        next_due: "2026-12-25",
        status: "ACTIVE",
      };
      return { ok: true, status: 201, text: async () => JSON.stringify(row), json: async () => row };
    }
    return { ok: true, status: 200, text: async () => "{}", json: async () => ({}) };
  });
}

beforeEach(async () => {
  posts.length = 0;
  mode = "offline";
  failAfterFirstUsed = false;
  failAtPost = null;
  // Flush requires a session (account-safety guard in sync-outbox.ts); every
  // test starts signed in as u1, account-switch tests switch explicitly.
  // Signed-in + seeded: writes dispatch remote-first unconditionally; an
  // unreachable server (mode offline) queues them via the offline-catch path.
  // Setup segments that need plain local rows create them that same way and
  // then clear the outbox (clearOutbox) so counts stay about the test's writes.
  await setServerSession({ token: "tok-u1", userId: "u1", email: "u1@example.com" });
  await cacheSeeded(true);
  installFetchMock();
  await getDb();
});

/** Drops every queued op (setup segments create through the offline-catch path). */
async function clearOutbox(): Promise<void> {
  await (await getDb()).runAsync("DELETE FROM sync_outbox");
}

describe("offline write queue (phase B1)", () => {
  let assetId: number;
  let lineId: number;
  let debtId: number;

  beforeAll(async () => {
    // Signed-in + seeded with the server unreachable: setup rows are created
    // through the offline-catch path, then their queued ops are cleared.
    await setServerSession({ token: "tok-u1", userId: "u1", email: "u1@example.com" });
    await cacheSeeded(true);
    installFetchMock();
    mode = "offline";
    const asset = await createAsset({ name: "Bank", platform: "MaybankX", category: "CASH", amount: 1000 });
    assetId = asset.id;
    lineId = (await getAllocations(assetId))[0].id;
    const debt = await createLiability({ name: "Car", category: "debt", total_balance: 500, monthly_payment: 200 });
    debtId = debt.id;
    await clearOutbox();
  }, 60000);


  test("offline creates apply locally and queue with client uuids", async () => {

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
    mode = "offline";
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
    await clearOutbox();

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

  test("offline createReminder queues and flush posts client_uuid, op deleted", async () => {
    mode = "offline";
    const rem = await createReminder({
      name: "Rent offline",
      next_due_date: "2027-01-15T00:00:00.000Z",
      recurrence: "monthly",
      note: "flat",
    });
    expect(rem.name).toBe("Rent offline");
    expect(await pendingOutboxCount()).toBe(1);

    const db = await getDb();
    const row = await db.getFirstAsync<{ kind: string; client_uuid: string; payload: string }>(
      "SELECT kind, client_uuid, payload FROM sync_outbox WHERE status = 'pending' ORDER BY id DESC LIMIT 1",
    );
    expect(row?.kind).toBe("createReminder");
    expect(row?.client_uuid).toBeTruthy();
    expect(JSON.parse(row!.payload)).toMatchObject({
      name: "Rent offline",
      next_due_date: "2027-01-15T00:00:00.000Z",
      localReminderId: rem.id,
    });

    posts.length = 0;
    mode = "online";
    await expect(flushSyncOutbox()).resolves.toBe(1);
    expect(await pendingOutboxCount()).toBe(0);
    const post = posts.find((p) => p.url.endsWith("/api/reminders"));
    expect(post?.method).toBe("POST");
    expect(post?.body).toMatchObject({ name: "Rent offline", recurrence: "monthly", note: "flat" });
    expect(post?.body.client_uuid).toBe(row?.client_uuid);
    expect(post?.body.localReminderId).toBeUndefined();
  });

  test("offline updateReminder and pause queue, flush sends PATCHes", async () => {
    mode = "offline";
    const base = await createReminder({ name: "To edit", next_due_date: "2027-02-01T00:00:00.000Z", recurrence: "monthly" });
    await clearOutbox();

    mode = "offline";
    const edited = await updateReminder(base.id, { name: "Edited offline", note: "n" });
    expect(edited?.name).toBe("Edited offline");
    const paused = await pauseReminder(base.id);
    expect(paused?.status).toBe("PAUSED");
    expect(await pendingOutboxCount()).toBe(2);

    const db = await getDb();
    const rows = await db.getAllAsync<{ kind: string; payload: string }>(
      "SELECT kind, payload FROM sync_outbox WHERE status = 'pending' ORDER BY id",
    );
    expect(rows.map((r) => r.kind)).toEqual(["updateReminder", "updateReminder"]);
    expect(JSON.parse(rows[0].payload)).toEqual({ reminderId: base.id, data: { name: "Edited offline", note: "n" } });
    expect(JSON.parse(rows[1].payload)).toEqual({ reminderId: base.id, data: { status: "PAUSED" } });

    posts.length = 0;
    mode = "online";
    await expect(flushSyncOutbox()).resolves.toBe(2);
    expect(await pendingOutboxCount()).toBe(0);
    const patches = posts.filter((p) => p.method === "PATCH");
    expect(patches).toHaveLength(2);
    expect(patches[0].url).toBe(`http://server.test/api/reminders/${base.id}`);
    expect(patches[0].body).toEqual({ name: "Edited offline", note: "n" });
    expect(patches[1].url).toBe(`http://server.test/api/reminders/${base.id}`);
    expect(patches[1].body).toEqual({ status: "PAUSED" });
  });

  test("offline deleteReminder queues and flush sends DELETE", async () => {
    mode = "offline";
    const base = await createReminder({ name: "Delete me", next_due_date: "2027-02-01T00:00:00.000Z", recurrence: "one_time" });
    await clearOutbox();

    mode = "offline";
    await deleteReminder(base.id);
    expect(await pendingOutboxCount()).toBe(1);

    const db = await getDb();
    const gone = await db.getFirstAsync<{ id: number }>("SELECT id FROM payment_reminders WHERE id = ?", base.id);
    expect(gone).toBeNull();
    const row = await db.getFirstAsync<{ kind: string; payload: string }>(
      "SELECT kind, payload FROM sync_outbox WHERE status = 'pending' ORDER BY id DESC LIMIT 1",
    );
    expect(row?.kind).toBe("deleteReminder");
    expect(JSON.parse(row!.payload)).toEqual({ reminderId: base.id });

    posts.length = 0;
    mode = "online";
    await expect(flushSyncOutbox()).resolves.toBe(1);
    expect(await pendingOutboxCount()).toBe(0);
    const del = posts.find((p) => p.method === "DELETE");
    expect(del?.url).toBe(`http://server.test/api/reminders/${base.id}`);
    expect(del?.body).toBeUndefined();
  });

  test("create-then-update-then-delete reminder offline flushes POST then PATCH/DELETE with the SERVER id", async () => {
    mode = "offline";
    const created = await createReminder({ name: "Short lived", next_due_date: "2027-03-01T00:00:00.000Z", recurrence: "monthly" });
    await updateReminder(created.id, { note: "edited offline" });
    await deleteReminder(created.id);
    expect(await pendingOutboxCount()).toBe(3);

    const db = await getDb();
    const kinds = (await db.getAllAsync<{ kind: string }>("SELECT kind FROM sync_outbox WHERE status = 'pending' ORDER BY id")).map((r) => r.kind);
    expect(kinds).toEqual(["createReminder", "updateReminder", "deleteReminder"]);

    posts.length = 0;
    mode = "online";
    await expect(flushSyncOutbox()).resolves.toBe(3);
    expect(await pendingOutboxCount()).toBe(0);

    expect(posts.map((p) => p.method)).toEqual(["POST", "PATCH", "DELETE"]);
    const [createPost, patch, del] = posts;
    expect(createPost.url).toBe("http://server.test/api/reminders");
    expect(createPost.body).toMatchObject({ name: "Short lived" });
    expect(createPost.body.client_uuid).toBeTruthy();
    expect(createPost.body.localReminderId).toBeUndefined();
    // The mock server assigns reminder id 9301 to the create.
    expect(patch.url).toBe("http://server.test/api/reminders/9301");
    expect(patch.body).toEqual({ note: "edited offline" });
    expect(del.url).toBe("http://server.test/api/reminders/9301");
    expect(patch.url).not.toContain(`/${created.id}`);
    expect(del.url).not.toContain(`/${created.id}`);
  });

  test("an interrupted flush persists the reminder remap in the stored payload", async () => {
    mode = "offline";
    const created = await createReminder({ name: "Persist remap", next_due_date: "2027-03-01T00:00:00.000Z", recurrence: "monthly" });
    await updateReminder(created.id, { name: "Persist remap edited" });
    expect(await pendingOutboxCount()).toBe(2);

    posts.length = 0;
    mode = "failAfterFirst";
    await expect(flushSyncOutbox()).resolves.toBe(1);
    expect(await pendingOutboxCount()).toBe(1);

    const db = await getDb();
    const row = await db.getFirstAsync<{ kind: string; payload: string }>(
      "SELECT kind, payload FROM sync_outbox WHERE status = 'pending' ORDER BY id DESC LIMIT 1",
    );
    expect(row?.kind).toBe("updateReminder");
    expect(JSON.parse(row!.payload)).toEqual({ reminderId: 9301, data: { name: "Persist remap edited" } });

    posts.length = 0;
    mode = "online";
    await expect(flushSyncOutbox()).resolves.toBe(1);
    expect(await pendingOutboxCount()).toBe(0);
    const patch = posts.find((p) => p.method === "PATCH");
    expect(patch?.url).toBe("http://server.test/api/reminders/9301");
    expect(patch?.body).toEqual({ name: "Persist remap edited" });
  });

  test("offline updateVaultDocument with a replacement file queues base64 and flush PUTs it", async () => {
    mode = "offline";
    const doc = await addVaultDocument({
      name: "Old doc",
      file_name: "old.pdf",
      mime_type: "application/pdf",
      bytes: new Uint8Array([104, 105]),
    });
    await clearOutbox();

    mode = "offline";
    const updated = await updateVaultDocument(doc.id, {
      name: "New doc",
      expiry_date: "2031-01-01",
      note: "n2",
      folder: "F2",
      file: { file_name: "new.png", mime_type: "image/png", bytes: new Uint8Array([1, 2, 3]) },
    });
    expect(updated).toMatchObject({ name: "New doc", file_name: "new.png", mime_type: "image/png" });
    expect(await pendingOutboxCount()).toBe(1);

    const db = await getDb();
    const row = await db.getFirstAsync<{ kind: string; payload: string }>(
      "SELECT kind, payload FROM sync_outbox WHERE status = 'pending' ORDER BY id DESC LIMIT 1",
    );
    expect(row?.kind).toBe("updateVaultDocument");
    expect(JSON.parse(row!.payload)).toEqual({
      documentId: doc.id,
      name: "New doc",
      expiry_date: "2031-01-01",
      note: "n2",
      folder: "F2",
      file: { file_name: "new.png", mime_type: "image/png", data: "AQID" },
    });

    posts.length = 0;
    mode = "online";
    await expect(flushSyncOutbox()).resolves.toBe(1);
    expect(await pendingOutboxCount()).toBe(0);
    const put = posts.find((p) => p.method === "PUT");
    expect(put?.url).toBe(`http://server.test/api/vault/${doc.id}`);
    expect(put?.body).toEqual({
      name: "New doc",
      expiry_date: "2031-01-01",
      note: "n2",
      folder: "F2",
      file: { file_name: "new.png", mime_type: "image/png", data: "AQID" },
    });
  });

  test("offline deleteVaultDocument queues and flush sends DELETE", async () => {
    mode = "offline";
    const doc = await addVaultDocument({
      name: "Delete doc",
      file_name: "d.pdf",
      mime_type: "application/pdf",
      bytes: new Uint8Array([104, 105]),
    });
    await clearOutbox();

    mode = "offline";
    await deleteVaultDocument(doc.id);
    expect(await pendingOutboxCount()).toBe(1);

    const db = await getDb();
    const gone = await db.getFirstAsync<{ id: number }>("SELECT id FROM vault_documents WHERE id = ?", doc.id);
    expect(gone).toBeNull();
    const row = await db.getFirstAsync<{ kind: string; payload: string }>(
      "SELECT kind, payload FROM sync_outbox WHERE status = 'pending' ORDER BY id DESC LIMIT 1",
    );
    expect(row?.kind).toBe("deleteVaultDocument");
    expect(JSON.parse(row!.payload)).toEqual({ documentId: doc.id });

    posts.length = 0;
    mode = "online";
    await expect(flushSyncOutbox()).resolves.toBe(1);
    expect(await pendingOutboxCount()).toBe(0);
    const del = posts.find((p) => p.method === "DELETE");
    expect(del?.url).toBe(`http://server.test/api/vault/${doc.id}`);
  });

  test("create-vault-then-update (then delete) offline flush remaps the document id", async () => {
    mode = "offline";
    const doc = await addVaultDocument({
      name: "Created offline",
      file_name: "c.pdf",
      mime_type: "application/pdf",
      bytes: new Uint8Array([104, 105]),
    });
    await updateVaultDocument(doc.id, {
      name: "Created then edited",
      folder: "X",
      file: { file_name: "c2.pdf", mime_type: "application/pdf", bytes: new Uint8Array([4, 5, 6]) },
    });
    await deleteVaultDocument(doc.id);
    expect(await pendingOutboxCount()).toBe(3);

    const db = await getDb();
    const rows = await db.getAllAsync<{ kind: string; payload: string }>(
      "SELECT kind, payload FROM sync_outbox WHERE status = 'pending' ORDER BY id",
    );
    expect(rows.map((r) => r.kind)).toEqual(["createVaultDocument", "updateVaultDocument", "deleteVaultDocument"]);
    expect(JSON.parse(rows[0].payload)).toMatchObject({ name: "Created offline", localDocumentId: doc.id });

    posts.length = 0;
    mode = "online";
    await expect(flushSyncOutbox()).resolves.toBe(3);
    expect(await pendingOutboxCount()).toBe(0);

    expect(posts.map((p) => p.method)).toEqual(["POST", "PUT", "DELETE"]);
    const [createPost, put, del] = posts;
    expect(createPost.url).toBe("http://server.test/api/vault");
    expect(createPost.body).toMatchObject({ name: "Created offline", file_name: "c.pdf", data: "aGk=" });
    expect(createPost.body.client_uuid).toBeTruthy();
    expect(createPost.body.localDocumentId).toBeUndefined();
    // The mock server assigns vault document id 9201 to the create.
    expect(put.url).toBe("http://server.test/api/vault/9201");
    expect(put.body).toMatchObject({
      name: "Created then edited",
      folder: "X",
      file: { file_name: "c2.pdf", mime_type: "application/pdf", data: "BAUG" },
    });
    expect(del.url).toBe("http://server.test/api/vault/9201");
    expect(put.url).not.toContain(`/${doc.id}`);
    expect(del.url).not.toContain(`/${doc.id}`);
  });

  test("offline createAsset queues and flush POSTs client_uuid, op deleted", async () => {
    mode = "offline";
    const acct = await createAsset({ name: "Offline bank", platform: "GX", category: "CASH", amount: 500 });
    expect(acct.name).toBe("Offline bank");
    expect(acct.price).toBe(500);
    expect(await pendingOutboxCount()).toBe(1);

    const db = await getDb();
    const row = await db.getFirstAsync<{ kind: string; client_uuid: string; payload: string }>(
      "SELECT kind, client_uuid, payload FROM sync_outbox WHERE status = 'pending' ORDER BY id DESC LIMIT 1",
    );
    expect(row?.kind).toBe("createAsset");
    expect(row?.client_uuid).toBeTruthy();
    expect(JSON.parse(row!.payload)).toMatchObject({ name: "Offline bank", platform: "GX", amount: 500, localAssetId: acct.id });

    posts.length = 0;
    mode = "online";
    await expect(flushSyncOutbox()).resolves.toBe(1);
    expect(await pendingOutboxCount()).toBe(0);
    const post = posts.find((p) => p.url.endsWith("/api/assets") && p.method === "POST");
    expect(post?.body).toMatchObject({ name: "Offline bank", platform: "GX", category: "CASH", amount: 500 });
    expect(post?.body.client_uuid).toBe(row?.client_uuid);
    expect(post?.body.localAssetId).toBeUndefined();
  });

  test("offline createAllocation queues and flush POSTs client_uuid against its account", async () => {
    mode = "offline";
    const line = await addAllocation({ asset_id: assetId, label: "Offline line", category: "CASH", amount: 250 });
    expect(line.asset_id).toBe(assetId);
    expect(await pendingOutboxCount()).toBe(1);

    const db = await getDb();
    const row = await db.getFirstAsync<{ kind: string; client_uuid: string; payload: string }>(
      "SELECT kind, client_uuid, payload FROM sync_outbox WHERE status = 'pending' ORDER BY id DESC LIMIT 1",
    );
    expect(row?.kind).toBe("createAllocation");
    expect(JSON.parse(row!.payload)).toMatchObject({ asset_id: assetId, label: "Offline line", localAllocationId: line.id });

    posts.length = 0;
    mode = "online";
    await expect(flushSyncOutbox()).resolves.toBe(1);
    expect(await pendingOutboxCount()).toBe(0);
    const post = posts.find((p) => p.url.endsWith("/api/assets/allocations") && p.method === "POST");
    expect(post?.body).toMatchObject({ asset_id: assetId, label: "Offline line", amount: 250 });
    expect(post?.body.client_uuid).toBe(row?.client_uuid);
    expect(post?.body.localAllocationId).toBeUndefined();
  });

  test("createAsset-then-createAllocation offline flush remaps the asset id", async () => {
    mode = "offline";
    const acct = await createAsset({ name: "Remap bank", category: "CASH" });
    const line = await addAllocation({ asset_id: acct.id, label: "After create", category: "CASH", amount: 300 });
    expect(line.asset_id).toBe(acct.id);
    expect(await pendingOutboxCount()).toBe(2);

    const db = await getDb();
    const kinds = (await db.getAllAsync<{ kind: string }>("SELECT kind FROM sync_outbox WHERE status = 'pending' ORDER BY id")).map((r) => r.kind);
    expect(kinds).toEqual(["createAsset", "createAllocation"]);

    posts.length = 0;
    mode = "online";
    await expect(flushSyncOutbox()).resolves.toBe(2);
    expect(await pendingOutboxCount()).toBe(0);

    const acctPost = posts.find((p) => p.url.endsWith("/api/assets") && p.method === "POST");
    const linePost = posts.find((p) => p.url.endsWith("/api/assets/allocations") && p.method === "POST");
    expect(acctPost?.body.client_uuid).toBeTruthy();
    // The mock server assigns account id 9401 to the create.
    expect(linePost?.body.asset_id).toBe(9401);
    expect(linePost?.body.asset_id).not.toBe(acct.id);
    expect(linePost?.body.client_uuid).toBeTruthy();
    expect(linePost?.body.client_uuid).not.toBe(acctPost?.body.client_uuid);
  });

  test("an interrupted flush persists the allocation's asset remap in the stored payload", async () => {
    mode = "offline";
    const acct = await createAsset({ name: "Persist bank", category: "CASH" });
    await addAllocation({ asset_id: acct.id, label: "Persist line", category: "CASH", amount: 100 });
    expect(await pendingOutboxCount()).toBe(2);

    posts.length = 0;
    mode = "online";
    failAtPost = "/api/assets/allocations";
    await expect(flushSyncOutbox()).resolves.toBe(1);
    expect(await pendingOutboxCount()).toBe(1);

    const db = await getDb();
    const row = await db.getFirstAsync<{ kind: string; payload: string }>(
      "SELECT kind, payload FROM sync_outbox WHERE status = 'pending' ORDER BY id DESC LIMIT 1",
    );
    expect(row?.kind).toBe("createAllocation");
    expect(JSON.parse(row!.payload)).toMatchObject({ asset_id: 9401, label: "Persist line" });

    posts.length = 0;
    failAtPost = null;
    await expect(flushSyncOutbox()).resolves.toBe(1);
    expect(await pendingOutboxCount()).toBe(0);
    const linePost = posts.find((p) => p.url.endsWith("/api/assets/allocations") && p.method === "POST");
    expect(linePost?.body.asset_id).toBe(9401);
  });

  test("offline createLiability queues and flush POSTs client_uuid (server makes its own reminder)", async () => {
    mode = "offline";
    const debt = await createLiability({
      name: "Offline debt",
      category: "debt",
      total_balance: 900,
      monthly_payment: 100,
      reminder_due_date: "2027-02-01",
    });
    expect(debt.name).toBe("Offline debt");
    expect(debt.reminder_id).toBeTruthy(); // made locally, not queued separately
    expect(await pendingOutboxCount()).toBe(1);

    const db = await getDb();
    const row = await db.getFirstAsync<{ kind: string; client_uuid: string; payload: string }>(
      "SELECT kind, client_uuid, payload FROM sync_outbox WHERE status = 'pending' ORDER BY id DESC LIMIT 1",
    );
    expect(row?.kind).toBe("createLiability");
    expect(JSON.parse(row!.payload)).toMatchObject({
      name: "Offline debt",
      total_balance: 900,
      reminder_due_date: "2027-02-01",
      localLiabilityId: debt.id,
    });

    posts.length = 0;
    mode = "online";
    await expect(flushSyncOutbox()).resolves.toBe(1);
    expect(await pendingOutboxCount()).toBe(0);
    const post = posts.find((p) => p.url.endsWith("/api/liabilities") && p.method === "POST");
    expect(post?.body).toMatchObject({
      name: "Offline debt",
      category: "debt",
      total_balance: 900,
      monthly_payment: 100,
      reminder_due_date: "2027-02-01",
    });
    expect(post?.body.client_uuid).toBe(row?.client_uuid);
    expect(post?.body.localLiabilityId).toBeUndefined();
  });

  test("createAsset-then-createLiability offline flush remaps pay_from_asset_id", async () => {
    mode = "offline";
    const acct = await createAsset({ name: "Pay-from bank", category: "CASH" });
    await createLiability({ name: "Linked debt", category: "debt", total_balance: 100, monthly_payment: 10, pay_from_asset_id: acct.id });
    expect(await pendingOutboxCount()).toBe(2);

    posts.length = 0;
    mode = "online";
    await expect(flushSyncOutbox()).resolves.toBe(2);
    expect(await pendingOutboxCount()).toBe(0);
    const post = posts.find((p) => p.url.endsWith("/api/liabilities") && p.method === "POST");
    expect(post?.body.pay_from_asset_id).toBe(9401);
    expect(post?.body.pay_from_asset_id).not.toBe(acct.id);
  });

  test("createLiability-then-payLiability offline flush remaps the liability id", async () => {
    mode = "offline";
    const debt = await createLiability({ name: "Pay me", category: "debt", total_balance: 300, monthly_payment: 100 });
    const paid = await payLiability(debt.id, { amount: 100, assetId });
    expect(paid.amount).toBe(100);
    expect(await pendingOutboxCount()).toBe(2);

    const db = await getDb();
    const kinds = (await db.getAllAsync<{ kind: string }>("SELECT kind FROM sync_outbox WHERE status = 'pending' ORDER BY id")).map((r) => r.kind);
    expect(kinds).toEqual(["createLiability", "payLiability"]);

    posts.length = 0;
    mode = "online";
    await expect(flushSyncOutbox()).resolves.toBe(2);
    expect(await pendingOutboxCount()).toBe(0);
    // The mock server assigns liability id 9601 to the create.
    const payPost = posts.find((p) => p.url.includes("/pay"));
    expect(payPost?.url).toBe("http://server.test/api/liabilities/9601/pay");
    expect(payPost?.url).not.toContain(`/${debt.id}/pay`);
    expect(payPost?.body.client_uuid).toBeTruthy();
  });

  test("offline createGoal queues and flush POSTs client_uuid with its sources", async () => {
    mode = "offline";
    const goal = await createGoal({ name: "Offline goal", target_amount: 1000, sources: [{ allocation_id: lineId, earmark_amount: 200 }] });
    expect(goal.name).toBe("Offline goal");
    expect(await pendingOutboxCount()).toBe(1);

    const db = await getDb();
    const row = await db.getFirstAsync<{ kind: string; client_uuid: string; payload: string }>(
      "SELECT kind, client_uuid, payload FROM sync_outbox WHERE status = 'pending' ORDER BY id DESC LIMIT 1",
    );
    expect(row?.kind).toBe("createGoal");
    expect(JSON.parse(row!.payload)).toMatchObject({
      name: "Offline goal",
      target_amount: 1000,
      sources: [{ allocation_id: lineId, earmark_amount: 200 }],
      localGoalId: goal.id,
    });

    posts.length = 0;
    mode = "online";
    await expect(flushSyncOutbox()).resolves.toBe(1);
    expect(await pendingOutboxCount()).toBe(0);
    const post = posts.find((p) => p.url.endsWith("/api/goals") && p.method === "POST");
    expect(post?.body).toMatchObject({ name: "Offline goal", target_amount: 1000, sources: [{ allocation_id: lineId, earmark_amount: 200 }] });
    expect(post?.body.client_uuid).toBe(row?.client_uuid);
    expect(post?.body.localGoalId).toBeUndefined();
  });

  test("createAsset-then-createAllocation-then-createGoal offline flush remaps the goal's source allocation id", async () => {
    mode = "offline";
    const acct = await createAsset({ name: "Goal bank", category: "CASH" });
    const line = await addAllocation({ asset_id: acct.id, label: "Goal line", category: "CASH", amount: 800 });
    await createGoal({ name: "Chained goal", target_amount: 500, sources: [{ allocation_id: line.id, earmark_amount: null }] });
    expect(await pendingOutboxCount()).toBe(3);

    const db = await getDb();
    const kinds = (await db.getAllAsync<{ kind: string }>("SELECT kind FROM sync_outbox WHERE status = 'pending' ORDER BY id")).map((r) => r.kind);
    expect(kinds).toEqual(["createAsset", "createAllocation", "createGoal"]);

    posts.length = 0;
    mode = "online";
    await expect(flushSyncOutbox()).resolves.toBe(3);
    expect(await pendingOutboxCount()).toBe(0);

    const linePost = posts.find((p) => p.url.endsWith("/api/assets/allocations") && p.method === "POST");
    const goalPost = posts.find((p) => p.url.endsWith("/api/goals") && p.method === "POST");
    expect(linePost?.body.asset_id).toBe(9401);
    // The mock server assigns allocation id 9501 to the create.
    expect(goalPost?.body.sources).toEqual([{ allocation_id: 9501, earmark_amount: null }]);
    expect(goalPost?.body.client_uuid).toBeTruthy();
  });

  test("an interrupted flush persists the goal-source remap in the stored payload", async () => {
    mode = "offline";
    const acct = await createAsset({ name: "Persist goal bank", category: "CASH" });
    const line = await addAllocation({ asset_id: acct.id, label: "Persist goal line", category: "CASH", amount: 800 });
    await createGoal({ name: "Persist goal", target_amount: 500, sources: [{ allocation_id: line.id, earmark_amount: 100 }] });
    expect(await pendingOutboxCount()).toBe(3);

    posts.length = 0;
    mode = "online";
    failAtPost = "/api/goals";
    await expect(flushSyncOutbox()).resolves.toBe(2);
    expect(await pendingOutboxCount()).toBe(1);

    const db = await getDb();
    const row = await db.getFirstAsync<{ kind: string; payload: string }>(
      "SELECT kind, payload FROM sync_outbox WHERE status = 'pending' ORDER BY id DESC LIMIT 1",
    );
    expect(row?.kind).toBe("createGoal");
    expect(JSON.parse(row!.payload).sources).toEqual([{ allocation_id: 9501, earmark_amount: 100 }]);

    posts.length = 0;
    failAtPost = null;
    await expect(flushSyncOutbox()).resolves.toBe(1);
    expect(await pendingOutboxCount()).toBe(0);
    const goalPost = posts.find((p) => p.url.endsWith("/api/goals") && p.method === "POST");
    expect(goalPost?.body.sources).toEqual([{ allocation_id: 9501, earmark_amount: 100 }]);
  });

  test("offline repeatTransaction queues createRecurring; flush remaps the transaction id and a following recordRepeat the repeat id", async () => {
    mode = "offline";
    const txn = await createTransaction({
      type: "expense",
      amount: 40,
      category: "bills",
      description: "Chain repeat",
      allocation_id: lineId,
      occurred_at: "2026-11-25T12:00:00.000Z",
    });
    const repeat = await repeatMonthly(txn);
    expect(repeat.next_due).toBe("2026-12-25");
    const recorded = await recordRepeat(repeat.id);
    expect(recorded.amount).toBe(40);
    expect(await pendingOutboxCount()).toBe(3);

    const db = await getDb();
    const rows = await db.getAllAsync<{ kind: string; payload: string }>(
      "SELECT kind, payload FROM sync_outbox WHERE status = 'pending' ORDER BY id",
    );
    expect(rows.map((r) => r.kind)).toEqual(["createTransaction", "createRecurring", "recordRepeat"]);
    expect(JSON.parse(rows[1].payload)).toEqual({ transactionId: txn.id, frequency: "MONTHLY", localRecurringId: repeat.id });
    expect(JSON.parse(rows[2].payload)).toMatchObject({ repeatId: repeat.id });

    posts.length = 0;
    mode = "online";
    await expect(flushSyncOutbox()).resolves.toBe(3);
    expect(await pendingOutboxCount()).toBe(0);

    const repeatPost = posts.find((p) => p.url.endsWith("/api/recurring") && p.method === "POST");
    // The mock server assigns transaction id 9001 and repeat id 9801 to the creates.
    expect(repeatPost?.body).toMatchObject({ transaction_id: 9001, frequency: "MONTHLY" });
    expect(repeatPost?.body.transaction_id).not.toBe(txn.id);
    expect(repeatPost?.body.client_uuid).toBeTruthy();
    expect(repeatPost?.body.localRecurringId).toBeUndefined();
    const recordPost = posts.find((p) => p.url.includes("/record"));
    expect(recordPost?.url).toBe("http://server.test/api/recurring/9801/record");
    expect(recordPost?.url).not.toContain(`/${repeat.id}/record`);
  });

  test("enqueue stamps the current session user on the queued op", async () => {
    mode = "offline";
    await createTransaction({ type: "expense", amount: 21, category: "food", description: "Stamped", allocation_id: lineId });
    const db = await getDb();
    const row = await db.getFirstAsync<{ user_id: string | null }>(
      "SELECT user_id FROM sync_outbox WHERE status = 'pending' ORDER BY id DESC LIMIT 1",
    );
    expect(row?.user_id).toBe("u1");

    // Cleanup: flush so later tests start with an empty queue.
    mode = "online";
    await expect(flushSyncOutbox()).resolves.toBe(1);
    expect(await pendingOutboxCount()).toBe(0);
  });

  test("flush no-ops without a session, skips another account's ops, and flushes legacy NULL rows", async () => {
    mode = "offline";
    // One op owned by u1, then one legacy op with no owner. Signed-out is
    // gated now, so the legacy NULL-stamped row is enqueued directly (signed
    // out), exactly as a pre-stamping build would have left it.
    await createTransaction({ type: "expense", amount: 31, category: "food", description: "Mine", allocation_id: lineId });
    await clearServerSession();
    await enqueueOp("createTransaction", { type: "expense", amount: 32, category: "food", description: "Legacy", allocation_id: lineId });

    const db = await getDb();
    const rows = await db.getAllAsync<{ user_id: string | null }>(
      "SELECT user_id FROM sync_outbox WHERE status = 'pending' ORDER BY id",
    );
    expect(rows.map((r) => r.user_id)).toEqual(["u1", null]);

    // No session: nothing is pushed, everything stays pending.
    posts.length = 0;
    mode = "online";
    await expect(flushSyncOutbox()).resolves.toBe(0);
    expect(posts.filter((p) => p.url.includes("/api/transactions"))).toEqual([]);
    expect(await pendingOutboxCount()).toBe(2);

    // Signed in as another account: u1's op is skipped, the legacy NULL op flushes.
    await setServerSession({ token: "tok-u2", userId: "u2", email: "u2@example.com" });
    await expect(flushSyncOutbox()).resolves.toBe(1);
    expect(await pendingOutboxCount()).toBe(1);
    const flushedPosts = posts.filter((p) => p.url.includes("/api/transactions"));
    expect(flushedPosts).toHaveLength(1);
    expect(flushedPosts[0].body).toMatchObject({ amount: 32 });

    // Back as the owner: the skipped op flushes.
    await setServerSession({ token: "tok-u1", userId: "u1", email: "u1@example.com" });
    await expect(flushSyncOutbox()).resolves.toBe(1);
    expect(await pendingOutboxCount()).toBe(0);
    const allPosts = posts.filter((p) => p.url.includes("/api/transactions"));
    expect(allPosts).toHaveLength(2);
    expect(allPosts[1].body).toMatchObject({ amount: 31 });
  });

  test("listPendingOps returns only the current account's pending ops, oldest first", async () => {
    await clearOutbox();
    expect(await listPendingOps()).toEqual([]);

    // Inserted out of eligibility order on purpose: a failed row and a
    // non-pending row bracket the two rows this account should see (its own
    // pending op, then a legacy NULL-stamped one), with another account's
    // pending op filtered out.
    const db = await getDb();
    const insert = (uuid: string, kind: string, status: string, userId: string | null, createdAt: string) =>
      db.runAsync(
        "INSERT INTO sync_outbox (client_uuid, kind, payload, status, user_id, created_at) VALUES (?, ?, '{}', ?, ?, ?)",
        uuid,
        kind,
        status,
        userId,
        createdAt,
      );
    await insert("pend-failed", "createTransaction", "failed", "u1", "2026-01-01T00:00:00.000Z");
    await insert("pend-mine", "createTransaction", "pending", "u1", "2026-01-02T00:00:00.000Z");
    await insert("pend-done", "createGoal", "done", "u1", "2026-01-03T00:00:00.000Z");
    await insert("pend-legacy", "createGoal", "pending", null, "2026-01-04T00:00:00.000Z");
    await insert("pend-other", "createAsset", "pending", "u2", "2026-01-05T00:00:00.000Z");

    const ops = await listPendingOps();
    expect(ops.map((o) => o.client_uuid)).toEqual(["pend-mine", "pend-legacy"]);
    expect(ops.map((o) => o.kind)).toEqual(["createTransaction", "createGoal"]);
    expect(ops[0].id).toBeLessThan(ops[1].id); // oldest first
    expect(ops[0].created_at).toBe("2026-01-02T00:00:00.000Z");

    await clearOutbox();
    expect(await listPendingOps()).toEqual([]);
  });

  test("listPendingOps is empty when signed out", async () => {
    await clearOutbox();
    mode = "offline";
    await createTransaction({ type: "expense", amount: 41, category: "food", description: "Pending signed-out", allocation_id: lineId });
    expect(await listPendingOps()).toHaveLength(1);

    await clearServerSession();
    await expect(listPendingOps()).resolves.toEqual([]);

    await clearOutbox();
  });
});
