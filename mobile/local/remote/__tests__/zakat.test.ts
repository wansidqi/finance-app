const mockFormatHijri = jest.fn(async (d: Date) => `device-${d.toISOString().slice(0, 10)}`);
jest.mock("../../hijri", () => ({ format: (d: Date) => mockFormatHijri(d) }));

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

process.env.EXPO_PUBLIC_DATA_API_URL = "http://server.test:3000";

interface Call {
  url: string;
  method: string;
  body: any;
  headers: Record<string, string>;
}
const calls: Call[] = [];
function reply(status: number, body?: unknown) {
  (global as any).fetch = jest.fn(async (url: string, init: any) => {
    calls.push({ url, method: init.method, body: init.body ? JSON.parse(init.body) : undefined, headers: init.headers });
    return { ok: status >= 200 && status < 300, status, text: async () => (body === undefined ? "" : JSON.stringify(body)) };
  });
}
beforeEach(async () => {
  calls.length = 0;
  mockFormatHijri.mockReset();
  mockFormatHijri.mockImplementation(async (d: Date) => `device-${d.toISOString().slice(0, 10)}`);
  await setServerSession({ token: "k", userId: "u_1", email: "me@example.com" });
});

jest.mock("../../state-location-service", () => ({
  getStoredLocation: jest.fn(async () => ({ state: "johor", method: "gps", rawRegion: "Johor", detectedAt: "x" })),
}));

import { getAllCategories, setHaulStart, upsertTracker } from "../zakat";
import { setServerSession } from "../../server-session";

const entry = {
  id: 4,
  user_id: "dev-user",
  category: "CASH",
  value: "10000.5",
  status: "ACTIVE",
  created_at: "2026-01-01T00:00:00.000Z",
  updated_at: "2026-01-02T00:00:00.000Z",
  is_tracked: true,
  haul_status: "PENDING",
  nisab: 25000,
  nisab_source: { kind: "state", state: "johor", sourceUrl: "http://x", asOf: "2026-01" },
  nisab_reached: true,
  last_paid_date: "2026-01-15T00:00:00.000Z",
  last_paid_date_hijri: "server-last-paid",
  haul_start_date: "2026-01-01T00:00:00.000Z",
  next_due_date: "2026-12-20T00:00:00.000Z",
  next_due_date_hijri: "server-next-due",
  zakat_due: 250,
  platform_breakdown: [{ platform: "Maybank", value: 10000.5, zakat_due: 250 }],
};

test("getAllCategories sends the stored state and maps entries to the device DTO", async () => {
  reply(200, [entry, { ...entry, id: null, category: "GOLD", nisab: null, nisab_reached: null, nisab_source: { kind: "unavailable" } }]);
  const out = await getAllCategories();
  expect(calls[0]).toMatchObject({ url: "http://server.test:3000/api/zakat", method: "GET" });
  expect(calls[0].headers["x-state"]).toBe("johor");
  // Hijri strings are recomputed on-device from the Gregorian fields, not the server's.
  expect(out[0]).toEqual({
    ...entry,
    user_id: null,
    value: 10000.5,
    last_paid_date_hijri: "device-2026-01-15",
    next_due_date_hijri: "device-2026-12-20",
  });
  expect(mockFormatHijri).toHaveBeenCalledWith(new Date("2026-01-15T00:00:00.000Z"));
  expect(mockFormatHijri).toHaveBeenCalledWith(new Date("2026-12-20T00:00:00.000Z"));
  expect(out[1]).toMatchObject({ id: null, nisab: null, nisab_reached: null, nisab_source: { kind: "unavailable" } });
});

test("getAllCategories keeps the server's Hijri strings when the device formatter throws", async () => {
  mockFormatHijri.mockRejectedValue(new Error("hijri cache unavailable"));
  reply(200, [entry]);
  const out = await getAllCategories();
  expect(out[0].last_paid_date_hijri).toBe("server-last-paid");
  expect(out[0].next_due_date_hijri).toBe("server-next-due");
});

test("getAllCategories keeps the server's Hijri strings when the device formatter returns nothing", async () => {
  mockFormatHijri.mockResolvedValue(null as unknown as string);
  reply(200, [entry]);
  const out = await getAllCategories();
  expect(out[0].last_paid_date_hijri).toBe("server-last-paid");
  expect(out[0].next_due_date_hijri).toBe("server-next-due");
});

test("setHaulStart upper-cases the category and sends the date", async () => {
  reply(200, {});
  await setHaulStart("cash", "2026-01-01T00:00:00.000Z");
  expect(calls[0]).toMatchObject({ method: "PUT", url: "http://server.test:3000/api/zakat/haul-start", body: { category: "CASH", date: "2026-01-01T00:00:00.000Z" } });
});

test("upsertTracker sends status and only a real last_paid_date", async () => {
  reply(200, {});
  await upsertTracker({ category: "gold", status: "ACTIVE", last_paid_date: "2026-02-01" });
  expect(calls[0].body).toEqual({ category: "GOLD", status: "ACTIVE", last_paid_date: "2026-02-01" });
  await upsertTracker({ category: "gold", status: "INACTIVE", last_paid_date: null });
  expect(calls[1].body).toEqual({ category: "GOLD", status: "INACTIVE" });
  expect(calls[1].method).toBe("PUT");
  expect(calls[1].url).toBe("http://server.test:3000/api/zakat/tracker");
});
