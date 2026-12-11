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
// Server mode must never touch SQLite.
jest.mock("../../db", () => ({
  getDb: () => {
    throw new Error("SQLite used in server mode");
  },
}));
jest.mock("../../nisab", () => ({ pricePerGram: async () => 400 }));

import { setDataSource } from "../../data-source";
import { clearLiveUser, registerLiveUser } from "../../live-auth";

const LIVE = process.env.LIVE_SERVER_URL;
const suite = LIVE ? describe : describe.skip;
import * as assets from "../../asset-service";
import * as pm from "../../payment-matching";
// Chunk 3: alert-side matching (findPlannedTwin/markConfirmedByAlert) is
// server-owned during ingest; exercise the remote module directly for those.
import * as remotePm from "../payment-matching";
import * as rec from "../../recurring-service";
import { serverPost } from "../../server-api";
import * as txns from "../../transaction-service";

suite("payment-matching against the live server", () => {
  jest.setTimeout(60_000);
  beforeAll(async () => {
    process.env.EXPO_PUBLIC_DATA_API_URL = LIVE;
    await registerLiveUser(LIVE, "live-matching-");
    await setDataSource("server");
  });
  afterAll(async () => {
    await setDataSource("device");
    await clearLiveUser();
  });

  const alert = (amount: string, merchant: string, postedAt: number) =>
    serverPost("/api/capture/events", { source: "ios_shortcut", app: "apple_pay", appLabel: "Apple Pay", title: "", text: "", amount, merchant, postedAt });

  test("a captured alert and a hand-recorded payment find each other", async () => {
    const now = Date.now();
    const acct = await assets.createAsset({ name: "Match Bank", amount: 1000, label: "X" });
    const [x] = await assets.getAllocations(acct.id);

    // 1) an alert arrives first (Apple Pay is kept even with no account) ...
    const first: any = await alert("RM 33.30", "LIVE CAFE", now);
    expect(first.status).toBe("recorded");
    const captured = await txns.getTransactionById(first.transaction.id);
    expect(captured?.capture_source).toBe("ios_shortcut");

    // ... then the same payment is recorded by hand: it finds the alert
    const twin = await pm.findCapturedTwin({ type: "expense", amount: 33.3, asset: acct.id, around: new Date(now + 3600_000).toISOString() });
    expect(twin?.id).toBe(captured!.id);
    expect(await pm.findCapturedTwin({ type: "expense", amount: 33.31, asset: acct.id, around: new Date(now).toISOString() })).toBeNull();
    expect(await pm.findCapturedTwin({ type: "income", amount: 33.3, asset: acct.id, around: new Date(now).toISOString() })).toBeNull();
    expect(await pm.findCapturedTwin({ type: "expense", amount: 33.3, asset: acct.id, around: new Date(now + 5 * 86_400_000).toISOString() })).toBeNull();

    // 2) a hand-recorded repeat, then its alert
    const at = new Date(now - 3600_000).toISOString();
    const hand = await txns.createTransaction({ type: "expense", amount: 41.2, description: "Netflix", category: "entertainment", allocation_id: x.id, occurred_at: at });
    expect(await remotePm.findPlannedTwin("expense", 41.2, x.id, at)).toBeNull(); // not tied to a repeat yet
    await rec.repeatMonthly(hand);
    const planned = await remotePm.findPlannedTwin("expense", 41.2, x.id, at);
    expect(planned?.id).toBe(hand.id);
    expect(planned?.recurring_id).not.toBeNull();
    expect(await remotePm.findPlannedTwin("income", 41.2, x.id, at)).toBeNull();
    expect(await remotePm.findPlannedTwin("expense", 41.2, x.id, new Date(now + 10 * 86_400_000).toISOString())).toBeNull();

    // the alert confirms it on the server instead of adding a second transaction
    const second: any = await alert("RM 41.20", "NETFLIX", now);
    expect(second.status).toBe("skipped");
    expect((await txns.getTransactionById(hand.id))?.capture_source).toBe("ios_shortcut");
    expect(await remotePm.findPlannedTwin("expense", 41.2, x.id, at)).toBeNull(); // takes one alert only

    // the two writers reach the server: a foreign commitment is refused, and an alert never overwrites what is set
    await expect(pm.linkTransaction(hand.id, { liability_id: 999999999 })).rejects.toThrow(/not found/);
    await remotePm.markConfirmedByAlert(hand.id, "x", null, null);
    expect((await txns.getTransactionById(hand.id))?.capture_source).toBe("ios_shortcut");
  });
});
