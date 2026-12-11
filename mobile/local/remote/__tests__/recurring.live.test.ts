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
import * as svc from "../../recurring-service";
import * as txns from "../../transaction-service";

suite("recurring-service against the live server", () => {
  jest.setTimeout(60_000);
  beforeAll(async () => {
    process.env.EXPO_PUBLIC_DATA_API_URL = LIVE;
    await registerLiveUser(LIVE, "live-recurring-");
    await setDataSource("server");
  });
  afterAll(async () => {
    await setDataSource("device");
    await clearLiveUser();
  });

  test("make a repeat, list it, record, skip, stop", async () => {
    const acct = await assets.createAsset({ name: "Rep Bank", amount: 1000, label: "X" });
    const [x] = await assets.getAllocations(acct.id);
    // midday UTC keeps the day unambiguous between server (UTC) and phone (local) calendars
    const base = await txns.createTransaction({
      type: "expense", amount: 40, description: "Gym", category: "health", allocation_id: x.id,
      occurred_at: "2026-03-10T12:00:00.000Z",
    });

    const rep = await svc.repeatMonthly(base);
    expect(rep).toMatchObject({ type: "expense", amount: 40, description: "Gym", allocation_id: x.id, day_of_month: 10, frequency: "MONTHLY", next_due: "2026-04-10" });
    expect((await txns.getTransactionById(base.id))?.recurring_id).toBe(rep.id);
    expect(await svc.getRepeat(rep.id)).toMatchObject({ id: rep.id, next_due: "2026-04-10" });
    expect(await svc.getRepeat(999999)).toBeNull();
    expect((await svc.getRepeats()).map((r) => r.id)).toEqual([rep.id]);

    const weekly = await svc.repeatTransaction(base, "WEEKLY");
    expect(weekly).toMatchObject({ frequency: "WEEKLY", next_due: "2026-03-17" });
    const daily = await svc.repeatTransaction(base, "DAILY");
    expect(daily).toMatchObject({ frequency: "DAILY", next_due: "2026-03-11" });
    await svc.stopRepeat(weekly.id);
    await svc.stopRepeat(daily.id);
    expect((await svc.getRepeats()).map((r) => r.id)).toEqual([rep.id]);
    expect((await svc.getRepeat(weekly.id))).toMatchObject({ status: "STOPPED" });

    // due
    expect(await svc.getDueRepeats("2026-04-09")).toEqual([]);
    expect((await svc.getDueRepeats("2026-04-10")).map((r) => r.id)).toEqual([rep.id]);

    // record: a transaction on the due date, balance moves, next date follows
    const rec = await svc.recordRepeat(rep.id);
    expect(rec).toMatchObject({ amount: 40, recurring_id: rep.id, allocation_id: x.id, applied_delta: -40, occurred_at: "2026-04-10T12:00:00.000Z" });
    expect((await assets.getAllocations(acct.id))[0].amount).toBe(920);
    expect((await svc.getRepeat(rep.id))?.next_due).toBe("2026-05-10");
    await expect(svc.recordRepeat(999999)).rejects.toThrow("repeat not found");

    // skip one, then skip everything that is waiting
    await svc.skipRepeat(rep.id);
    expect((await svc.getRepeat(rep.id))?.next_due).toBe("2026-06-10");
    await svc.skipRepeat(rep.id, true);
    const after = (await svc.getRepeat(rep.id))!;
    expect(after.next_due > svc.today()).toBe(true);
    expect(svc.missedCount(after)).toBe(0);
    await svc.skipRepeat(999999); // silently ignored, as on the device

    // stop
    await svc.stopRepeat(rep.id);
    expect(await svc.getRepeats()).toEqual([]);
    expect(await svc.getRepeat(rep.id)).toMatchObject({ status: "STOPPED" });
    // Recording a stopped repeat still works, as on the device: a transaction is made
    // and next_due advances, but the repeat stays STOPPED and out of the active list.
    const afterStop = await svc.recordRepeat(rep.id);
    expect(afterStop).toMatchObject({ amount: 40, recurring_id: rep.id, allocation_id: x.id, applied_delta: -40 });
    const stoppedRep = (await svc.getRepeat(rep.id))!;
    expect(stoppedRep.status).toBe("STOPPED");
    expect(stoppedRep.next_due > after.next_due).toBe(true);
    expect(await svc.getRepeats()).toEqual([]);
    expect((await assets.getAllocations(acct.id))[0].amount).toBe(880); // recorded ones stay
  });
});
