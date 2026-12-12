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
jest.mock("expo-constants", () => ({
  __esModule: true,
  default: { deviceName: "Test Phone", expoConfig: { extra: {} } },
}));

let mockUuidCounter = 0;
jest.mock("expo-crypto", () => ({ randomUUID: () => `uuid-${++mockUuidCounter}` }));

import Constants from "expo-constants";
import { Platform } from "react-native";
import { getDeviceName, getOrCreateDeviceId } from "@/local/device-identity";
import { initServerSession, setServerSession } from "@/local/server-session";
import {
  getCachedOwnership,
  getNotifyOverride,
  registerThisDevice,
  setNotifyOverride,
  shouldNotifyOnThisDevice,
  unregisterThisDevice,
} from "../device-registration";

type Call = { url: string; method: string; headers: Record<string, string>; body: any };
let calls: Call[];
let replies: { status: number; body?: unknown }[];

beforeEach(async () => {
  mockStore.clear();
  await initServerSession();
  process.env.EXPO_PUBLIC_DATA_API_URL = "http://srv.test";
  calls = [];
  replies = [];
  (global as any).fetch = jest.fn(async (url: string, init: any) => {
    calls.push({
      url: url.replace("http://srv.test", ""),
      method: init.method,
      headers: init.headers,
      body: init.body ? JSON.parse(init.body) : undefined,
    });
    const r = replies.shift() ?? { status: 204 };
    return { ok: r.status < 400, status: r.status, text: async () => (r.body === undefined ? "" : JSON.stringify(r.body)) };
  });
});

// NOTE: this test must stay first — it pre-seeds the persisted device ID
// before anything in this file calls getOrCreateDeviceId(), so every later
// test in the (module-singleton) file sees the same memoized ID, exactly
// like a real install sees its one ID for the life of the process.
test("device identity: a persisted ID is reused and memoized, never re-minted", async () => {
  mockStore.set("notification_device_id", "device-preseeded");
  await expect(getOrCreateDeviceId()).resolves.toBe("device-preseeded");
  await expect(getOrCreateDeviceId()).resolves.toBe("device-preseeded");
  expect(mockUuidCounter).toBe(0);
});

test("device name: Constants.deviceName wins, platform label is the fallback", () => {
  expect(getDeviceName()).toBe("Test Phone");
  (Constants as any).deviceName = undefined;
  try {
    const expected =
      Platform.OS === "ios" ? "iPhone" : Platform.OS === "android" ? "Android phone" : `${Platform.OS} device`;
    expect(getDeviceName()).toBe(expected);
  } finally {
    (Constants as any).deviceName = "Test Phone";
  }
});

describe("shouldNotifyOnThisDevice (pure predicate)", () => {
  const cases: [string, "auto" | "on" | "off", string | null | undefined, boolean][] = [
    ["on + other device is owner", "on", "other-device", true],
    ["on + this device is owner", "on", "me", true],
    ["on + no cached owner", "on", null, true],
    ["off + this device is owner", "off", "me", false],
    ["off + other device is owner", "off", "other-device", false],
    ["off + no cached owner", "off", null, false],
    ["auto + this device is owner", "auto", "me", true],
    ["auto + other device is owner", "auto", "other-device", false],
    ["auto + null cached owner (no cache) defaults to notify", "auto", null, true],
    ["auto + undefined cached owner (no cache) defaults to notify", "auto", undefined, true],
  ];
  test.each(cases)("%s", (_label, override, cachedOwnerId, expected) => {
    expect(shouldNotifyOnThisDevice({ override, myDeviceId: "me", cachedOwnerId })).toBe(expected);
  });
});

describe("registerThisDevice", () => {
  const devices = [
    {
      deviceId: "device-preseeded",
      deviceName: "Test Phone",
      createdAt: "2026-01-01T00:00:00.000Z",
      lastSeenAt: "2026-12-01T00:00:00.000Z",
      isOwner: true,
    },
    {
      deviceId: "other-device",
      deviceName: "Other Phone",
      createdAt: "2026-06-01T00:00:00.000Z",
      lastSeenAt: "2026-12-10T00:00:00.000Z",
      isOwner: false,
    },
  ];

  test("posts deviceId + deviceName with the Bearer session and caches owner + devices", async () => {
    await setServerSession({ token: "k", userId: "u_1", email: "me@example.com" });
    replies.push({ status: 200, body: { ownerDeviceId: "device-preseeded", devices } });

    const result = await registerThisDevice();

    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      url: "/api/devices/register",
      method: "POST",
      body: { deviceId: "device-preseeded", deviceName: "Test Phone" },
    });
    expect(calls[0].headers.authorization).toBe("Bearer k");
    expect(result).toMatchObject({ ownerDeviceId: "device-preseeded", devices });
    expect(typeof result?.at).toBe("number");
    expect(JSON.parse(mockStore.get("notification_ownership_cache")!)).toMatchObject({
      ownerDeviceId: "device-preseeded",
      devices,
    });
    await expect(getCachedOwnership()).resolves.toMatchObject({ ownerDeviceId: "device-preseeded", devices });
  });

  test("no session -> null, no request", async () => {
    await expect(registerThisDevice()).resolves.toBeNull();
    expect(calls).toHaveLength(0);
  });

  test("a failed registration returns the cached ownership and never throws", async () => {
    await setServerSession({ token: "k", userId: "u_1", email: "me@example.com" });
    const cached = { ownerDeviceId: "other-device", devices, at: 123 };
    mockStore.set("notification_ownership_cache", JSON.stringify(cached));
    replies.push({ status: 500, body: { error: "boom" } });

    await expect(registerThisDevice()).resolves.toEqual(cached);
  });

  test("a failed registration with no cache returns null and never throws", async () => {
    await setServerSession({ token: "k", userId: "u_1", email: "me@example.com" });
    (global as any).fetch = jest.fn(async () => {
      throw new Error("offline");
    });

    await expect(registerThisDevice()).resolves.toBeNull();
  });
});

describe("unregisterThisDevice", () => {
  test("posts the deviceId; errors are swallowed", async () => {
    await setServerSession({ token: "k", userId: "u_1", email: "me@example.com" });
    replies.push({ status: 200, body: { removed: true } });
    await expect(unregisterThisDevice()).resolves.toBe(true);
    expect(calls[0]).toMatchObject({
      url: "/api/devices/unregister",
      method: "POST",
      body: { deviceId: "device-preseeded" },
    });

    (global as any).fetch = jest.fn(async () => {
      throw new Error("offline");
    });
    await expect(unregisterThisDevice()).resolves.toBe(false);
  });

  test("no session -> false, no request", async () => {
    await expect(unregisterThisDevice()).resolves.toBe(false);
    expect(calls).toHaveLength(0);
  });
});

describe("notify override pref", () => {
  test("defaults to auto, round-trips on/off/auto, corrupt reads as auto", async () => {
    await expect(getNotifyOverride()).resolves.toBe("auto");
    await setNotifyOverride("on");
    await expect(getNotifyOverride()).resolves.toBe("on");
    await setNotifyOverride("off");
    await expect(getNotifyOverride()).resolves.toBe("off");
    await setNotifyOverride("auto");
    await expect(getNotifyOverride()).resolves.toBe("auto");
    mockStore.set("reminder_notify_override", "bogus");
    await expect(getNotifyOverride()).resolves.toBe("auto");
  });
});

test("cached ownership: corrupt entry reads as null", async () => {
  mockStore.set("notification_ownership_cache", "not json");
  await expect(getCachedOwnership()).resolves.toBeNull();
  mockStore.set("notification_ownership_cache", JSON.stringify({ ownerDeviceId: 42, devices: [] }));
  await expect(getCachedOwnership()).resolves.toBeNull();
});
