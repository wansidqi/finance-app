/**
 * "Copy server data to this phone": against a real (in-memory) SQLite and a fake data server.
 * Replaces the user tables, keeps device-only state, rolls back on failure, refuses an empty server.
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
        db.exec("BEGIN");
        try {
          await task(facade);
          db.exec("COMMIT");
        } catch (err) {
          db.exec("ROLLBACK");
          throw err;
        }
      },
    }),
  };
});

jest.mock("expo-secure-store", () => ({
  getItemAsync: jest.fn(async () => null),
  setItemAsync: jest.fn(async () => {}),
  deleteItemAsync: jest.fn(async () => {}),
}));

let mockUuidCounter = 0;
jest.mock("expo-crypto", () => ({ randomUUID: () => `uuid-${++mockUuidCounter}` }));

// The mirror stamp lives on the real filesystem; the account-switch tests
// only need to control which account the mirror was last pulled for.
let mockMirrorUserId: string | null = null;
jest.mock("@/local/remote/offline", () => {
  const actual = jest.requireActual("@/local/remote/offline");
  return { ...actual, getMirrorUserId: async () => mockMirrorUserId };
});

import * as SecureStore from "expo-secure-store";
import { getDb } from "@/local/db";
import { getImportSourceId } from "@/local/server-import-state";
import { clearServerSession, setServerSession } from "@/local/server-session";
import { isServerMode, setDataSource } from "@/local/data-source";
import { copyServerDataToDevice, ensureSeededServerMode, pruneLocalUserData, REPLACED_TABLES } from "../server-export";

let serverTables: Record<string, any[]> = {};
let requested: string[] = [];
let requestedHeaders: any[] = [];

function emptyServer() {
  const t: Record<string, any[]> = {};
  for (const x of REPLACED_TABLES) t[x.name] = [];
  return t;
}

function fullServer() {
  const t = emptyServer();
  t.assets = [{ id: 30, platform: "Maybank", category: "cash", name: "Savings", status: "ACTIVE", is_calculate: 1, created_at: "2026-03-01T08:00:00.000Z" }];
  t.asset_allocations = [{ id: 40, asset_id: 30, label: "Main", amount: 900, is_mine: 1, is_zakatable: 1, is_default: 1 }];
  t.transactions = [{ id: 50, type: "expense", amount: 12.5, allocation_id: 40, occurred_at: "2026-03-01T08:00:00.000Z", created_at: "2026-03-01T08:00:00.000Z" }];
  t.receipt_attachments = [{ id: 60, transaction_id: 50, file_name: "r.png", mime_type: "image/png", size_bytes: 5, data: "aGVsbG8=" }];
  return t;
}

beforeEach(async () => {
  requested = [];
  requestedHeaders = [];
  await clearServerSession();
  process.env.EXPO_PUBLIC_DATA_API_URL = "http://server.test/";
  (global as any).fetch = jest.fn(async (url: string, init: any) => {
    requested.push(url);
    requestedHeaders.push(init?.headers);
    const q = new URL(url);
    expect(q.pathname).toBe("/api/export");
    const names = (q.searchParams.get("tables") ?? "").split(",");
    const tables: Record<string, any[]> = {};
    for (const n of names) tables[n] = serverTables[n] ?? [];
    return { ok: true, status: 200, json: async () => ({ tables }) };
  });
});

async function seedPhone() {
  const db = await getDb();
  for (const t of ["transactions", "asset_allocations", "assets", "receipt_attachments"]) await db.runAsync(`DELETE FROM ${t}`);
  await db.runAsync("INSERT INTO assets (id, category, name) VALUES (1, 'cash', 'Old account')");
  await db.runAsync("INSERT INTO asset_allocations (id, asset_id, label, amount) VALUES (2, 1, 'Old', 5)");
  await db.runAsync("INSERT OR REPLACE INTO ui_settings (id, hide_amounts, theme_id) VALUES (1, 1, 'rose')");
  await db.runAsync("INSERT OR REPLACE INTO server_import_state (id, source_id, last_import_at) VALUES (1, 'old-device', '2026-01-01T00:00:00Z')");
}

test("replaces the user data with the server's, keeping its ids and links, and files as bytes", async () => {
  await seedPhone();
  serverTables = fullServer();
  const order: string[] = [];
  const report = await copyServerDataToDevice(async () => {
    order.push("snapshot");
    // Nothing deleted yet when the snapshot runs.
    const db = await getDb();
    expect((await db.getFirstAsync<{ n: number }>("SELECT COUNT(*) AS n FROM assets"))!.n).toBe(1);
  });
  expect(order).toEqual(["snapshot"]);
  expect(report.tables.assets).toBe(1);
  expect(report.replaced.assets).toBe(1);

  const db = await getDb();
  const assets = await db.getAllAsync<any>("SELECT * FROM assets");
  expect(assets.map((a) => [a.id, a.name])).toEqual([[30, "Savings"]]);
  // ISO stamp turned back into the phone's own format
  expect(assets[0].created_at).toBe("2026-03-01 08:00:00");
  const tx = (await db.getAllAsync<any>("SELECT * FROM transactions"))[0];
  expect(tx).toMatchObject({ id: 50, allocation_id: 40, amount: 12.5 });
  // occurred_at is written by the app itself and passes through unchanged
  expect(tx.occurred_at).toBe("2026-03-01T08:00:00.000Z");
  const rec = (await db.getAllAsync<any>("SELECT * FROM receipt_attachments"))[0];
  expect(Array.from(rec.data as Uint8Array)).toEqual([104, 101, 108, 108, 111]);
  expect(rec.transaction_id).toBe(50);
});

test("leaves device-only settings alone and makes this install a new device", async () => {
  await seedPhone();
  serverTables = fullServer();
  const before = await getImportSourceId();
  expect(before).toBe("old-device");
  await copyServerDataToDevice(async () => {});
  const db = await getDb();
  expect(await db.getFirstAsync<any>("SELECT hide_amounts, theme_id FROM ui_settings WHERE id = 1")).toEqual({ hide_amounts: 1, theme_id: "rose" });
  const state = await db.getFirstAsync<any>("SELECT source_id, last_import_at FROM server_import_state WHERE id = 1");
  expect(state.source_id).not.toBe("old-device");
  expect(state.last_import_at).toBeNull();
});

test("an empty server changes nothing and takes no snapshot", async () => {
  await seedPhone();
  serverTables = emptyServer();
  const snapshot = jest.fn(async () => {});
  await expect(copyServerDataToDevice(snapshot)).rejects.toThrow(/no data/);
  expect(snapshot).not.toHaveBeenCalled();
  const db = await getDb();
  expect((await db.getFirstAsync<{ n: number }>("SELECT COUNT(*) AS n FROM assets"))!.n).toBe(1);
});

test("a failure while writing rolls everything back", async () => {
  await seedPhone();
  serverTables = fullServer();
  // transactions.type is NOT NULL on the phone, so this row fails after assets were already replaced.
  serverTables.transactions = [{ id: 50, type: null, amount: 1 }];
  await expect(copyServerDataToDevice(async () => {})).rejects.toThrow();
  const db = await getDb();
  const assets = await db.getAllAsync<any>("SELECT id, name FROM assets");
  expect(assets).toEqual([{ id: 1, name: "Old account" }]);
  expect(await getImportSourceId()).toBe("old-device");
});

test("a failed snapshot stops before anything is deleted", async () => {
  await seedPhone();
  serverTables = fullServer();
  await expect(copyServerDataToDevice(async () => { throw new Error("disk full"); })).rejects.toThrow("disk full");
  const db = await getDb();
  expect((await db.getAllAsync<any>("SELECT id FROM assets")).map((a) => a.id)).toEqual([1]);
});

test("a server error is passed on and the phone is untouched", async () => {
  await seedPhone();
  (global as any).fetch = jest.fn(async () => ({ ok: false, status: 500, json: async () => ({ error: "boom" }) }));
  await expect(copyServerDataToDevice(async () => {})).rejects.toThrow("boom");
});

test("downloads plain tables in one request and each file table on its own", async () => {
  await seedPhone();
  serverTables = fullServer();
  await copyServerDataToDevice(async () => {});
  expect(requested.length).toBe(3);
  expect(requested[0]).toContain("tables=payment_reminders,assets,");
  expect(requested[0]).not.toContain("receipt_attachments");
  expect(requested[0]).not.toContain("backup_metadata");
  expect(requested[1]).toContain("tables=receipt_attachments");
  expect(requested[2]).toContain("tables=vault_documents");
});

test("sends the signed-in session token on every export request", async () => {
  await seedPhone();
  serverTables = fullServer();
  await setServerSession({ token: "tok-1", userId: "u1", email: "demo@example.com" });
  await copyServerDataToDevice(async () => {});
  expect(requestedHeaders.length).toBe(3);
  for (const h of requestedHeaders) expect(h).toMatchObject({ authorization: "Bearer tok-1" });
});

describe("ensureSeededServerMode", () => {
  let calls = 0;
  let activateRequests: { url: string; method?: string; body?: string }[] = [];

  async function clearLocalUserData() {
    const db = await getDb();
    for (const t of ["transactions", "asset_allocations", "assets", "liabilities"]) await db.runAsync(`DELETE FROM ${t}`);
  }

  async function seedLocalAsset() {
    await clearLocalUserData();
    const db = await getDb();
    await db.runAsync("INSERT INTO assets (id, category, name) VALUES (1, 'cash', 'Old account')");
  }

  /** Seeded flags written to secure storage, in order. */
  function seededCacheWrites(): boolean[] {
    return ((SecureStore.setItemAsync as jest.Mock).mock.calls as [string, string][])
      .filter(([key]) => key === "data_seed_state_cache")
      .map(([, value]) => (JSON.parse(value) as { seeded: boolean }).seeded);
  }

  beforeEach(async () => {
    jest.clearAllMocks();
    calls = 0;
    activateRequests = [];
    mockMirrorUserId = null;
    await setDataSource("device");
    (global as any).fetch = jest.fn(async (url: string, init: any) => {
      calls++;
      if (url.includes("/api/import/activate")) {
        activateRequests.push({ url, method: init?.method, body: init?.body });
        if (url.includes("activate-fails")) {
          return { ok: false, status: 500, json: async () => ({ error: "boom" }) };
        }
        const body = { seeded: true, source_id: null, seeded_at: "2026-12-11T00:00:00.000Z" };
        return { ok: true, status: 200, text: async () => JSON.stringify(body), json: async () => body };
      }
      const seeded = url.includes("seeded=1");
      const body = { seeded, source_id: seeded ? "dev-1" : null, seeded_at: seeded ? "2026-12-11T00:00:00.000Z" : null };
      return { ok: true, status: 200, text: async () => JSON.stringify(body), json: async () => body };
    });
  });

  test("signed in + seeded switches to server mode (fresh phone)", async () => {
    process.env.EXPO_PUBLIC_DATA_API_URL = "http://server.test/?seeded=1";
    await setServerSession({ token: "tok-1", userId: "u1", email: "demo@example.com" });
    await expect(ensureSeededServerMode()).resolves.toBe(true);
    expect(isServerMode()).toBe(true);
  });

  test("signed in + not seeded stays on this phone", async () => {
    // Legacy install: local data present, so no auto-activation (the guided
    // sign-in + seed path via Backup remains reachable).
    await seedLocalAsset();
    process.env.EXPO_PUBLIC_DATA_API_URL = "http://server.test/";
    await setServerSession({ token: "tok-1", userId: "u1", email: "demo@example.com" });
    await expect(ensureSeededServerMode()).resolves.toBe(false);
    expect(isServerMode()).toBe(false);
    expect(activateRequests).toEqual([]);
  });

  test("signed in + not seeded + no local data activates the account and switches to server mode", async () => {
    await clearLocalUserData();
    process.env.EXPO_PUBLIC_DATA_API_URL = "http://server.test/";
    await setServerSession({ token: "tok-1", userId: "u1", email: "demo@example.com" });
    await expect(ensureSeededServerMode()).resolves.toBe(true);
    expect(isServerMode()).toBe(true);
    expect(activateRequests).toHaveLength(1);
    expect(activateRequests[0].url).toContain("/api/import/activate");
    expect(activateRequests[0].method).toBe("POST");
    expect(activateRequests[0].body).toBe("{}");
    expect(seededCacheWrites()).toContain(true);
  });

  test("signed in + not seeded + local data does not activate", async () => {
    await seedLocalAsset();
    process.env.EXPO_PUBLIC_DATA_API_URL = "http://server.test/";
    await setServerSession({ token: "tok-1", userId: "u1", email: "demo@example.com" });
    await expect(ensureSeededServerMode()).resolves.toBe(false);
    expect(isServerMode()).toBe(false);
    expect(activateRequests).toEqual([]);
    expect(seededCacheWrites()).not.toContain(true);
  });

  test("a failed activation returns false without throwing and stays on this phone", async () => {
    await clearLocalUserData();
    process.env.EXPO_PUBLIC_DATA_API_URL = "http://server.test/?activate-fails=1";
    await setServerSession({ token: "tok-1", userId: "u1", email: "demo@example.com" });
    await expect(ensureSeededServerMode()).resolves.toBe(false);
    expect(isServerMode()).toBe(false);
    expect(activateRequests).toHaveLength(1);
    expect(seededCacheWrites()).not.toContain(true);
  });

  test("signed out never asks the server and stays on this phone", async () => {
    process.env.EXPO_PUBLIC_DATA_API_URL = "http://server.test/?seeded=1";
    await expect(ensureSeededServerMode()).resolves.toBe(false);
    expect(isServerMode()).toBe(false);
    expect(calls).toBe(0);
  });

  test("already in server mode is a no-op without asking", async () => {
    await setDataSource("server");
    await expect(ensureSeededServerMode()).resolves.toBe(true);
    expect(calls).toBe(0);
    await setDataSource("device");
  });

  test("account switch wipes the previous account's local data before the seeded flip", async () => {
    process.env.EXPO_PUBLIC_DATA_API_URL = "http://server.test/?seeded=1";
    mockMirrorUserId = "u-old";
    await seedPhone();
    const db = await getDb();
    await db.runAsync("DELETE FROM sync_outbox");
    await db.runAsync(
      "INSERT INTO sync_outbox (client_uuid, kind, payload, user_id) VALUES ('uuid-old', 'createTransaction', '{}', 'u-old'), ('uuid-legacy', 'createTransaction', '{}', NULL), ('uuid-new', 'createTransaction', '{}', 'u-new')",
    );
    await setServerSession({ token: "tok-new", userId: "u-new", email: "new@example.com" });
    await expect(ensureSeededServerMode()).resolves.toBe(true);
    expect(isServerMode()).toBe(true);
    // Previous account's replaced data is gone...
    expect(await db.getAllAsync("SELECT id FROM assets")).toEqual([]);
    expect(await db.getAllAsync("SELECT id FROM transactions")).toEqual([]);
    expect(await db.getFirstAsync("SELECT source_id FROM server_import_state WHERE id = 1")).toBeNull();
    // ...device-only state survives...
    expect(await db.getFirstAsync<any>("SELECT hide_amounts, theme_id FROM ui_settings WHERE id = 1")).toEqual({ hide_amounts: 1, theme_id: "rose" });
    // ...and only the new account's queued op survives (legacy NULL rows go too).
    expect(await db.getAllAsync<{ client_uuid: string; user_id: string }>("SELECT client_uuid, user_id FROM sync_outbox ORDER BY id")).toEqual([
      { client_uuid: "uuid-new", user_id: "u-new" },
    ]);
    expect(seededCacheWrites()).toContain(false);
  });

  test("no wipe when the mirror belongs to the signed-in account", async () => {
    process.env.EXPO_PUBLIC_DATA_API_URL = "http://server.test/?seeded=1";
    mockMirrorUserId = "u1";
    await seedLocalAsset();
    await setServerSession({ token: "tok-1", userId: "u1", email: "demo@example.com" });
    await expect(ensureSeededServerMode()).resolves.toBe(true);
    const db = await getDb();
    expect((await db.getAllAsync<any>("SELECT id FROM assets")).map((a) => a.id)).toEqual([1]);
  });

  test("the account-switch wipe also runs when the new account is unseeded", async () => {
    process.env.EXPO_PUBLIC_DATA_API_URL = "http://server.test/";
    mockMirrorUserId = "u-old";
    await seedLocalAsset();
    await setServerSession({ token: "tok-new", userId: "u-new", email: "new@example.com" });
    // The wipe empties the phone, so the newcomer path auto-activates instead
    // of stranding the previous account's data in device mode.
    await expect(ensureSeededServerMode()).resolves.toBe(true);
    const db = await getDb();
    expect(await db.getAllAsync("SELECT id FROM assets")).toEqual([]);
    expect(activateRequests).toHaveLength(1);
  });
});

describe("pruneLocalUserData", () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    mockMirrorUserId = null;
    await setDataSource("device");
  });

  async function seedPruneFixtures() {
    const db = await getDb();
    for (const t of ["transactions", "asset_allocations", "assets"]) await db.runAsync(`DELETE FROM ${t}`);
    await db.runAsync("DELETE FROM sync_outbox");
    await db.runAsync("INSERT INTO assets (id, category, name) VALUES (7, 'cash', 'Doomed')");
    await db.runAsync("INSERT INTO transactions (id, type, amount) VALUES (8, 'expense', 3)");
    await db.runAsync("INSERT OR REPLACE INTO ui_settings (id, hide_amounts, theme_id) VALUES (1, 1, 'rose')");
    await db.runAsync("INSERT OR REPLACE INTO server_import_state (id, source_id) VALUES (1, 'src-1')");
    await db.runAsync(
      "INSERT INTO sync_outbox (client_uuid, kind, payload, user_id) VALUES ('o1', 'createTransaction', '{}', 'u1'), ('o2', 'createTransaction', '{}', NULL), ('o3', 'createTransaction', '{}', 'u2')",
    );
    return db;
  }

  test("wipes replaced tables and import state, keeps ui_settings, keeps only the excepted user's outbox rows", async () => {
    const db = await seedPruneFixtures();
    await pruneLocalUserData("u2");
    expect(await db.getAllAsync("SELECT id FROM assets")).toEqual([]);
    expect(await db.getAllAsync("SELECT id FROM transactions")).toEqual([]);
    expect(await db.getFirstAsync("SELECT source_id FROM server_import_state WHERE id = 1")).toBeNull();
    expect(await db.getFirstAsync<any>("SELECT hide_amounts, theme_id FROM ui_settings WHERE id = 1")).toEqual({ hide_amounts: 1, theme_id: "rose" });
    expect((await db.getAllAsync<{ client_uuid: string }>("SELECT client_uuid FROM sync_outbox")).map((r) => r.client_uuid)).toEqual(["o3"]);
    const writes = ((SecureStore.setItemAsync as jest.Mock).mock.calls as [string, string][])
      .filter(([key]) => key === "data_seed_state_cache")
      .map(([, value]) => (JSON.parse(value) as { seeded: boolean }).seeded);
    expect(writes).toEqual([false]);
  });

  test("pruneLocalUserData(null) deletes every outbox row, stamped or legacy", async () => {
    const db = await seedPruneFixtures();
    await pruneLocalUserData(null);
    expect(await db.getAllAsync("SELECT id FROM sync_outbox")).toEqual([]);
    expect(await db.getAllAsync("SELECT id FROM assets")).toEqual([]);
  });
});
