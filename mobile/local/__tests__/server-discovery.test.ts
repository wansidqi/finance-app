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
import { candidateSubnets, findServer, rediscoverServer, resetDiscoveryState, SERVER_APP_NAME } from "../server-discovery";

/** A fake network: only `hosts` answer /health, with the given body. */
function network(hosts: Record<string, unknown>, seen: string[] = []): typeof fetch {
  return (async (url: string) => {
    seen.push(url);
    const host = new URL(url).host;
    if (!(host in hosts)) throw new Error("no route");
    const body = hosts[host];
    return { ok: true, json: async () => body } as Response;
  }) as unknown as typeof fetch;
}

const SERVER = { ok: true, app: SERVER_APP_NAME };

beforeEach(() => {
  mockStore.clear();
  resetDiscoveryState();
  delete process.env.EXPO_PUBLIC_DATA_API_URL;
});

describe("candidateSubnets", () => {
  test("known networks first, then the usual ranges, no repeats", () => {
    const list = candidateSubnets(["http://192.168.100.117:3000", null, "http://192.168.0.50:3000"]);
    expect(list.slice(0, 2)).toEqual(["192.168.100", "192.168.0"]);
    expect(new Set(list).size).toBe(list.length);
    expect(list).toContain("192.168.1");
  });

  test("a name instead of an IP adds nothing", () => {
    expect(candidateSubnets(["http://pc.tailnet.ts.net:3000"])[0]).toBe("192.168.0");
  });
});

describe("findServer", () => {
  test("finds the server on the known network and reports progress", async () => {
    const progress: string[] = [];
    const url = await findServer(["http://192.168.0.50:3000"], {
      fetchImpl: network({ "192.168.0.77:3000": SERVER }),
      onProgress: (s) => progress.push(s),
    });
    expect(url).toBe("http://192.168.0.77:3000");
    expect(progress).toEqual(["192.168.0.x"]);
  });

  test("keeps the port of the saved address", async () => {
    const url = await findServer(["http://192.168.0.50:4100"], { fetchImpl: network({ "192.168.0.9:4100": SERVER }) });
    expect(url).toBe("http://192.168.0.9:4100");
  });

  test("moves on to the next network when the first has nothing", async () => {
    const url = await findServer(["http://192.168.5.2:3000"], { fetchImpl: network({ "192.168.1.20:3000": SERVER }) });
    expect(url).toBe("http://192.168.1.20:3000");
  });

  test("ignores something else that answers on the port", async () => {
    const url = await findServer(["http://192.168.0.50:3000"], {
      fetchImpl: network({ "192.168.0.10:3000": { ok: true }, "192.168.0.11:3000": { app: "other" } }),
      hints: ["192.168.0"],
    });
    expect(url).toBeNull();
  });

  test("null when nothing answers", async () => {
    expect(await findServer([], { fetchImpl: network({}), hints: ["10.9.9"] })).toBeNull();
  });
});

describe("rediscoverServer", () => {
  test("saves the address it finds", async () => {
    mockStore.set("data_server_url", "http://192.168.0.50:3000");
    const url = await rediscoverServer({ fetchImpl: network({ "192.168.0.88:3000": SERVER }), hints: ["192.168.0"] });
    expect(url).toBe("http://192.168.0.88:3000");
    expect(await getServerUrl()).toBe("http://192.168.0.88:3000");
  });

  test("after a miss it does not search again straight away, unless forced", async () => {
    const seen: string[] = [];
    const f = network({}, seen);
    expect(await rediscoverServer({ fetchImpl: f, hints: ["10.9.9"] })).toBeNull();
    const first = seen.length;
    expect(first).toBe(254);
    expect(await rediscoverServer({ fetchImpl: f, hints: ["10.9.9"] })).toBeNull();
    expect(seen.length).toBe(first);
    await rediscoverServer({ fetchImpl: f, hints: ["10.9.9"], force: true });
    expect(seen.length).toBe(first * 2);
  });

  test("concurrent callers share one search", async () => {
    const seen: string[] = [];
    const f = network({}, seen);
    await Promise.all([rediscoverServer({ fetchImpl: f, hints: ["10.9.9"] }), rediscoverServer({ fetchImpl: f, hints: ["10.9.9"] })]);
    expect(seen.length).toBe(254);
  });
});
