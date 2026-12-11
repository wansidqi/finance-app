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
// Server mode must never touch the device database.
jest.mock("expo-sqlite", () => ({
  openDatabaseAsync: async () => {
    throw new Error("device SQLite used in server mode");
  },
}));
jest.mock("../../state-location-service", () => ({
  getStoredLocation: async () => ({ state: "selangor", method: "gps", rawRegion: "Selangor", detectedAt: "x" }),
}));

const LIVE = process.env.LIVE_SERVER_URL;
if (LIVE) process.env.EXPO_PUBLIC_DATA_API_URL = LIVE;
const d = LIVE ? describe : describe.skip;

import { setDataSource } from "../../data-source";
import { serverGet, serverPost } from "../../server-api";
import { clearLiveUser, registerLiveUser } from "../../live-auth";
import { addReceipt, deleteReceipt, deleteReceiptsByTransaction, getReceiptData, getReceiptsByTransaction } from "../../receipt-service";

d("receipts (live server)", () => {
  beforeAll(async () => {
    await registerLiveUser(LIVE, "live-receipts-");
    await setDataSource("server");
  });

  test("add, list, read bytes, delete", async () => {
    const acct = await serverPost("/api/assets", { name: "R Bank", platform: "B", category: "CASH", amount: 500 });
    const alloc = (await serverGet("/api/assets/" + acct.id + "/allocations"))[0];
    const tx = await serverPost("/api/transactions", { type: "expense", amount: 10, occurred_at: "2026-01-01T00:00:00.000Z", category: "CASH", allocation_id: alloc.id });

    expect(await getReceiptsByTransaction(tx.id)).toEqual([]);

    const bytes = new Uint8Array(3000).map((_, i) => (i * 31) % 256);
    const r1 = await addReceipt({ transaction_id: tx.id, file_name: "a.bin", mime_type: "application/octet-stream", bytes });
    expect(r1).toMatchObject({ transaction_id: tx.id, file_name: "a.bin", mime_type: "application/octet-stream", size_bytes: 3000 });
    expect(r1).not.toHaveProperty("data");
    expect(typeof r1.id).toBe("number");
    const r2 = await addReceipt({ transaction_id: tx.id, file_name: "b.png", mime_type: "image/png", bytes: new Uint8Array([9]) });

    const list = await getReceiptsByTransaction(tx.id);
    expect(list.map((r) => r.id)).toEqual([r2.id, r1.id]); // newest first
    expect(list[0]).not.toHaveProperty("data");

    const data = await getReceiptData(r1.id);
    expect(data).toMatchObject({ mime_type: "application/octet-stream", file_name: "a.bin" });
    expect(data!.data).toBeInstanceOf(Uint8Array);
    expect(Array.from(data!.data)).toEqual(Array.from(bytes));
    expect(await getReceiptData(999999999)).toBeNull();

    await deleteReceipt(r2.id);
    expect((await getReceiptsByTransaction(tx.id)).map((r) => r.id)).toEqual([r1.id]);
    await addReceipt({ transaction_id: tx.id, file_name: "c.png", mime_type: "image/png", bytes: new Uint8Array([1]) });
    await deleteReceiptsByTransaction(tx.id);
    expect(await getReceiptsByTransaction(tx.id)).toEqual([]);
  });

  test("a receipt for someone else's or a missing transaction is rejected", async () => {
    await expect(addReceipt({ transaction_id: 999999999, file_name: "x", mime_type: "image/png", bytes: new Uint8Array([1]) })).rejects.toThrow();
  });
});
