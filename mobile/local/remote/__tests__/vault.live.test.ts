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
import { clearLiveUser, registerLiveUser } from "../../live-auth";
import { addVaultDocument, deleteVaultDocument, getAllDocuments, getVaultDocumentData, updateVaultDocument } from "../../vault-service";

d("vault (live server)", () => {
  beforeAll(async () => {
    await registerLiveUser(LIVE, "live-vault-");
    await setDataSource("server");
  });

  test("add, list, read, update (with and without a new file), delete", async () => {
    expect(await getAllDocuments()).toEqual([]);

    const bytes = new Uint8Array(5000).map((_, i) => (i * 13 + 1) % 256);
    const a = await addVaultDocument({ name: "Passport", file_name: "p.pdf", mime_type: "application/pdf", bytes, expiry_date: "2030-01-01", note: "renew", folder: "ID" });
    expect(a).toMatchObject({ name: "Passport", file_name: "p.pdf", mime_type: "application/pdf", size_bytes: 5000, expiry_date: "2030-01-01", note: "renew", folder: "ID" });
    expect(a).not.toHaveProperty("data");
    const b = await addVaultDocument({ name: "Plain", file_name: "b.txt", mime_type: "text/plain", bytes: new Uint8Array([104, 105]) });
    expect(b).toMatchObject({ expiry_date: null, note: null, folder: null, size_bytes: 2 });

    const all = await getAllDocuments();
    expect(all.map((x) => x.id)).toEqual([b.id, a.id]); // newest first
    expect(all[0]).not.toHaveProperty("data");

    const data = await getVaultDocumentData(a.id);
    expect(data).toMatchObject({ mime_type: "application/pdf", file_name: "p.pdf" });
    expect(Array.from(data!.data)).toEqual(Array.from(bytes));
    expect(await getVaultDocumentData(999999999)).toBeNull();

    // No file: metadata only, bytes untouched; omitted optionals clear.
    const u1 = await updateVaultDocument(a.id, { name: "Passport 2", folder: "Travel" });
    expect(u1).toMatchObject({ id: a.id, name: "Passport 2", folder: "Travel", expiry_date: null, note: null, file_name: "p.pdf", size_bytes: 5000 });
    expect(Array.from((await getVaultDocumentData(a.id))!.data)).toEqual(Array.from(bytes));

    // With a file: bytes and file metadata replaced.
    const u2 = await updateVaultDocument(a.id, { name: "Passport 3", note: "n", file: { file_name: "q.png", mime_type: "image/png", bytes: new Uint8Array([1, 2, 3]) } });
    expect(u2).toMatchObject({ name: "Passport 3", note: "n", file_name: "q.png", mime_type: "image/png", size_bytes: 3 });
    expect(Array.from((await getVaultDocumentData(a.id))!.data)).toEqual([1, 2, 3]);

    await deleteVaultDocument(b.id);
    expect((await getAllDocuments()).map((x) => x.id)).toEqual([a.id]);
    await deleteVaultDocument(a.id);
    expect(await getAllDocuments()).toEqual([]);
  });
});
