/**
 * This phone's stable device ID (local/device-identity.ts): generated once
 * with expo-crypto, persisted in SecureStore under "notification_device_id",
 * and memoized for the process. Sent as `device_id` on transaction creates
 * so the server can soft-flag cross-device duplicates.
 */
const mockStore = new Map<string, string>();
let mockUuidCounter = 0;
let mockGetCalls = 0;
let mockThrowGet = false;

jest.mock("expo-secure-store", () => ({
  getItemAsync: async (k: string) => {
    mockGetCalls++;
    if (mockThrowGet) throw new Error("secure store unavailable");
    return mockStore.get(k) ?? null;
  },
  setItemAsync: async (k: string, v: string) => {
    mockStore.set(k, v);
  },
  deleteItemAsync: async (k: string) => {
    mockStore.delete(k);
  },
}));
jest.mock("expo-crypto", () => ({ randomUUID: () => `uuid-${++mockUuidCounter}` }));

beforeEach(() => {
  mockStore.clear();
  mockUuidCounter = 0;
  mockGetCalls = 0;
  mockThrowGet = false;
  jest.resetModules();
});

test("generates an id once, persists it under notification_device_id, and memoizes it", async () => {
  const { getOrCreateDeviceId } = require("../device-identity");
  const first = await getOrCreateDeviceId();
  expect(first).toBe("uuid-1");
  expect(mockStore.get("notification_device_id")).toBe("uuid-1");

  const second = await getOrCreateDeviceId();
  expect(second).toBe("uuid-1");
  expect(mockUuidCounter).toBe(1); // not regenerated
  expect(mockGetCalls).toBe(1); // not re-read from secure storage
});

test("a persisted id is reused as-is (no generation)", async () => {
  mockStore.set("notification_device_id", "existing-device");
  const { getOrCreateDeviceId } = require("../device-identity");
  await expect(getOrCreateDeviceId()).resolves.toBe("existing-device");
  expect(mockUuidCounter).toBe(0);
});

test("secure storage failing still yields a generated id for this process", async () => {
  mockThrowGet = true;
  const { getOrCreateDeviceId } = require("../device-identity");
  await expect(getOrCreateDeviceId()).resolves.toBe("uuid-1");
  await expect(getOrCreateDeviceId()).resolves.toBe("uuid-1");
  expect(mockUuidCounter).toBe(1);
});
