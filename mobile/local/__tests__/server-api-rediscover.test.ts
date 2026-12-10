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

import { getServerUrl } from "../data-source";
import { serverGet, ServerApiError } from "../server-api";
import { resetDiscoveryState } from "../server-discovery";

const NEW_HOST = "192.168.0.77:3000";
let live: Set<string>;
let requests: string[];

beforeEach(() => {
  mockStore.clear();
  resetDiscoveryState();
  requests = [];
  live = new Set([NEW_HOST]);
  delete process.env.EXPO_PUBLIC_DATA_API_URL;
  mockStore.set("data_server_url", "http://192.168.0.50:3000");
  (global as any).fetch = jest.fn(async (url: string) => {
    requests.push(url);
    const u = new URL(url);
    if (!live.has(u.host)) throw new Error("no route");
    if (u.pathname === "/health") return { ok: true, status: 200, json: async () => ({ ok: true, app: "finance-server" }) };
    return { ok: true, status: 200, text: async () => JSON.stringify({ hello: "world" }) };
  });
});

test("a moved server is found, the request is retried there and the new address is kept", async () => {
  expect(await serverGet("/api/ping")).toEqual({ hello: "world" });
  expect(requests[0]).toBe("http://192.168.0.50:3000/api/ping");
  expect(requests[requests.length - 1]).toBe(`http://${NEW_HOST}/api/ping`);
  expect(await getServerUrl()).toBe(`http://${NEW_HOST}`);
});

test("a server that is simply off gives the plain error", async () => {
  live.clear();
  await expect(serverGet("/api/ping")).rejects.toMatchObject({ name: "ServerApiError", message: "Could not reach the server." });
});

test("an HTTP error from a reachable server is not treated as moved", async () => {
  live = new Set(["192.168.0.50:3000"]);
  (global as any).fetch = jest.fn(async () => ({ ok: false, status: 500, text: async () => JSON.stringify({ error: "boom" }) }));
  await expect(serverGet("/api/ping")).rejects.toBeInstanceOf(ServerApiError);
  expect((global as any).fetch).toHaveBeenCalledTimes(1);
});
