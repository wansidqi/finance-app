/**
 * Advisory API-version check: /health advertises min_client_api_version; a
 * server at or below this build's SUPPORTED_API_VERSION is compatible, older
 * servers advertising nothing are compatible by definition, and an
 * unreachable server keeps the last known state.
 */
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

import { checkApiVersion, getApiVersionState, subscribeApiVersion } from "../api-version";
import { checkServer, SUPPORTED_API_VERSION } from "../data-source";

let healthBody: unknown = null;
let down = false;
let status = 200;

beforeEach(() => {
  healthBody = null;
  down = false;
  status = 200;
  process.env.EXPO_PUBLIC_DATA_API_URL = "http://srv.test";
  (global as any).fetch = jest.fn(async () => {
    if (down) throw new TypeError("network down");
    return { ok: status < 400, status, json: async () => healthBody };
  });
});

test("a server requiring this version or older is compatible, and its versions are recorded", async () => {
  healthBody = { ok: true, app: "finance-server", api_version: SUPPORTED_API_VERSION, min_client_api_version: SUPPORTED_API_VERSION };
  await expect(checkApiVersion()).resolves.toBe(true);
  expect(getApiVersionState()).toEqual({
    incompatible: false,
    apiVersion: SUPPORTED_API_VERSION,
    minClientApiVersion: SUPPORTED_API_VERSION,
  });
  const check = await checkServer("http://srv.test");
  expect(check.ok).toBe(true);
  expect(check.apiVersion).toBe(SUPPORTED_API_VERSION);
});

test("a server requiring a newer client flags this build as too old (and notifies)", async () => {
  healthBody = { ok: true, app: "finance-server", api_version: 2, min_client_api_version: SUPPORTED_API_VERSION + 1 };
  const seen: boolean[] = [];
  const off = subscribeApiVersion(() => seen.push(getApiVersionState().incompatible));
  await expect(checkApiVersion()).resolves.toBe(false);
  expect(getApiVersionState().incompatible).toBe(true);
  expect(seen).toContain(true);
  off();

  const check = await checkServer("http://srv.test");
  expect(check.ok).toBe(false);
  expect(check.message).toContain("too old");
  expect(check.minClientApiVersion).toBe(SUPPORTED_API_VERSION + 1);
});

test("an unreachable server keeps the last known state", async () => {
  healthBody = { ok: true, app: "finance-server", api_version: 2, min_client_api_version: SUPPORTED_API_VERSION + 1 };
  await expect(checkApiVersion()).resolves.toBe(false);
  down = true;
  await expect(checkApiVersion()).resolves.toBe(false);
  expect(getApiVersionState().incompatible).toBe(true);
});

test("a pre-versioning server (no fields) is compatible and clears a previous flag", async () => {
  healthBody = { ok: true, app: "finance-server" };
  await expect(checkApiVersion()).resolves.toBe(true);
  expect(getApiVersionState().incompatible).toBe(false);
  const check = await checkServer("http://srv.test");
  expect(check).toMatchObject({ ok: true, apiVersion: null, minClientApiVersion: null });
});

test("a bad status reports no versions", async () => {
  status = 502;
  const check = await checkServer("http://srv.test");
  expect(check).toEqual({
    ok: false,
    message: "The server answered 502.",
    apiVersion: null,
    minClientApiVersion: null,
  });
});
