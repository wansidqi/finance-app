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
let mockExtra: Record<string, unknown> | undefined;
jest.mock("expo-constants", () => ({
  __esModule: true,
  default: {
    get expoConfig() {
      return { extra: mockExtra };
    },
  },
}));

import {
  appVariant,
  initDataSource,
  isServerMode,
  onDataSourceChange,
  checkServer,
  dataSourceControlsVisible,
  DEFAULT_SERVER_URL,
  getDataSource,
  getServerUrl,
  normalizeServerUrl,
  ServerUrlError,
  setDataSource,
  setServerUrl,
  shouldShowSignInGate,
} from "../data-source";

beforeEach(() => {
  mockStore.clear();
  mockExtra = undefined;
  delete process.env.EXPO_PUBLIC_DATA_API_URL;
});

describe("normalizeServerUrl", () => {
  test("adds http://, keeps the port, drops paths and trailing slashes", () => {
    expect(normalizeServerUrl("192.168.100.117:3000")).toBe("http://192.168.100.117:3000");
    expect(normalizeServerUrl("  http://192.168.100.117:3000/api/ ")).toBe("http://192.168.100.117:3000");
    expect(normalizeServerUrl("https://data.example.com")).toBe("https://data.example.com");
  });
  test("refuses localhost and loopback, which mean the phone itself", () => {
    for (const bad of ["localhost:3000", "http://127.0.0.1:3000", "0.0.0.0:3000", "http://LOCALHOST"]) {
      expect(() => normalizeServerUrl(bad)).toThrow(ServerUrlError);
    }
    expect(() => normalizeServerUrl("localhost:3000")).toThrow(/IP address/);
  });
  test("refuses empty and non-http input", () => {
    expect(() => normalizeServerUrl("  ")).toThrow(ServerUrlError);
    expect(() => normalizeServerUrl("ftp://192.168.1.2")).toThrow(/http/);
  });
});

describe("source and address", () => {
  test("defaults to this phone and remembers the choice", async () => {
    expect(await getDataSource()).toBe("device");
    await setDataSource("server");
    expect(await getDataSource()).toBe("server");
    await setDataSource("device");
    expect(await getDataSource()).toBe("device");
  });
  test("a typed address wins over the baked-in one; clearing it goes back", async () => {
    process.env.EXPO_PUBLIC_DATA_API_URL = "http://10.0.0.5:3000/";
    expect(await getServerUrl()).toBe("http://10.0.0.5:3000");
    expect(await setServerUrl("192.168.100.117:3000")).toBe("http://192.168.100.117:3000");
    expect(await getServerUrl()).toBe("http://192.168.100.117:3000");
    expect(await setServerUrl("")).toBe("http://10.0.0.5:3000");
  });
  test("init discards a previously saved server address so the default applies", async () => {
    mockStore.set("data_server_url", "http://192.168.100.122:3000");
    await initDataSource();
    expect(await getServerUrl()).toBe(DEFAULT_SERVER_URL);
  });
  test("with nothing typed or baked in, falls back to this PC's Tailscale name; a bad one is not saved", async () => {
    expect(await getServerUrl()).toBe(DEFAULT_SERVER_URL);
    await expect(setServerUrl("localhost:3000")).rejects.toThrow(ServerUrlError);
    expect(await getServerUrl()).toBe(DEFAULT_SERVER_URL);
  });
});

describe("in-memory mode", () => {
  test("isServerMode follows the saved choice after init, and switching notifies listeners once", async () => {
    await setDataSource("device");
    expect(isServerMode()).toBe(false);
    mockStore.set("data_source_mode", "server");
    await initDataSource();
    expect(isServerMode()).toBe(true);
    const seen: string[] = [];
    const off = onDataSourceChange((m) => seen.push(m));
    await setDataSource("server"); // no change, no event
    await setDataSource("device");
    await setDataSource("server");
    off();
    await setDataSource("device");
    expect(seen).toEqual(["device", "server"]);
    expect(isServerMode()).toBe(false);
  });
});

describe("variant gating", () => {
  test("data-source controls are always visible, in every build", () => {
    mockExtra = undefined;
    expect(dataSourceControlsVisible()).toBe(true);
    mockExtra = { appVariant: "" };
    expect(dataSourceControlsVisible()).toBe(true);
    mockExtra = { appVariant: "development" };
    expect(dataSourceControlsVisible()).toBe(true);
    expect(appVariant()).toBe("development");
  });
});

describe("shouldShowSignInGate", () => {
  // Full truth table: signedIn x serverMode x localEmpty (true | false | null).
  const cases: [boolean, boolean, boolean | null, boolean][] = [
    // Signed in: never gated, whatever the mode or local state.
    [true, true, true, false],
    [true, true, false, false],
    [true, true, null, false],
    [true, false, true, false],
    [true, false, false, false],
    [true, false, null, false],
    // Signed out + server mode (returning seeded user): gated even before the
    // local check lands (null) and even with local data (the mirror).
    [false, true, true, true],
    [false, true, false, true],
    [false, true, null, true],
    // Signed out + device mode: gated only for a fresh install (known empty).
    // Legacy users with data (false) and the not-yet-checked state (null)
    // are not gated.
    [false, false, true, true],
    [false, false, false, false],
    [false, false, null, false],
  ];
  test.each(cases)("signedIn=%s serverMode=%s localEmpty=%s -> %s", (signedIn, serverMode, localEmpty, expected) => {
    expect(shouldShowSignInGate(signedIn, serverMode, localEmpty)).toBe(expected);
  });
});

describe("checkServer", () => {
  test("reports reachable, bad status and unreachable in plain words", async () => {
    (global as any).fetch = jest.fn(async () => ({ ok: true, status: 200 }));
    expect(await checkServer("http://192.168.100.117:3000/")).toEqual({
      ok: true,
      message: "Server reachable.",
      apiVersion: null,
      minClientApiVersion: null,
    });
    expect((global as any).fetch.mock.calls[0][0]).toBe("http://192.168.100.117:3000/health");
    (global as any).fetch = jest.fn(async () => ({ ok: false, status: 502 }));
    expect(await checkServer("http://x")).toMatchObject({ ok: false, message: "The server answered 502." });
    (global as any).fetch = jest.fn(async () => {
      throw new TypeError("Network request failed");
    });
    expect(await checkServer("http://x")).toMatchObject({ ok: false, message: expect.stringContaining("Could not reach") });
  });
});
