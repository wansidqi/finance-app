/**
 * Offline reads: when the server cannot be reached, read functions fall back
 * to this phone's SQLite mirror (and record it), writes queue in the outbox,
 * and non-network errors (401) never fall back. Phase 2b chunk 4: setup runs
 * signed-in + seeded with the server unreachable (the offline-catch path) —
 * there is no preseed/device shortcut anymore; the outbox is cleared after
 * seeding so counts below are about queued writes only.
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

import { setDataSource } from "../data-source";
import { cacheSeeded } from "../seed-state-cache";
import { clearServerSession, setServerSession } from "../server-session";
{}import { getAllAssets, createAsset, getAllocations } from "../asset-service";
import { createTransaction, getAllTransactions } from "../transaction-service";
import { pendingOutboxCount } from "../sync-outbox";
import { getLastOfflineFallbackAt } from "../remote/offline";
import { getDb } from "../db";

/** Signed-in + seeded: reads go remote-first (offline falls back to the mirror). */
async function useServerReads(): Promise<void> {
  await setServerSession({ token: "tok", userId: "u1", email: "me@example.com" });
  await cacheSeeded(true);
}

/** Unreachable server: every fetch fails like a dropped network. */
function goOffline(): void {
  (global as any).fetch = jest.fn(async () => {
    throw new TypeError("network down");
  });
}

describe("server-mode offline reads fall back to the SQLite mirror", () => {
  let assetId: number;
  let lineId: number;

  beforeAll(async () => {
    process.env.EXPO_PUBLIC_DATA_API_URL = "http://server.test";
    await useServerReads();
    goOffline();
    await getDb();
    const asset = await createAsset({ name: "Bank", platform: "MaybankX", category: "CASH", amount: 500 });
    assetId = asset.id;
    lineId = (await getAllocations(assetId))[0].id;
    await createTransaction({ type: "expense", amount: 42.5, category: "food", description: "Seeded offline", allocation_id: lineId });
    // The seeding creates queued outbox ops via the offline-catch path; clear
    // them so the write test below counts only its own queued op.
    await (await getDb()).runAsync("DELETE FROM sync_outbox");
  }, 60000);

  beforeEach(async () => {
    await setDataSource("server");
    await useServerReads();
    goOffline();
  });

  afterAll(async () => {
    await setDataSource("device");
  });

  test("reads serve the mirror and record the fallback", async () => {
    const assets = await getAllAssets();
    expect(assets.map((a) => a.id)).toEqual([assetId]);

    const txns = await getAllTransactions();
    expect(txns.map((t) => t.description)).toEqual(["Seeded offline"]);

    expect(getLastOfflineFallbackAt()).not.toBeNull();
  });

  test("writes queue offline (phase B): applied locally and pending in the outbox", async () => {
    const txn = await createTransaction({ type: "expense", amount: 1, category: "food", description: "Nope", allocation_id: lineId });
    expect(txn.description).toBe("Nope");
    expect(await pendingOutboxCount()).toBe(1);
    await setDataSource("device");
    await clearServerSession();
    expect((await getAllTransactions()).map((t) => t.description)).toContain("Nope");
    await setDataSource("server");
    await useServerReads();
  });

  test("a 401 does not fall back", async () => {
    const before = getLastOfflineFallbackAt();
    (global as any).fetch = jest.fn(async () => ({
      ok: false,
      status: 401,
      text: async () => JSON.stringify({ error: "Signed out" }),
      json: async () => ({ error: "Signed out" }),
    }));
    await expect(getAllAssets()).rejects.toMatchObject({ status: 401 });
    expect(getLastOfflineFallbackAt()).toBe(before);
  });

  test("a successful round-trip clears the offline state", async () => {
    expect(getLastOfflineFallbackAt()).not.toBeNull();
    (global as any).fetch = jest.fn(async () => ({
      ok: true,
      status: 200,
      text: async () => "[]",
      json: async () => [],
    }));
    await expect(getAllAssets()).resolves.toEqual([]);
    expect(getLastOfflineFallbackAt()).toBeNull();
  });
});
