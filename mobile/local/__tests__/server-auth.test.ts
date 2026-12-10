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

import { serverGet, setServerUserId, SIGNED_OUT_MESSAGE } from "../server-api";
import { getServerSession, initServerSession, onServerSessionChange, setServerSession } from "../server-session";
import { changePassword, deleteAccount, register, signIn, signInWithCode, signOut } from "../../services/server-auth";

type Call = { url: string; method: string; headers: Record<string, string>; body: any };
let calls: Call[];
let replies: { status: number; body?: unknown }[];

beforeEach(async () => {
  mockStore.clear();
  await initServerSession();
  setServerUserId(null);
  delete process.env.EXPO_PUBLIC_DATA_USER_ID;
  process.env.EXPO_PUBLIC_DATA_API_URL = "http://srv.test";
  calls = [];
  replies = [];
  (global as any).fetch = jest.fn(async (url: string, init: any) => {
    calls.push({ url: url.replace("http://srv.test", ""), method: init.method, headers: init.headers, body: init.body ? JSON.parse(init.body) : undefined });
    const r = replies.shift() ?? { status: 204 };
    return { ok: r.status < 400, status: r.status, text: async () => (r.body === undefined ? "" : JSON.stringify(r.body)) };
  });
});

const signedIn = { token: "key-1", user: { id: "u_1", email: "me@example.com" } };

test("signing in keeps the key in secure storage and sends it from then on", async () => {
  replies.push({ status: 200, body: signedIn }, { status: 200, body: [] });
  await signIn("me@example.com", "password123");
  expect(calls[0]).toMatchObject({ url: "/api/auth/login", method: "POST", body: { email: "me@example.com", password: "password123" } });
  expect(getServerSession()).toEqual({ token: "key-1", userId: "u_1", email: "me@example.com" });
  expect(JSON.parse(mockStore.get("data_server_session")!)).toMatchObject({ token: "key-1" });
  await serverGet("/api/assets");
  expect(calls[1].headers.authorization).toBe("Bearer key-1");
  expect(calls[1].headers["x-user-id"]).toBeUndefined();
  // A restart reads it back.
  await initServerSession();
  expect(getServerSession()?.token).toBe("key-1");
});

test("register and the email-code sign-in keep the session too", async () => {
  replies.push({ status: 201, body: signedIn });
  await register("me@example.com", "password123");
  expect(getServerSession()?.userId).toBe("u_1");
  replies.push({ status: 200, body: { ...signedIn, token: "key-2" } });
  await signInWithCode("me@example.com", "123456");
  expect(calls[1]).toMatchObject({ url: "/api/auth/code/verify", body: { email: "me@example.com", code: "123456" } });
  expect(getServerSession()?.token).toBe("key-2");
});

test("a wrong password is an error and stores nothing", async () => {
  replies.push({ status: 401, body: { error: "Wrong email or password" } });
  await expect(signIn("me@example.com", "nope")).rejects.toMatchObject({ status: 401, message: "Wrong email or password" });
  expect(getServerSession()).toBeNull();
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

test("sign out tells the server, and still signs out here when the server cannot be reached", async () => {
  await setServerSession({ token: "k", userId: "u_1", email: "me@example.com" });
  await signOut();
  expect(calls[0]).toMatchObject({ url: "/api/auth/logout", method: "POST" });
  expect(calls[0].headers.authorization).toBe("Bearer k");
  expect(getServerSession()).toBeNull();

  await setServerSession({ token: "k2", userId: "u_1", email: "me@example.com" });
  (global as any).fetch = jest.fn(async () => {
    throw new Error("offline");
  });
  await signOut();
  expect(getServerSession()).toBeNull();
});

test("change password sends the current one only when given", async () => {
  await setServerSession({ token: "k", userId: "u_1", email: "me@example.com" });
  replies.push({ status: 200, body: { signed_out_others: 1 } }, { status: 200, body: { signed_out_others: 0 } });
  await changePassword("old-password", "new-password");
  expect(calls[0].body).toEqual({ current_password: "old-password", new_password: "new-password" });
  await changePassword("", "new-password");
  expect(calls[1].body).toEqual({ new_password: "new-password" });
});

test("delete account sends the password, and signs out here only after the server confirmed", async () => {
  await setServerSession({ token: "k", userId: "u_1", email: "me@example.com" });
  replies.push({ status: 400, body: { error: "Current password is wrong" } });
  await expect(deleteAccount("nope")).rejects.toThrow("Current password is wrong");
  expect(calls[0]).toMatchObject({ url: "/api/auth/delete-account", method: "POST", body: { password: "nope" } });
  expect(getServerSession()).not.toBeNull();

  replies.push({ status: 200, body: { deleted: {} } });
  await deleteAccount("");
  expect(calls[1].body).toEqual({});
  expect(getServerSession()).toBeNull();
});

test("the development user header is sent only when no one is signed in and a user is named", async () => {
  replies.push({ status: 200, body: [] }, { status: 200, body: [] }, { status: 200, body: [] });
  await serverGet("/api/assets");
  expect(calls[0].headers["x-user-id"]).toBeUndefined();
  setServerUserId("live-test-user");
  await serverGet("/api/assets");
  expect(calls[1].headers["x-user-id"]).toBe("live-test-user");
  await setServerSession({ token: "k", userId: "u_1", email: "me@example.com" });
  await serverGet("/api/assets");
  expect(calls[2].headers["x-user-id"]).toBeUndefined();
  expect(calls[2].headers.authorization).toBe("Bearer k");
});
