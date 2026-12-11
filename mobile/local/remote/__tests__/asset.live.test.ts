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

import * as svc from "../../asset-service";

suite("asset-service against the live server", () => {
  jest.setTimeout(60_000);
  beforeAll(async () => {
    process.env.EXPO_PUBLIC_DATA_API_URL = LIVE;
    await registerLiveUser(LIVE, "live-asset-");
    await setDataSource("server");
  });
  afterAll(async () => {
    await setDataSource("device");
    await clearLiveUser();
  });

  test("full account and allocation flow", async () => {
    // account + first allocation
    const acct = await svc.createAsset({ name: "  Live Bank ", platform: "LiveBank", amount: 500, label: "Main" });
    expect(acct).toMatchObject({ name: "Live Bank", platform: "LiveBank", price: 500, allocation_count: 1, categories: ["CASH"], not_mine_total: 0, profit_percent: null });
    expect(typeof acct.id).toBe("number");

    // validation errors come back as Errors
    await expect(svc.createAsset({ name: "  " })).rejects.toThrow("account name is required");

    // an account with no allocation yet
    const empty = await svc.createAsset({ name: "Empty" });
    expect(empty).toMatchObject({ price: 0, allocation_count: 0, categories: [] });

    // lists
    const all = await svc.getAllAssets();
    expect(all.map((a) => a.id)).toEqual([acct.id, empty.id]);
    expect((await svc.getAssetById(acct.id))?.name).toBe("Live Bank");
    expect(await svc.getAssetById(999999)).toBeNull();

    // update
    const renamed = await svc.updateAsset(acct.id, { name: "Live Bank 2", note: "n" });
    expect(renamed).toMatchObject({ name: "Live Bank 2", note: "n", price: 500 });
    await expect(svc.updateAsset(999999, { name: "x" })).rejects.toThrow("account not found");

    // allocations
    const [first] = await svc.getAllocations(acct.id);
    expect(first).toMatchObject({ label: "Main", category: "CASH", amount: 500, is_mine: true, is_zakatable: true, is_default: true, use_live_gold_price: false });
    const pot = await svc.addAllocation({ asset_id: acct.id, label: "Pot", category: "CASH", amount: 200, is_zakatable: false });
    expect(pot).toMatchObject({ label: "Pot", amount: 200, is_zakatable: false, is_default: false });
    const held = await svc.addAllocation({ asset_id: acct.id, label: "Held", category: "CASH", amount: 50, is_mine: false });
    expect((await svc.getAssetById(acct.id))).toMatchObject({ price: 700, not_mine_total: 50, allocation_count: 3 });
    const upd = await svc.updateAllocation(pot.id, { amount: 250, cost_basis: 200, label: "Pot 2" });
    expect(upd).toMatchObject({ amount: 250, cost_basis: 200, label: "Pot 2" });
    // Updating (unlike creating) may take a line to exactly zero, matching adjustAllocationBalance.
    await expect(svc.updateAllocation(pot.id, { amount: 0 })).resolves.toMatchObject({ amount: 0 });
    await svc.updateAllocation(pot.id, { amount: 250 });
    const withAll = await svc.getAllAllocations();
    expect(withAll.filter((a) => a.account_name === "Live Bank 2").map((a) => a.id)).toEqual([first.id, pot.id, held.id]);
    expect(withAll[0].account_platform).toBe("LiveBank");

    // live gold is valued client-side: 10 g x RM400
    const gold = await svc.addAllocation({ asset_id: empty.id, label: "Bar", category: "GOLD", amount: 1, quantity: 10, use_live_gold_price: true });
    expect(gold).toMatchObject({ category: "GOLD", amount: 4000, use_live_gold_price: true, quantity: 10 });
    expect((await svc.getAssetById(empty.id))?.price).toBe(4000);
    expect((await svc.getAllAssets()).find((a) => a.id === empty.id)?.price).toBe(4000);
    await expect(svc.setAccountTotal(empty.id, 10, gold.id)).rejects.toThrow("live gold line");
    expect(await svc.adjustAllocationBalance(gold.id, 5)).toBe(false);

    // default line
    await svc.setDefaultAllocation(pot.id);
    const defaults = (await svc.getAllocations(acct.id)).filter((a) => a.is_default).map((a) => a.id);
    expect(defaults).toEqual([pot.id]);

    // move + set total + adjust
    await svc.moveBetweenAllocations(first.id, pot.id, 100);
    let lines = await svc.getAllocations(acct.id);
    expect(lines.map((l) => l.amount)).toEqual([400, 350, 50]);
    await expect(svc.moveBetweenAllocations(first.id, pot.id, 9999)).rejects.toThrow("more than the line holds");
    await expect(svc.moveBetweenAllocations(first.id, first.id, 5)).rejects.toThrow("pick two different lines");
    expect(await svc.setAccountTotal(acct.id, 900, first.id)).toBe(100);
    expect((await svc.getAllocations(acct.id))[0].amount).toBe(500);
    expect(await svc.adjustAllocationBalance(first.id, -25.5)).toBe(true);
    expect((await svc.getAllocations(acct.id))[0].amount).toBe(474.5);
    expect(await svc.adjustAllocationBalance(999999, 5)).toBe(false);

    // history: value changes were recorded, newest first
    const hist = await svc.getAssetHistory(acct.id);
    expect(hist.length).toBeGreaterThanOrEqual(3);
    expect(hist[0]).toMatchObject({ asset_id: acct.id });
    expect(hist[0].price).toBe(824.5);
    expect(typeof hist[0].recorded_at).toBe("string");

    // order
    await svc.reorderAssets([empty.id, acct.id]);
    expect((await svc.getAssetById(empty.id))?.sort_order).toBe(0);
    expect((await svc.getAssetById(acct.id))?.sort_order).toBe(1);

    // delete
    await svc.deleteAllocation(pot.id);
    lines = await svc.getAllocations(acct.id);
    expect(lines.map((l) => l.id)).toEqual([first.id, held.id]);
    expect(lines.find((l) => l.is_default)?.id).toBe(first.id);
    await svc.deleteAsset(acct.id);
    expect(await svc.getAssetById(acct.id)).toBeNull();
    expect(await svc.getAssetHistory(acct.id)).toEqual([]);
  });
});
