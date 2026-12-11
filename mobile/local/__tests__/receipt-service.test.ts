/**
 * Real-SQLite integration test (see integration.test.ts) covering receipt
 * attachments: BLOB round-trip fidelity and metadata reads never touching
 * the BLOB.
 *
 * Phase 2b chunk 4: signed-in + seeded with an unreachable server, so adds go
 * through the offline-catch path (local apply + outbox queue) and reads
 * through the mirror fallback. deleteReceipt/deleteTransaction are now
 * remote-only passthroughs (the server cascades receipts on transaction
 * delete) — covered server-side in scriptc-backend and by the wire-mapping
 * tests in local/remote/__tests__/receipts.test.ts.
 */
jest.mock("expo-sqlite", () => {
  const { DatabaseSync } = require("node:sqlite");
  const db = new DatabaseSync(":memory:");

  const facade = {
    execAsync: async (sql: string) => {
      db.exec(sql);
    },
    getAllAsync: async (sql: string, ...params: any[]) => {
      return db.prepare(sql).all(...params);
    },
    getFirstAsync: async (sql: string, ...params: any[]) => {
      return db.prepare(sql).get(...params) ?? null;
    },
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

import { cacheSeeded } from "../seed-state-cache";
import { setServerSession } from "../server-session";
import { addReceipt, getReceiptData, getReceiptsByTransaction } from "../receipt-service";
import { createTransaction } from "../transaction-service";

beforeEach(async () => {
  await setServerSession({ token: "tok", userId: "u1", email: "me@example.com" });
  await cacheSeeded(true);
  process.env.EXPO_PUBLIC_DATA_API_URL = "http://server.test";
  (global as any).fetch = jest.fn(async () => {
    throw new TypeError("network down");
  });
});

describe("receipt attachments (real SQLite via node:sqlite)", () => {
  test("stores and reads back BLOB bytes unmodified", async () => {
    const txn = await createTransaction({ type: "expense", amount: 25 });

    const bytes = new Uint8Array([1, 2, 3, 250, 255, 0]);
    const created = await addReceipt({
      transaction_id: txn.id,
      file_name: "receipt.jpg",
      mime_type: "image/jpeg",
      bytes,
    });

    const full = await getReceiptData(created.id);
    expect(full).not.toBeNull();
    expect(Array.from(full!.data)).toEqual(Array.from(bytes));
    expect(full!.mime_type).toBe("image/jpeg");
    expect(full!.file_name).toBe("receipt.jpg");
  });

  test("list metadata excludes the BLOB column", async () => {
    const txn = await createTransaction({ type: "expense", amount: 25 });

    await addReceipt({
      transaction_id: txn.id,
      file_name: "invoice.pdf",
      mime_type: "application/pdf",
      bytes: new Uint8Array([9, 9, 9]),
    });

    const list = await getReceiptsByTransaction(txn.id);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ file_name: "invoice.pdf", mime_type: "application/pdf", size_bytes: 3 });
    expect((list[0] as any).data).toBeUndefined();
  });

});
