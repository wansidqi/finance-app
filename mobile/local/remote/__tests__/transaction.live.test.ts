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
import * as svc from "../../transaction-service";

suite("transaction-service against the live server", () => {
  jest.setTimeout(60_000);
  beforeAll(async () => {
    process.env.EXPO_PUBLIC_DATA_API_URL = LIVE;
    await registerLiveUser(LIVE, "live-transaction-");
    await setDataSource("server");
  });
  afterAll(async () => {
    await setDataSource("device");
    await clearLiveUser();
  });

  const amountOf = async (assetId: number, lineId: number) =>
    (await assets.getAllocations(assetId)).find((l) => l.id === lineId)!.amount;

  test("create / read / update / delete move the balances exactly", async () => {
    const acct = await assets.createAsset({ name: "Txn Bank", amount: 1000, label: "X" });
    const y = await assets.addAllocation({ asset_id: acct.id, label: "Y", category: "CASH", amount: 500 });
    const [x] = await assets.getAllocations(acct.id);

    const exp = await svc.createTransaction({
      type: "expense", amount: 100, description: "Lunch", category: "food", allocation_id: x.id,
      occurred_at: new Date(2026, 2, 10, 12).toISOString(),
    });
    expect(exp).toMatchObject({
      type: "expense", amount: 100, description: "Lunch", category: "food", allocation_id: x.id, applied_delta: -100,
      to_allocation_id: null, to_applied_delta: null, liability_id: null, recurring_id: null, capture_source: null,
    });
    expect(typeof exp.id).toBe("number");
    expect(await amountOf(acct.id, x.id)).toBe(900);

    const inc = await svc.createTransaction({
      type: "income", amount: 50, category: "salary", allocation_id: x.id, occurred_at: new Date(2026, 2, 11, 12).toISOString(),
    });
    expect(inc.applied_delta).toBe(50);
    expect(await amountOf(acct.id, x.id)).toBe(950);

    // a transfer has no category and moves both lines
    const tr = await svc.createTransaction({
      type: "transfer", amount: 200, category: "food", allocation_id: x.id, to_allocation_id: y.id,
      occurred_at: new Date(2026, 2, 11, 12).toISOString(),
    });
    expect(tr).toMatchObject({ category: null, applied_delta: -200, to_applied_delta: 200, to_allocation_id: y.id });
    expect(await amountOf(acct.id, x.id)).toBe(750);
    expect(await amountOf(acct.id, y.id)).toBe(700);

    // validation
    await expect(svc.createTransaction({ type: "expense", amount: 0 })).rejects.toThrow("amount must be greater than zero");
    await expect(
      svc.createTransaction({ type: "transfer", amount: 5, allocation_id: x.id, to_allocation_id: x.id }),
    ).rejects.toThrow("A transfer needs two different lines.");
    await expect(svc.createTransaction({ type: "expense", amount: 5, liability_id: 999999 })).rejects.toThrow(
      "commitment not found",
    );

    // list: local day newest first, newest id first within a day
    const list = (await svc.getAllTransactions()).map((t) => t.id);
    expect(list).toEqual([tr.id, inc.id, exp.id]);
    expect(await svc.getTransactionById(exp.id)).toMatchObject({ id: exp.id, amount: 100 });
    expect(await svc.getTransactionById(999999)).toBeNull();

    // update: amount, then move to another line
    const up = await svc.updateTransaction(exp.id, { amount: 150, note: "edited" });
    expect(up).toMatchObject({ amount: 150, note: "edited", applied_delta: -150, description: "Lunch" });
    expect(await amountOf(acct.id, x.id)).toBe(700);
    const moved = await svc.updateTransaction(exp.id, { allocation_id: y.id, description: null });
    expect(moved).toMatchObject({ allocation_id: y.id, applied_delta: -150, description: null });
    expect(await amountOf(acct.id, x.id)).toBe(850);
    expect(await amountOf(acct.id, y.id)).toBe(550);
    await expect(svc.updateTransaction(999999, { amount: 1 })).rejects.toThrow("transaction not found");
    await expect(svc.updateTransaction(exp.id, { amount: -1 })).rejects.toThrow("amount must be greater than zero");

    // delete gives the money back
    await svc.deleteTransaction(exp.id);
    expect(await svc.getTransactionById(exp.id)).toBeNull();
    expect(await amountOf(acct.id, y.id)).toBe(700);
    await svc.deleteTransaction(tr.id);
    expect(await amountOf(acct.id, x.id)).toBe(1000 + 50);
    expect(await amountOf(acct.id, y.id)).toBe(500);
    await svc.deleteTransaction(inc.id);
    expect(await amountOf(acct.id, x.id)).toBe(1000);
    await svc.deleteTransaction(inc.id); // already gone: no error
  });
});
