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
beforeEach(() => {
  calls.length = 0;
});

import { addReceipt, deleteReceipt, deleteReceiptsByTransaction, getReceiptData, getReceiptsByTransaction } from "../receipts";

const meta = { id: 3, transaction_id: 7, file_name: "a.png", mime_type: "image/png", size_bytes: "4", created_at: "2026-01-01T00:00:00.000Z", user_id: "u", data: "AAECAw==" };

test("getReceiptsByTransaction lists metadata only", async () => {
  reply(200, [meta]);
  expect(await getReceiptsByTransaction(7)).toEqual([
    { id: 3, transaction_id: 7, file_name: "a.png", mime_type: "image/png", size_bytes: 4, created_at: "2026-01-01T00:00:00.000Z" },
  ]);
  expect(calls[0]).toMatchObject({ method: "GET", url: "http://server.test:3000/api/receipts/by-transaction/7" });
});

test("getReceiptData decodes base64 and maps 404 to null", async () => {
  reply(200, meta);
  const d = await getReceiptData(3);
  expect(d?.mime_type).toBe("image/png");
  expect(Array.from(d!.data)).toEqual([0, 1, 2, 3]);
  expect(d!.data).toBeInstanceOf(Uint8Array);
  reply(404, { error: "receipt not found" });
  expect(await getReceiptData(99)).toBeNull();
  reply(500, { error: "x" });
  await expect(getReceiptData(1)).rejects.toThrow();
});

test("addReceipt sends base64 and returns metadata without the data", async () => {
  reply(201, meta);
  const r = await addReceipt({ transaction_id: 7, file_name: "a.png", mime_type: "image/png", bytes: new Uint8Array([0, 1, 2, 3]) });
  expect(calls[0]).toMatchObject({ method: "POST", url: "http://server.test:3000/api/receipts", body: { transaction_id: 7, file_name: "a.png", mime_type: "image/png", data: "AAECAw==" } });
  expect(r).not.toHaveProperty("data");
  expect(r.size_bytes).toBe(4);
});

test("deleteReceipt and deleteReceiptsByTransaction", async () => {
  reply(204);
  await deleteReceipt(3);
  expect(calls[0]).toMatchObject({ method: "DELETE", url: "http://server.test:3000/api/receipts/3" });
  calls.length = 0;
  (global as any).fetch = jest.fn(async (url: string, init: any) => {
    calls.push({ url, method: init.method, body: undefined, headers: init.headers });
    if (init.method === "GET") return { ok: true, status: 200, text: async () => JSON.stringify([meta, { ...meta, id: 4 }]) };
    return { ok: true, status: 204, text: async () => "" };
  });
  await deleteReceiptsByTransaction(7);
  expect(calls.map((c) => c.method + " " + c.url.replace("http://server.test:3000", ""))).toEqual([
    "GET /api/receipts/by-transaction/7",
    "DELETE /api/receipts/3",
    "DELETE /api/receipts/4",
  ]);
});
