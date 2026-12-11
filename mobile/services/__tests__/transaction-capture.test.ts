/**
 * ingestCapturedEvents (retirement phase 2b chunk 3, server-only): raw alerts
 * are POSTed to /api/capture/events — the native queue is the offline queue,
 * so failures stay queued and every terminal status (recorded/skipped/
 * unreadable) acks. Alerts captured while signed out/offline are deferred in
 * the queue, not lost, and a retry after a lost ack dedupes server-side. The
 * link-waiting call runs first; if it fails (offline/signed out) the drain
 * aborts with the queue untouched.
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
jest.mock("@/modules/transaction-capture", () => ({
  peekQueue: jest.fn(),
  ackQueue: jest.fn(),
}));
jest.mock("@/local/capture-account-service", () => ({
  getLinkableAccounts: jest.fn(async () => []),
  getCaptureRulesForAccount: jest.fn(async () => []),
  learnAccountRule: jest.fn(async () => {}),
}));

import { setDataSource } from "@/local/data-source";
import { learnAccountRule } from "@/local/capture-account-service";
import { ackQueue, peekQueue, type CapturedEvent } from "@/modules/transaction-capture";
import { ingestCapturedEvents, learnFromLinkedTransaction } from "../transaction-capture";

const peekMock = peekQueue as jest.Mock;
const ackMock = ackQueue as jest.Mock;
const learnMock = learnAccountRule as jest.Mock;

let queue: CapturedEvent[] = [];
let calls: { url: string; body: any }[] = [];
let responses: { status: number; body?: unknown }[] = [];
let offline = false;

const AT = Date.UTC(2026, 2, 10, 4, 0);
const android = (id: string, text: string, app = "com.maybank"): CapturedEvent => ({
  id,
  source: "android_notification",
  app,
  appLabel: "MAE",
  title: "MAE",
  text,
  postedAt: AT,
});

const txnRow = (over: any = {}) => ({
  id: 9, type: "expense", amount: 46, occurred_at: "2026-03-10T04:00:00.000Z", description: "TESCO",
  note: null, tax_relief_category: null, assessment_year: null, category: "groceries", allocation_id: 11,
  applied_delta: -46, to_allocation_id: null, to_applied_delta: null,
  capture_source: "android_notification", capture_app: "com.maybank", capture_hint: null,
  liability_id: null, recurring_id: null,
  created_at: "2026-03-10T04:00:01.000Z", updated_at: "2026-03-10T04:00:01.000Z", ...over,
});

/** The link-waiting POST that opens every drain; linked: 0 unless a case says otherwise. */
const linkedReply = (linked = 0) => ({ status: 200, body: { linked } });
const eventCalls = () => calls.filter((c) => c.url.includes("/api/capture/events"));

beforeEach(async () => {
  queue = [];
  calls = [];
  responses = [];
  offline = false;
  jest.clearAllMocks();
  peekMock.mockImplementation(() => [...queue]);
  ackMock.mockImplementation((ids: string[]) => {
    queue = queue.filter((e) => !ids.includes(e.id));
  });
  process.env.EXPO_PUBLIC_DATA_API_URL = "http://srv.test";
  (global as any).fetch = jest.fn(async (url: string, init: any) => {
    calls.push({ url, body: init.body ? JSON.parse(init.body) : undefined });
    if (offline) throw new TypeError("network down");
    const r = responses.shift() ?? { status: 204 };
    return { ok: r.status < 400, status: r.status, text: async () => (r.body === undefined ? "" : JSON.stringify(r.body)) };
  });
  await setDataSource("device");
});

afterEach(async () => {
  await setDataSource("device");
});

test("a recorded alert is posted (queue id stripped), acked and counted", async () => {
  queue = [android("e1", "You have spent RM46 at TESCO")];
  responses = [linkedReply(), { status: 200, body: { status: "recorded", transaction: txnRow() } }];

  await expect(ingestCapturedEvents()).resolves.toBe(1);
  expect(calls[0].url).toContain("/api/capture/link-waiting");
  expect(eventCalls()).toHaveLength(1);
  expect(eventCalls()[0].body).not.toHaveProperty("id");
  expect(eventCalls()[0].body).toMatchObject({ source: "android_notification", app: "com.maybank", postedAt: AT });
  expect(queue).toEqual([]);
});

test("linked waiting captures are counted in the total", async () => {
  queue = [android("e1", "You have spent RM46 at TESCO")];
  responses = [linkedReply(2), { status: 200, body: { status: "recorded", transaction: txnRow() } }];

  await expect(ingestCapturedEvents()).resolves.toBe(3);
  expect(queue).toEqual([]);
});

test("skipped and unreadable are terminal — acked, not counted", async () => {
  queue = [
    android("e1", "You have spent RM46 at TESCO"),
    { ...android("e2", "Get RM5 off your next ride!"), postedAt: AT + 1000 },
  ];
  responses = [
    linkedReply(),
    { status: 200, body: { status: "skipped", transaction: null } },
    { status: 200, body: { status: "unreadable", transaction: null } },
  ];

  await expect(ingestCapturedEvents()).resolves.toBe(0);
  expect(queue).toEqual([]);
});

test("a dev fake alert is rewritten to its fake bank before posting", async () => {
  queue = [
    {
      ...android("e1", "You have spent RM46 at TESCO"),
      title: "[Dev] Maybank",
      app: "com.lumvyr.zakattracker",
      appLabel: "Finance",
    },
  ];
  responses = [linkedReply(), { status: 200, body: { status: "recorded", transaction: txnRow() } }];

  await ingestCapturedEvents();
  expect(eventCalls()[0].body.app).toBe("dev.fake.maybank");
  expect(eventCalls()[0].body.appLabel).toBe("Maybank (dev)");
});

test("offline: the drain aborts at link-waiting, the event stays queued and nothing is acked", async () => {
  queue = [android("e1", "You have spent RM46 at TESCO")];
  offline = true;

  await expect(ingestCapturedEvents()).rejects.toThrow();
  expect(queue.map((e) => e.id)).toEqual(["e1"]);
  expect(ackMock).not.toHaveBeenCalled();
});

test("an event whose ingest fails stays queued while later-processed terminals ack", async () => {
  queue = [
    android("e1", "You have spent RM46 at TESCO"),
    { ...android("e2", "You have spent RM9 at SHOP"), postedAt: AT + 1000 },
  ];
  // First ingest gets a 500 (server error, not terminal): stays queued.
  responses = [
    linkedReply(),
    { status: 500, body: { error: "boom" } },
    { status: 200, body: { status: "skipped", transaction: null } },
  ];
  const warn = jest.spyOn(console, "warn").mockImplementation(() => {});

  await expect(ingestCapturedEvents()).resolves.toBe(0);
  expect(queue.map((e) => e.id)).toEqual(["e1"]);
  warn.mockRestore();
});

test("learnFromLinkedTransaction swallows a failed learn (transaction already saved)", async () => {
  learnMock.mockRejectedValueOnce(new Error("server down"));
  const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
  await expect(
    learnFromLinkedTransaction({ capture_app: "com.maybank", capture_hint: "1155", allocation_id: 11 } as any),
  ).resolves.toBeUndefined();
  warn.mockRestore();
});
