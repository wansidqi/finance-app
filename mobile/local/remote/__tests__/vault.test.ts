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

import { addVaultDocument, deleteVaultDocument, getAllDocuments, getVaultDocumentData, updateVaultDocument } from "../vault";
import { setServerSession } from "../../server-session";

const doc = {
  id: 5, user_id: "u", category: "document", name: "IC", file_name: "ic.pdf", mime_type: "application/pdf", size_bytes: "4",
  expiry_date: null, note: null, folder: "ID", created_at: "2026-01-01T00:00:00.000Z", updated_at: "2026-01-02T00:00:00.000Z", data: "AAECAw==",
};
const mapped = {
  id: 5, name: "IC", file_name: "ic.pdf", mime_type: "application/pdf", size_bytes: 4, expiry_date: null, note: null, folder: "ID",
  created_at: "2026-01-01T00:00:00.000Z", updated_at: "2026-01-02T00:00:00.000Z",
};

test("getAllDocuments maps to metadata", async () => {
  reply(200, [doc]);
  expect(await getAllDocuments()).toEqual([mapped]);
  expect(calls[0]).toMatchObject({ method: "GET", url: "http://server.test:3000/api/vault" });
});

test("getVaultDocumentData decodes bytes; 404 is null", async () => {
  reply(200, doc);
  const d = await getVaultDocumentData(5);
  expect(Array.from(d!.data)).toEqual([0, 1, 2, 3]);
  expect(d).toMatchObject({ mime_type: "application/pdf", file_name: "ic.pdf" });
  reply(404, { error: "document not found" });
  expect(await getVaultDocumentData(5)).toBeNull();
});

test("addVaultDocument posts base64 and explicit nulls", async () => {
  reply(201, doc);
  const r = await addVaultDocument({ name: "IC", file_name: "ic.pdf", mime_type: "application/pdf", bytes: new Uint8Array([0, 1, 2, 3]), folder: "ID" });
  expect(calls[0]).toMatchObject({
    method: "POST", url: "http://server.test:3000/api/vault",
    body: { name: "IC", file_name: "ic.pdf", mime_type: "application/pdf", data: "AAECAw==", expiry_date: null, note: null, folder: "ID" },
  });
  expect(r).toEqual(mapped);
});

test("updateVaultDocument sends file only when given", async () => {
  reply(200, doc);
  await updateVaultDocument(5, { name: "IC2" });
  expect(calls[0]).toMatchObject({ method: "PUT", url: "http://server.test:3000/api/vault/5", body: { name: "IC2", expiry_date: null, note: null, folder: null } });
  expect(calls[0].body).not.toHaveProperty("file");
  await updateVaultDocument(5, { name: "IC2", note: "n", file: { file_name: "b.pdf", mime_type: "application/pdf", bytes: new Uint8Array([1]) } });
  expect(calls[1].body.file).toEqual({ file_name: "b.pdf", mime_type: "application/pdf", data: "AQ==" });
  expect(calls[1].body.note).toBe("n");
});

test("deleteVaultDocument", async () => {
  reply(204);
  await deleteVaultDocument(5);
  expect(calls[0]).toMatchObject({ method: "DELETE", url: "http://server.test:3000/api/vault/5" });
});
