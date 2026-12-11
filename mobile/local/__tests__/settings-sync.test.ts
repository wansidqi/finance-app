/**
 * Per-user settings sync: hide_amounts and the detected state mirror to the
 * server's ui_settings in server mode; reads pull server values down and fall
 * back to the local copy when offline. Theme/dock stay device-local.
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
// themes.ts pulls in uniwind (untransformed ESM under jest); these tests never touch theme parsing.
jest.mock("@/constants/themes", () => ({ parseCustom: () => null }));
jest.mock("expo-location", () => ({
  requestForegroundPermissionsAsync: async () => ({ status: "denied" }),
  getCurrentPositionAsync: async () => ({ coords: { latitude: 3, longitude: 101 } }),
  reverseGeocodeAsync: async () => [],
  Accuracy: { Low: 1 },
}));

import { getDb } from "../db";
import { setDataSource } from "../data-source";
import { cacheSeeded } from "../seed-state-cache";
import { clearServerSession, setServerSession } from "../server-session";
{}import { getDockSlots, getHideAmounts, getThemeSettings, setDockSlots, setHideAmounts, setThemeSettings } from "../ui-settings-service";
import { getStoredLocation, syncStateToServer } from "../state-location-service";
import { getLastOfflineFallbackAt } from "../remote/offline";

/** Signed-in + seeded: settings reads pull/push the server instead of staying local. */
async function useServerReads(): Promise<void> {
  await setServerSession({ token: "tok", userId: "u1", email: "me@example.com" });
  await cacheSeeded(true);
}

interface Call {
  method: string;
  url: string;
  body: any;
}
let calls: Call[] = [];
let settingsBody: Record<string, unknown> = {};
let offline = false;

beforeEach(async () => {
  calls = [];
  offline = false;
  settingsBody = {};
  await clearServerSession();
  await cacheSeeded(false);
{}  process.env.EXPO_PUBLIC_DATA_API_URL = "http://server.test";
  (global as any).fetch = jest.fn(async (url: string, init: any) => {
    calls.push({ method: init?.method ?? "GET", url, body: init?.body ? JSON.parse(init.body) : undefined });
    if (offline) throw new TypeError("network down");
    return { ok: true, status: 200, text: async () => JSON.stringify(settingsBody), json: async () => settingsBody };
  });
  await getDb();
});

afterEach(async () => {
  await setDataSource("device");
});

describe("hide_amounts sync", () => {
  test("device mode: local only, no server traffic", async () => {
    await setDataSource("device");
    await setHideAmounts(true);
    expect(await getHideAmounts()).toBe(true);
    expect(calls.length).toBe(0);
  });

  test("server mode: set pushes to the server, get pulls and mirrors locally", async () => {
    await setDataSource("server");
    await useServerReads();
    settingsBody = { hide_amounts: 0 };
    await setHideAmounts(true);
    const put = calls.find((c) => c.method === "PUT");
    expect(put?.url).toContain("/api/ui-settings");
    expect(put?.body).toMatchObject({ hide_amounts: true });

    settingsBody = { hide_amounts: 0 };
    await expect(getHideAmounts()).resolves.toBe(false);
    const db = await getDb();
    const row = await db.getFirstAsync<{ hide_amounts: number }>("SELECT hide_amounts FROM ui_settings WHERE id = 1");
    expect(row?.hide_amounts).toBe(0);
  });

  test("offline: reads fall back to the local copy and record it", async () => {
    await setDataSource("server");
    await useServerReads();
    await setHideAmounts(true);
    offline = true;
    await expect(getHideAmounts()).resolves.toBe(true);
    expect(getLastOfflineFallbackAt()).not.toBeNull();
  });
});

describe("state sync", () => {
  test("syncStateToServer pushes the detected state in server mode only", async () => {
    await setDataSource("device");
    await syncStateToServer("kedah");
    expect(calls.length).toBe(0);

    await setDataSource("server");
    await useServerReads();
    await syncStateToServer("kedah");
    const put = calls.find((c) => c.method === "PUT");
    expect(put?.body).toMatchObject({ state_key: "kedah" });
  });

  test("getStoredLocation pulls the server state when nothing is stored locally", async () => {
    await setDataSource("device");
    await setThemeSettings("ocean");
    expect(calls.length).toBe(0);

    await setDataSource("server");
    await useServerReads();
    settingsBody = { theme_id: "rose", custom_theme: null };
    await expect(getThemeSettings()).resolves.toMatchObject({ themeId: "rose" });
    const db = await getDb();
    const row = await db.getFirstAsync<{ theme_id: string }>("SELECT theme_id FROM ui_settings WHERE id = 1");
    expect(row?.theme_id).toBe("rose"); // mirrored locally

    await setThemeSettings("ocean");
    const put = calls.find((c) => c.method === "PUT");
    expect(put?.body).toMatchObject({ theme_id: "ocean" });
  });

  test("getStoredLocation pulls the server state when nothing is stored locally", async () => {
    await setDataSource("server");
    await useServerReads();
    settingsBody = { state_key: "johor" };
    const loc = await getStoredLocation();
    expect(loc).toMatchObject({ state: "johor", method: "server" });
    const callsAfterPull = calls.length;
    await expect(getStoredLocation()).resolves.toMatchObject({ state: "johor" });
    expect(calls.length).toBe(callsAfterPull); // stored locally now, no second pull
  });

  test("dock slots pull from the server and push on set", async () => {
    await setDataSource("server");
    await useServerReads();
    settingsBody = { dock_slots: JSON.stringify(["home", "goals", "backup"]) };
    await expect(getDockSlots()).resolves.toEqual(["home", "goals", "backup"]);

    await setDockSlots(["home"]);
    const put = calls.find((c) => c.method === "PUT");
    expect(put?.body).toMatchObject({ dock_slots: '["home"]' });
  });
});
