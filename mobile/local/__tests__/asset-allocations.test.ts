/** Account/allocation model against real SQLite (node:sqlite): totals, zakat, validation, history, cascade. */
jest.mock("expo-sqlite", () => {
  const { DatabaseSync } = require("node:sqlite");
  const db = new DatabaseSync(":memory:");
  return {
    openDatabaseAsync: async () => ({
      execAsync: async (sql: string) => {
        db.exec(sql);
      },
      getAllAsync: async (sql: string, ...params: any[]) => db.prepare(sql).all(...params),
      getFirstAsync: async (sql: string, ...params: any[]) => db.prepare(sql).get(...params) ?? null,
      runAsync: async (sql: string, ...params: any[]) => {
        const info = db.prepare(sql).run(...params);
        return { lastInsertRowId: Number(info.lastInsertRowid), changes: Number(info.changes) };
      },
    }),
  };
});
jest.mock("../nisab", () => ({ pricePerGram: async () => 300 }));
jest.mock("../nisab-resolver", () => ({
  resolveNisab: async () => ({ nisabRM: 1000, source: { kind: "unavailable" } }),
}));

import {
  addAllocation,
  createAsset,
  deleteAllocation,
  deleteAsset,
  getAllAllocations,
  getAllAssets,
  getAllocations,
  getAssetById,
  getAssetHistory,
  moveBetweenAllocations,
  reorderAssets,
  setAccountTotal,
  updateAllocation,
  updateAsset,
} from "../asset-service";
import { CURRENT_SCHEMA_VERSION, getDb } from "../db";
import { getAllCategories } from "../zakat-service";

async function reset() {
  const db = await getDb();
  await db.runAsync("DELETE FROM assets");
  await db.runAsync("DELETE FROM asset_allocations");
  await db.runAsync("DELETE FROM asset_value_history");
}

describe("createAsset first-allocation behaviour", () => {
  beforeEach(reset);

  test("amount creates exactly one first allocation with an empty label", async () => {
    const a = await createAsset({ name: "Maybank", category: "CASH", amount: 1000 });
    expect(a.price).toBe(1000);
    expect(a.allocation_count).toBe(1);
    expect(a.categories).toEqual(["CASH"]);
    const [al] = await getAllocations(a.id);
    expect(al).toMatchObject({ label: "", category: "CASH", amount: 1000, is_zakatable: true, is_mine: true });
    const db = await getDb();
    expect((await db.getFirstAsync<{ category: string }>("SELECT category FROM assets WHERE id = ?", a.id))!.category).toBe("CASH");
  });

  test("no amount, zero or negative amount: account only", async () => {
    for (const amount of [undefined, null, 0, -5]) {
      const a = await createAsset({ name: `x${amount}`, amount });
      expect(a.allocation_count).toBe(0);
      expect(a.price).toBe(0);
      expect(a.profit_percent).toBeNull();
      expect(await getAssetHistory(a.id)).toHaveLength(0);
    }
  });

  test("carries category, quantity, cost, zakatable; live gold with quantity creates one", async () => {
    const a = await createAsset({
      name: "Bar", category: "GOLD", amount: 3050, quantity: 10, unit: "gram", cost_basis: 2800, is_zakatable: false,
    });
    expect((await getAllocations(a.id))[0]).toMatchObject({
      category: "GOLD", quantity: 10, unit: "gram", cost_basis: 2800, is_zakatable: false,
    });
    const g = await createAsset({ name: "Live", category: "GOLD", quantity: 2, use_live_gold_price: true });
    expect(g.price).toBe(600);
    expect(g.allocation_count).toBe(1);
  });

  test("invalid first allocation leaves no orphan account", async () => {
    await expect(createAsset({ name: "Bad", category: "NOPE" as any, amount: 5 })).rejects.toThrow(/category/);
    await expect(createAsset({ name: "Bad", amount: 5, quantity: -1 })).rejects.toThrow(/quantity/);
    await expect(createAsset({ name: "  " })).rejects.toThrow(/account name/);
    expect(await getAllAssets()).toHaveLength(0);
  });
});

describe("account totals from allocations", () => {
  beforeEach(reset);

  test("price = is_mine allocations across categories; not-mine reported separately", async () => {
    const a = await createAsset({ name: "Moomoo" });
    await addAllocation({ asset_id: a.id, label: "AAPL", category: "STOCK", amount: 880 });
    await addAllocation({ asset_id: a.id, label: "Cash", category: "CASH", amount: 120 });
    await addAllocation({ asset_id: a.id, label: "Friend", category: "CASH", amount: 400, is_mine: false });
    const got = (await getAssetById(a.id))!;
    expect(got.price).toBe(1000);
    expect(got.not_mine_total).toBe(400);
    expect(got.allocation_count).toBe(3);
    expect(got.categories).toEqual(["STOCK", "CASH"]);
    expect((await getAllAssets())[0].price).toBe(1000);
  });

  test("negative allocation (withdrawal) reduces value", async () => {
    const a = await createAsset({ name: "ASB", amount: 500 });
    await addAllocation({ asset_id: a.id, label: "Withdrawal", category: "CASH", amount: -120 });
    expect((await getAssetById(a.id))!.price).toBe(380);
  });

  test("live gold applies quantity x gram price, stored amount ignored", async () => {
    const a = await createAsset({ name: "Gold" });
    const al = await addAllocation({
      asset_id: a.id, category: "GOLD", quantity: 10, amount: 1, use_live_gold_price: true,
    });
    expect(al.amount).toBe(3000);
    expect((await updateAllocation(al.id, { quantity: 20 })).amount).toBe(6000);
    expect((await updateAllocation(al.id, { use_live_gold_price: false, amount: 42 })).amount).toBe(42);
  });

  test("profit_percent covers only is_mine allocations with cost", async () => {
    const a = await createAsset({ name: "P" });
    await addAllocation({ asset_id: a.id, category: "STOCK", amount: 150, cost_basis: 100 });
    await addAllocation({ asset_id: a.id, category: "STOCK", amount: 900 });
    await addAllocation({ asset_id: a.id, category: "STOCK", amount: 5000, cost_basis: 10, is_mine: false });
    expect((await getAssetById(a.id))!.profit_percent).toBeCloseTo(50);
    const b = await createAsset({ name: "Q", amount: 100, cost_basis: 0 });
    expect(b.profit_percent).toBeNull();
  });

  test("getAllAllocations lists active accounts only, oldest first, with account fields", async () => {
    const a = await createAsset({ name: "A", platform: "PA", amount: 1 });
    const b = await createAsset({ name: "B", amount: 2 });
    const c = await createAsset({ name: "C", amount: 3 });
    const db = await getDb();
    await db.runAsync("UPDATE assets SET status = 'INACTIVE' WHERE id = ?", c.id);
    const all = await getAllAllocations();
    expect(all.map((x) => x.account_name)).toEqual(["A", "B"]);
    expect(all[0].account_platform).toBe("PA");
    expect(all[1].account_platform).toBeNull();
    expect(a.id).toBeLessThan(b.id);
  });

  test("updateAsset is account-level only", async () => {
    const a = await createAsset({ name: "Old", amount: 10 });
    const u = await updateAsset(a.id, { name: " New ", note: "n", platform: "P" });
    expect(u).toMatchObject({ name: "New", note: "n", platform: "P", price: 10 });
    await expect(updateAsset(a.id, { name: " " })).rejects.toThrow(/account/);
    await expect(updateAsset(9999, { name: "x" })).rejects.toThrow(/account not found/);
  });
});

describe("allocation validation", () => {
  beforeEach(reset);

  test("rules", async () => {
    const a = await createAsset({ name: "V" });
    const add = (o: any) => addAllocation({ asset_id: a.id, category: "CASH", amount: 5, ...o });
    await expect(add({ category: "BOND" })).rejects.toThrow(/allocation category/);
    await expect(add({ amount: 0 })).rejects.toThrow(/allocation amount/);
    await expect(add({ amount: NaN })).rejects.toThrow(/allocation amount/);
    await expect(add({ amount: undefined })).rejects.toThrow(/allocation amount/);
    await expect(add({ quantity: -1 })).rejects.toThrow(/allocation quantity/);
    await expect(add({ quantity: Infinity })).rejects.toThrow(/allocation quantity/);
    await expect(add({ cost_basis: -1 })).rejects.toThrow(/allocation cost/);
    await expect(add({ use_live_gold_price: true })).rejects.toThrow(/allocation live gold/);
    await expect(add({ use_live_gold_price: true, quantity: 0 })).rejects.toThrow(/allocation live gold/);
    await expect(addAllocation({ asset_id: 99999, category: "CASH", amount: 1 })).rejects.toThrow(/account/);
    await expect(updateAllocation(99999, { amount: 1 })).rejects.toThrow(/allocation not found/);
    expect(await getAllocations(a.id)).toHaveLength(0);

    const ok = await add({ label: "  padded  ", category: "cash" });
    expect(ok.label).toBe("padded");
    expect(ok.category).toBe("CASH");
    expect((await add({ label: "" })).label).toBe("");
    await expect(updateAllocation(ok.id, { amount: 0 })).rejects.toThrow(/allocation amount/);
    await expect(updateAllocation(ok.id, { category: "X" as any })).rejects.toThrow(/allocation category/);
    expect((await updateAllocation(ok.id, { label: " L " })).label).toBe("L");
    // live gold ignores a junk amount
    await expect(add({ use_live_gold_price: true, quantity: 1, amount: 0, category: "GOLD" })).resolves.toBeTruthy();
    await deleteAllocation(123456); // unknown id is a no-op
  });
});

describe("history and cascade", () => {
  beforeEach(reset);

  test("history gets the effective total on create, add, update and delete", async () => {
    const a = await createAsset({ name: "H", amount: 100 });
    expect(await getAssetHistory(a.id)).toHaveLength(1);
    const al = await addAllocation({ asset_id: a.id, label: "Div", category: "CASH", amount: 25 });
    await updateAllocation(al.id, { amount: 40 });
    await updateAllocation(al.id, { is_mine: false });
    await deleteAllocation(al.id);
    const prices = (await getAssetHistory(a.id)).map((h) => h.price).reverse();
    expect(prices).toEqual([100, 125, 140, 100]); // unchanged totals are not re-recorded
  });

  test("deleteAsset removes allocations, legacy items and history", async () => {
    const a = await createAsset({ name: "Gone", amount: 1 });
    await addAllocation({ asset_id: a.id, label: "x", category: "CASH", amount: 5 });
    const db = await getDb();
    await db.runAsync("INSERT INTO asset_items (asset_id, name) VALUES (?, 'legacy')", a.id);
    await deleteAsset(a.id);
    for (const t of ["asset_allocations", "asset_items", "asset_value_history"]) {
      expect(await db.getAllAsync(`SELECT 1 FROM ${t} WHERE asset_id = ?`, a.id)).toHaveLength(0);
    }
    expect(await getAssetById(a.id)).toBeNull();
  });
});

describe("zakat from allocations", () => {
  beforeEach(reset);

  test("groups by allocation category (mixed-category account), excludes non-zakatable and not-mine", async () => {
    const m = await createAsset({ name: "Moomoo", platform: "Moomoo" });
    await addAllocation({ asset_id: m.id, category: "STOCK", amount: 2000 });
    await addAllocation({ asset_id: m.id, category: "CASH", amount: 300 });
    await addAllocation({ asset_id: m.id, category: "CASH", amount: 9000, is_mine: false });
    await addAllocation({ asset_id: m.id, category: "CASH", amount: 8000, is_zakatable: false });
    const bank = await createAsset({ name: "Bank Z", category: "CASH", amount: 700 });
    const ccy = await createAsset({ name: "Luno", category: "CRYPTO", amount: 50 });

    const cats = await getAllCategories();
    const get = (c: string) => cats.find((x) => x.category === c)!;
    expect(get("STOCK").value).toBe(2000);
    expect(get("CASH").value).toBe(1000);
    expect(get("CRYPTO").value).toBe(50);
    expect(get("CASH").platform_breakdown.map((p) => [p.platform, p.value]).sort()).toEqual([
      ["Bank Z", 700],
      ["Moomoo", 300],
    ]);
    expect(get("CASH").zakat_due).toBeCloseTo(25); // nisab mocked 1000, 1000 >= 1000
    expect(bank.id).not.toBe(ccy.id);
  });

  test("a category with only excluded allocations does not appear", async () => {
    const a = await createAsset({ name: "Jewel", category: "GOLD", amount: 5000, is_zakatable: false });
    await createAsset({ name: "Held", category: "CRYPTO", amount: 5, });
    const h = (await getAllAssets()).find((x) => x.name === "Held")!;
    await updateAllocation((await getAllocations(h.id))[0].id, { is_mine: false });
    const cats = await getAllCategories();
    expect(cats.find((c) => c.category === "GOLD")).toBeUndefined();
    expect(cats.find((c) => c.category === "CRYPTO")).toBeUndefined();
    expect(a.id).toBeGreaterThan(0);
  });
});

describe("setAccountTotal and reorderAssets", () => {
  beforeEach(reset);

  test("the gap to the new total lands on the chosen line only", async () => {
    const a = await createAsset({ name: "Maybank", category: "CASH", amount: 100, label: "A" });
    const b = await addAllocation({ asset_id: a.id, label: "B", category: "CASH", amount: 50 });
    const [la] = await getAllocations(a.id);
    const delta = await setAccountTotal(a.id, 182, b.id);
    expect(delta).toBe(32);
    const after = await getAllocations(a.id);
    expect(after.find((x) => x.id === la.id)!.amount).toBe(100);
    expect(after.find((x) => x.id === b.id)!.amount).toBe(82);
    expect((await getAssetById(a.id))!.price).toBe(182);
  });

  test("the total counts lines held for others too, and one of them can take the difference", async () => {
    const a = await createAsset({ name: "Luno", category: "CASH", amount: 100 });
    const held = await addAllocation({ asset_id: a.id, label: "Held", category: "CASH", amount: 40, is_zakatable: false, is_mine: false });
    const [first] = await getAllocations(a.id);
    // The account holds 140 in all; setting 140 changes nothing.
    expect(await setAccountTotal(a.id, 140, first.id)).toBe(0);
    // 110 is 30 lower, taken from the chosen line. Net worth only counts the mine line.
    expect(await setAccountTotal(a.id, 110, first.id)).toBe(-30);
    expect((await getAssetById(a.id))!.price).toBe(70);
    // 100 is 10 lower again, this time taken from the held line.
    expect(await setAccountTotal(a.id, 100, held.id)).toBe(-10);
    const after = await getAllocations(a.id);
    expect(after.find((x) => x.id === held.id)!.amount).toBe(30);
    expect(after.find((x) => x.id === first.id)!.amount).toBe(70);
  });

  test("moveBetweenAllocations shifts money between lines and keeps the total", async () => {
    const a = await createAsset({ name: "Maybank", category: "CASH", amount: 100, label: "Spend" });
    const save = await addAllocation({ asset_id: a.id, label: "Save", category: "CASH", amount: 50 });
    const [spend] = await getAllocations(a.id);
    const historyBefore = (await getAssetHistory(a.id)).length;
    await moveBetweenAllocations(spend.id, save.id, 30.5);
    const after = await getAllocations(a.id);
    expect(after.find((x) => x.id === spend.id)!.amount).toBe(69.5);
    expect(after.find((x) => x.id === save.id)!.amount).toBe(80.5);
    expect((await getAssetById(a.id))!.price).toBe(150);
    // The total didn't change, so no new history point.
    expect(await getAssetHistory(a.id)).toHaveLength(historyBefore);
  });

  test("moveBetweenAllocations refuses overdraw, zero, same line, other accounts", async () => {
    const a = await createAsset({ name: "A", category: "CASH", amount: 100 });
    const b = await addAllocation({ asset_id: a.id, label: "B", category: "CASH", amount: 10 });
    const held = await addAllocation({ asset_id: a.id, label: "Held", category: "CASH", amount: 40, is_zakatable: false, is_mine: false });
    const other = await createAsset({ name: "Other", category: "CASH", amount: 5 });
    const [first] = await getAllocations(a.id);
    const [otherLine] = await getAllocations(other.id);
    await expect(moveBetweenAllocations(b.id, first.id, 10.01)).rejects.toThrow();
    await expect(moveBetweenAllocations(first.id, b.id, 0)).rejects.toThrow();
    await expect(moveBetweenAllocations(first.id, first.id, 1)).rejects.toThrow();
    await expect(moveBetweenAllocations(first.id, otherLine.id, 1)).rejects.toThrow();
    const after = await getAllocations(a.id);
    expect(after.find((x) => x.id === first.id)!.amount).toBe(100);
    expect(after.find((x) => x.id === b.id)!.amount).toBe(10);
    expect(after.find((x) => x.id === held.id)!.amount).toBe(40);
  });

  test("moveBetweenAllocations works between a line and one held for others", async () => {
    const a = await createAsset({ name: "A", category: "CASH", amount: 100 });
    const held = await addAllocation({ asset_id: a.id, label: "Held", category: "CASH", amount: 40, is_zakatable: false, is_mine: false });
    const [first] = await getAllocations(a.id);
    await moveBetweenAllocations(first.id, held.id, 25);
    await moveBetweenAllocations(held.id, first.id, 5);
    const after = await getAllocations(a.id);
    expect(after.find((x) => x.id === first.id)!.amount).toBe(80);
    expect(after.find((x) => x.id === held.id)!.amount).toBe(60);
  });

  test("reorderAssets stores the order on sort_order", async () => {
    const x = await createAsset({ name: "X", category: "CASH", amount: 1 });
    const y = await createAsset({ name: "Y", category: "CASH", amount: 1 });
    await reorderAssets([y.id, x.id]);
    const byId = new Map((await getAllAssets()).map((r) => [r.id, r.sort_order]));
    expect(byId.get(y.id)).toBe(0);
    expect(byId.get(x.id)).toBe(1);
  });
});

test("schema version", async () => {
  expect(CURRENT_SCHEMA_VERSION).toBe(32);
  const db = await getDb();
  const [{ user_version }] = await db.getAllAsync<{ user_version: number }>("PRAGMA user_version");
  expect(user_version).toBe(CURRENT_SCHEMA_VERSION);
});
