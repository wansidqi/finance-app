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

jest.mock("@react-native-google-signin/google-signin", () => ({
  GoogleSignin: {
    configure: jest.fn(),
    hasPlayServices: jest.fn(async () => true),
    signIn: jest.fn(),
    signInSilently: jest.fn(),
    signOut: jest.fn(async () => null),
    hasPreviousSignIn: jest.fn(() => false),
    getCurrentUser: jest.fn(() => null),
  },
  isSuccessResponse: (response: any) => response?.type === "success",
}));

// Sign-out pruning touches the device DB (via services/server-export.ts);
// give it the same in-memory SQLite the other suites use.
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

let mockUuidCounter = 0;
jest.mock("expo-crypto", () => ({ randomUUID: () => `uuid-${++mockUuidCounter}` }));

import { SUPPORTED_API_VERSION } from "../data-source";
import { getDb } from "../db";
import { cacheSeeded, getCachedSeeded } from "../seed-state-cache";
import { serverGet, SIGNED_OUT_MESSAGE } from "../server-api";
import { getServerSession, initServerSession, onServerSessionChange, setServerSession } from "../server-session";
import { deleteAccount, signInWithGoogle, signOut } from "../../services/server-auth";
import { GoogleSignin } from "@react-native-google-signin/google-signin";

const mockGoogle = GoogleSignin as unknown as {
  configure: jest.Mock;
  hasPlayServices: jest.Mock;
  signIn: jest.Mock;
  signInSilently: jest.Mock;
  signOut: jest.Mock;
  hasPreviousSignIn: jest.Mock;
  getCurrentUser: jest.Mock;
};

type Call = { url: string; method: string; headers: Record<string, string>; body: any };
let calls: Call[];
let replies: { status: number; body?: unknown }[];

function googleSuccess(idToken: string) {
  return {
    type: "success",
    data: {
      idToken,
      serverAuthCode: null,
      scopes: ["https://www.googleapis.com/auth/drive.appdata"],
      user: { id: "g_1", name: "Me", email: "me@example.com", photo: null, familyName: null, givenName: "Me" },
    },
  };
}

beforeEach(async () => {
  mockStore.clear();
  await initServerSession();
  process.env.EXPO_PUBLIC_DATA_API_URL = "http://srv.test";
  process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID = "test-web-client-id";
  calls = [];
  replies = [];
  mockGoogle.configure.mockClear();
  mockGoogle.hasPlayServices.mockReset();
  mockGoogle.hasPlayServices.mockResolvedValue(true);
  mockGoogle.signIn.mockReset();
  mockGoogle.signInSilently.mockReset();
  mockGoogle.signInSilently.mockResolvedValue({ type: "noSavedCredentialFound", data: null });
  mockGoogle.signOut.mockReset();
  mockGoogle.signOut.mockResolvedValue(null);
  mockGoogle.hasPreviousSignIn.mockReset();
  mockGoogle.hasPreviousSignIn.mockReturnValue(false);
  mockGoogle.getCurrentUser.mockReset();
  mockGoogle.getCurrentUser.mockReturnValue(null);
  (global as any).fetch = jest.fn(async (url: string, init: any) => {
    calls.push({ url: url.replace("http://srv.test", ""), method: init.method, headers: init.headers, body: init.body ? JSON.parse(init.body) : undefined });
    const r = replies.shift() ?? { status: 204 };
    return { ok: r.status < 400, status: r.status, text: async () => (r.body === undefined ? "" : JSON.stringify(r.body)) };
  });
});

const signedIn = { token: "key-1", user: { id: "u_1", email: "me@example.com" } };

test("Google sign-in posts the ID token, keeps the key in secure storage and sends it from then on", async () => {
  mockGoogle.signIn.mockResolvedValue(googleSuccess("google-id-token-1"));
  replies.push({ status: 200, body: signedIn }, { status: 200, body: [] });
  await signInWithGoogle();
  expect(mockGoogle.hasPlayServices).toHaveBeenCalled();
  expect(mockGoogle.signIn).toHaveBeenCalledTimes(1);
  expect(mockGoogle.signInSilently).not.toHaveBeenCalled();
  expect(calls[0]).toMatchObject({ url: "/api/auth/google", method: "POST", body: { idToken: "google-id-token-1" } });
  expect(calls[0].headers["x-user-id"]).toBeUndefined();
  expect(getServerSession()).toEqual({ token: "key-1", userId: "u_1", email: "me@example.com" });
  expect(JSON.parse(mockStore.get("data_server_session")!)).toMatchObject({ token: "key-1" });
  await serverGet("/api/assets");
  expect(calls[1].headers.authorization).toBe("Bearer key-1");
  expect(calls[1].headers["x-user-id"]).toBeUndefined();
  expect(calls[1].headers["x-api-version"]).toBe(String(SUPPORTED_API_VERSION));
  // A restart reads it back.
  await initServerSession();
  expect(getServerSession()?.token).toBe("key-1");
});

test("a previous Google sign-in is reused silently, without the interactive picker", async () => {
  mockGoogle.hasPreviousSignIn.mockReturnValue(true);
  mockGoogle.signInSilently.mockResolvedValue(googleSuccess("silent-id-token"));
  replies.push({ status: 200, body: { ...signedIn, token: "key-2" } });
  await signInWithGoogle();
  expect(mockGoogle.signInSilently).toHaveBeenCalledTimes(1);
  expect(mockGoogle.signIn).not.toHaveBeenCalled();
  expect(calls[0]).toMatchObject({ url: "/api/auth/google", method: "POST", body: { idToken: "silent-id-token" } });
  expect(getServerSession()?.token).toBe("key-2");
});

test("a cancelled Google sign-in is a plain error and stores nothing", async () => {
  mockGoogle.signIn.mockResolvedValue({ type: "cancelled", data: null });
  await expect(signInWithGoogle()).rejects.toThrow("Google sign-in was cancelled.");
  expect(getServerSession()).toBeNull();
  expect(calls).toHaveLength(0);
});

test("a 401 on a signed-in request drops the key and says so", async () => {
  await setServerSession({ token: "old", userId: "u_1", email: "me@example.com" });
  const seen: unknown[] = [];
  const off = onServerSessionChange((s) => seen.push(s));
  replies.push({ status: 401, body: { error: "Session expired. Sign in again." } });
  await expect(serverGet("/api/assets")).rejects.toMatchObject({ status: 401, message: SIGNED_OUT_MESSAGE });
  expect(getServerSession()).toBeNull();
  expect(mockStore.has("data_server_session")).toBe(false);
  expect(seen).toEqual([null]);
  off();
});

test("sign out tells the server, clears the native Google account, and still signs out here when the server cannot be reached", async () => {
  await setServerSession({ token: "k", userId: "u_1", email: "me@example.com" });
  await signOut();
  expect(calls[0]).toMatchObject({ url: "/api/auth/logout", method: "POST" });
  expect(calls[0].headers.authorization).toBe("Bearer k");
  expect(getServerSession()).toBeNull();
  expect(mockGoogle.signOut).toHaveBeenCalledTimes(1);

  await setServerSession({ token: "k2", userId: "u_1", email: "me@example.com" });
  (global as any).fetch = jest.fn(async () => {
    throw new Error("offline");
  });
  await signOut();
  expect(getServerSession()).toBeNull();
  expect(mockGoogle.signOut).toHaveBeenCalledTimes(2);
});

test("delete account sends a fresh Google ID token, and clears only after the server confirmed", async () => {
  await setServerSession({ token: "k", userId: "u_1", email: "me@example.com" });
  mockGoogle.signIn.mockResolvedValue(googleSuccess("fresh-id-token"));
  replies.push({ status: 403, body: { error: "Google sign-in did not match this account" } });
  await expect(deleteAccount()).rejects.toThrow("Google sign-in did not match this account");
  expect(calls[0]).toMatchObject({ url: "/api/auth/delete-account", method: "POST", body: { idToken: "fresh-id-token" } });
  expect(calls[0].headers.authorization).toBe("Bearer k");
  expect(getServerSession()).not.toBeNull();
  expect(mockGoogle.signOut).not.toHaveBeenCalled();

  replies.push({ status: 200, body: { deleted: true } });
  await deleteAccount();
  expect(mockGoogle.signIn).toHaveBeenCalledTimes(2);
  expect(calls[1].body).toEqual({ idToken: "fresh-id-token" });
  expect(getServerSession()).toBeNull();
  expect(mockGoogle.signOut).toHaveBeenCalledTimes(1);
});

async function seedSignOutFixtures(pendingUserId: string | null) {
  const db = await getDb();
  await db.runAsync("DELETE FROM assets");
  await db.runAsync("DELETE FROM sync_outbox");
  await db.runAsync("INSERT INTO assets (id, category, name) VALUES (1, 'cash', 'Mirror')");
  await db.runAsync("INSERT OR REPLACE INTO ui_settings (id, hide_amounts, theme_id) VALUES (1, 1, 'rose')");
  if (pendingUserId) {
    await db.runAsync("INSERT INTO sync_outbox (client_uuid, kind, payload, user_id) VALUES ('uuid-pending', 'createTransaction', '{}', ?)", pendingUserId);
  }
  return db;
}

test("sign out prunes local data when seeded and the outbox is empty", async () => {
  const db = await seedSignOutFixtures(null);
  await cacheSeeded(true);
  await setServerSession({ token: "k", userId: "u_1", email: "me@example.com" });
  await signOut();
  expect(getServerSession()).toBeNull();
  expect(await db.getAllAsync("SELECT id FROM assets")).toEqual([]);
  expect(await db.getFirstAsync<any>("SELECT theme_id FROM ui_settings WHERE id = 1")).toEqual({ theme_id: "rose" });
  expect(await getCachedSeeded()).toBe(false);
});

test("sign out is refused while offline ops are still pending (session and queue kept)", async () => {
  const db = await seedSignOutFixtures("u_1");
  await cacheSeeded(true);
  await setServerSession({ token: "k", userId: "u_1", email: "me@example.com" });
  // Offline: the pre-sign-out flush cannot reach the server, ops stay pending,
  // and the guard refuses rather than stranding them behind an account switch.
  (global as any).fetch = jest.fn(async () => {
    throw new TypeError("network down");
  });
  await expect(signOut()).rejects.toThrow(/synced yet/);
  expect(getServerSession()).not.toBeNull();
  expect((await db.getAllAsync<any>("SELECT id FROM assets")).map((a) => a.id)).toEqual([1]);
  const rows = await db.getAllAsync<any>("SELECT client_uuid, status FROM sync_outbox");
  expect(rows).toEqual([{ client_uuid: "uuid-pending", status: "pending" }]);
});

test("sign out flushes pending ops first, then prunes when seeded and confirmed", async () => {
  const db = await seedSignOutFixtures("u_1");
  await cacheSeeded(true);
  await setServerSession({ token: "k", userId: "u_1", email: "me@example.com" });
  // Flush succeeds (created row), logout falls through to the default reply.
  replies.push({
    status: 200,
    body: {
      id: 99, type: "expense", amount: 1, occurred_at: "2026-01-01T00:00:00.000Z", description: "x",
      note: null, tax_relief_category: null, assessment_year: null, category: null, allocation_id: null,
      applied_delta: -1, to_allocation_id: null, to_applied_delta: null,
      capture_source: null, capture_app: null, capture_hint: null, liability_id: null, recurring_id: null,
      created_at: "2026-01-01T00:00:00.000Z",
    },
  });
  await signOut();
  expect(getServerSession()).toBeNull();
  expect(await db.getAllAsync("SELECT id FROM assets")).toEqual([]);
  expect(await db.getAllAsync("SELECT id FROM sync_outbox")).toEqual([]);
});

test("offline sign out with an empty queue proceeds but does not prune", async () => {
  const db = await seedSignOutFixtures(null);
  await cacheSeeded(true);
  await setServerSession({ token: "k", userId: "u_1", email: "me@example.com" });
  (global as any).fetch = jest.fn(async () => {
    throw new TypeError("network down");
  });
  await signOut();
  expect(getServerSession()).toBeNull();
  // Logout never confirmed -> mirror kept locked behind the gate, not wiped.
  expect((await db.getAllAsync<any>("SELECT id FROM assets")).map((a) => a.id)).toEqual([1]);
});

test("sign out keeps local data when the account was never seeded", async () => {
  const db = await seedSignOutFixtures(null);
  await cacheSeeded(false);
  await setServerSession({ token: "k", userId: "u_1", email: "me@example.com" });
  await signOut();
  expect((await db.getAllAsync<any>("SELECT id FROM assets")).map((a) => a.id)).toEqual([1]);
});

test("signed-out data requests short-circuit as offline (no round-trip); only the bearer is ever sent", async () => {
  // No session + non-auth path: classified offline locally, fetch never happens
  // (this is what keeps signed-out screens behind the gate from 401-storming).
  await expect(serverGet("/api/assets")).rejects.toMatchObject({ status: 0, message: "Not signed in." });
  expect(calls).toHaveLength(0);

  replies.push({ status: 200, body: [] });
  await setServerSession({ token: "k", userId: "u_1", email: "me@example.com" });
  await serverGet("/api/assets");
  expect(calls[0].headers["x-user-id"]).toBeUndefined();
  expect(calls[0].headers.authorization).toBe("Bearer k");
});
