/** Savings goals backed by allocation reservations, against real SQLite (node:sqlite). */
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

import { Goal, GoalSource } from "@/interface/goal";
import {
  addAllocation,
  createAsset,
  deleteAllocation,
  deleteAsset,
  getAllocations,
  updateAllocation,
} from "../asset-service";
import { getDb } from "../db";
import {
  BackingAllocation,
  completeGoal,
  computeGoalProgress,
  createGoal,
  deleteGoal,
  getGoals,
  getGoalSourceOptions,
  moveGoal,
  reopenGoal,
  updateGoal,
} from "../goal-service";

async function reset() {
  const db = await getDb();
  for (const t of ["goals", "goal_sources", "assets", "asset_allocations", "asset_value_history"]) {
    await db.runAsync(`DELETE FROM ${t}`);
  }
}

/** An account with one CASH allocation; returns the allocation id. */
async function cash(name: string, amount: number): Promise<number> {
  const a = await createAsset({ name, category: "CASH", amount });
  return (await getAllocations(a.id))[0].id;
}

const goal = (id: number, priority: number, target = 1000, status: Goal["status"] = "ACTIVE"): Goal => ({
  id,
  name: `g${id}`,
  icon: null,
  target_amount: target,
  target_date: null,
  note: null,
  folder: null,
  priority,
  status,
  completed_amount: null,
  completed_at: null,
  created_at: "2026-01-01",
  updated_at: null,
});
const src = (id: number, goal_id: number, allocation_id: number, earmark_amount: number | null): GoalSource => ({
  id,
  goal_id,
  allocation_id,
  earmark_amount,
});
const alloc = (value: number): BackingAllocation => ({ value, label: "x", account_id: 1, account_name: "Acc" });

describe("computeGoalProgress (pure)", () => {
  test("multiple sources add up", () => {
    const [g] = computeGoalProgress(
      [goal(1, 0, 5000)],
      [src(1, 1, 10, 1000), src(2, 1, 20, 500)],
      new Map([[10, alloc(4000)], [20, alloc(800)]]),
    );
    expect(g.current).toBe(1500);
    expect(g.progress).toBeCloseTo(0.3);
    expect(g.shortfall).toBe(0);
    expect(g.reached).toBe(false);
  });

  test("a shortfall on one source only affects that source", () => {
    const [g] = computeGoalProgress(
      [goal(1, 0, 5000)],
      [src(1, 1, 10, 1000), src(2, 1, 20, 500)],
      new Map([[10, alloc(4000)], [20, alloc(200)]]),
    );
    expect(g.sources.map((s) => s.backed)).toEqual([1000, 200]);
    expect(g.current).toBe(1200);
    expect(g.shortfall).toBe(300);
  });

  test("short allocation funds goals in priority order; the lowest priority loses first", () => {
    const goals = [goal(1, 1), goal(2, 0)]; // goal 2 is first in the list
    const sources = [src(1, 1, 10, 1500), src(2, 2, 10, 3000)];
    const [first, second] = computeGoalProgress(goals, sources, new Map([[10, alloc(4000)]]));
    expect(first.id).toBe(2);
    expect(first.current).toBe(3000);
    expect(second.current).toBe(1000);
    expect(second.shortfall).toBe(500);
  });

  test("spending within unreserved money changes no goal", () => {
    const sources = [src(1, 1, 10, 1000)];
    const before = computeGoalProgress([goal(1, 0)], sources, new Map([[10, alloc(3000)]]));
    const after = computeGoalProgress([goal(1, 0)], sources, new Map([[10, alloc(1000)]]));
    expect(before[0].current).toBe(1000);
    expect(after[0].current).toBe(1000);
  });

  test("'whatever is left' sources take the remainder after fixed reservations, even at higher priority", () => {
    const goals = [goal(1, 0), goal(2, 1)];
    const sources = [src(1, 1, 10, null), src(2, 2, 10, 700)];
    const [whole, fixed] = computeGoalProgress(goals, sources, new Map([[10, alloc(1000)]]));
    expect(fixed.current).toBe(700);
    expect(whole.current).toBe(300);
    expect(whole.shortfall).toBe(0);
  });

  test("missing and negative allocations back nothing", () => {
    const [g] = computeGoalProgress(
      [goal(1, 0)],
      [src(1, 1, 10, 500), src(2, 1, 99, 500)],
      new Map([[10, alloc(-200)]]),
    );
    expect(g.current).toBe(0);
    expect(g.shortfall).toBe(1000);
    expect(g.sources[1].missing).toBe(true);
  });

  test("progress is capped at 1 and a completed goal uses its frozen amount", () => {
    const done = { ...goal(2, 0, 1000, "COMPLETED"), completed_amount: 1000, completed_at: "2026-02-01" };
    const [active, completed] = computeGoalProgress(
      [goal(1, 0, 500), done],
      [src(1, 1, 10, null)],
      new Map([[10, alloc(900)]]),
    );
    expect(active.progress).toBe(1);
    expect(active.reached).toBe(true);
    expect(completed.current).toBe(1000);
    expect(completed.sources).toEqual([]);
  });
});

describe("goal-service against SQLite", () => {
  beforeEach(reset);

  test("create with two sources from different accounts, then spend from one", async () => {
    const maybank = await cash("Maybank", 4000);
    const asb = await cash("ASB", 800);
    const created = await createGoal({
      name: "Wedding",
      icon: "heart-outline",
      target_amount: 5000,
      sources: [
        { allocation_id: maybank, earmark_amount: 1000 },
        { allocation_id: asb, earmark_amount: 500 },
      ],
    });
    expect(created.current).toBe(1500);

    // Spend RM3,500 from Maybank: only RM500 is left there.
    await updateAllocation(maybank, { amount: 500 });
    const [g] = await getGoals();
    expect(g.current).toBe(1000);
    expect(g.shortfall).toBe(500);
    // The reservation itself is untouched.
    expect(g.sources.find((s) => s.allocation_id === maybank)!.earmark_amount).toBe(1000);
  });

  test("folders are freeform, trimmed, and can be changed or cleared", async () => {
    const g = await createGoal({ name: "Trip", target_amount: 100, folder: " Travel ", sources: [] });
    expect(g.folder).toBe("Travel");
    expect((await updateGoal(g.id, { folder: "Family" })).folder).toBe("Family");
    expect((await updateGoal(g.id, { folder: "" })).folder).toBeNull();
  });

  test("source options exclude the goal being edited and report free money", async () => {
    const a = await cash("Maybank", 3000);
    const g1 = await createGoal({ name: "A", target_amount: 1000, sources: [{ allocation_id: a, earmark_amount: 1000 }] });
    await createGoal({ name: "B", target_amount: 1000, sources: [{ allocation_id: a, earmark_amount: 1500 }] });
    const all = await getGoalSourceOptions();
    expect(all[0]).toMatchObject({ value: 3000, reserved_by_others: 2500, free: 500 });
    const editingA = await getGoalSourceOptions(g1.id);
    expect(editingA[0]).toMatchObject({ reserved_by_others: 1500, free: 1500 });
  });

  test("a line not counted in net worth or zakat can still back a goal", async () => {
    const acc = await createAsset({ name: "Joint" });
    const other = await addAllocation({ asset_id: acc.id, category: "CASH", amount: 900, is_zakatable: false, is_mine: false });
    expect(await getGoalSourceOptions()).toHaveLength(1);
    const goal = await createGoal({
      name: "X",
      target_amount: 1000,
      sources: [{ allocation_id: other.id, earmark_amount: 400 }],
    });
    expect(goal.current).toBe(400);
  });

  test("validation", async () => {
    const a = await cash("Maybank", 1000);
    await expect(createGoal({ name: " ", target_amount: 100, sources: [] })).rejects.toThrow("name");
    await expect(createGoal({ name: "X", target_amount: 0, sources: [] })).rejects.toThrow("target");
    await expect(
      createGoal({ name: "X", target_amount: 100, sources: [{ allocation_id: a, earmark_amount: -1 }] }),
    ).rejects.toThrow("more than 0");
    await expect(
      createGoal({
        name: "X",
        target_amount: 100,
        sources: [
          { allocation_id: a, earmark_amount: 10 },
          { allocation_id: a, earmark_amount: 20 },
        ],
      }),
    ).rejects.toThrow("once");
    // A goal with no sources yet is allowed.
    expect((await createGoal({ name: "Later", target_amount: 100, sources: [] })).current).toBe(0);
  });

  test("updateGoal replaces sources only when given", async () => {
    const a = await cash("A", 1000);
    const b = await cash("B", 1000);
    const g = await createGoal({ name: "X", target_amount: 2000, sources: [{ allocation_id: a, earmark_amount: 400 }] });
    const renamed = await updateGoal(g.id, { name: "Y" });
    expect(renamed.name).toBe("Y");
    expect(renamed.current).toBe(400);
    const moved = await updateGoal(g.id, { sources: [{ allocation_id: b, earmark_amount: null }] });
    expect(moved.sources.map((s) => s.allocation_id)).toEqual([b]);
    expect(moved.current).toBe(1000);
  });

  test("priority: new goals go last, moveGoal reorders, delete renumbers", async () => {
    const a = await cash("A", 1000);
    const g1 = await createGoal({ name: "1", target_amount: 1000, sources: [{ allocation_id: a, earmark_amount: 800 }] });
    const g2 = await createGoal({ name: "2", target_amount: 1000, sources: [{ allocation_id: a, earmark_amount: 800 }] });
    let goals = await getGoals();
    expect(goals.map((g) => [g.name, g.current])).toEqual([["1", 800], ["2", 200]]);

    await moveGoal(g2.id, -1);
    goals = await getGoals();
    expect(goals.map((g) => [g.name, g.current])).toEqual([["2", 800], ["1", 200]]);

    await moveGoal(g2.id, -1); // already first: no-op
    await deleteGoal(g2.id);
    goals = await getGoals();
    expect(goals).toHaveLength(1);
    expect(goals[0]).toMatchObject({ id: g1.id, priority: 0, current: 800 });
  });

  test("complete freezes the amount and releases the reservation; reopen puts it back last with no sources", async () => {
    const a = await cash("A", 1000);
    const wedding = await createGoal({ name: "Wedding", target_amount: 600, sources: [{ allocation_id: a, earmark_amount: 600 }] });
    const car = await createGoal({ name: "Car", target_amount: 1000, sources: [{ allocation_id: a, earmark_amount: 1000 }] });
    expect((await getGoals()).find((g) => g.id === car.id)!.current).toBe(400);

    const done = await completeGoal(wedding.id);
    expect(done).toMatchObject({ status: "COMPLETED", completed_amount: 600, current: 600, reached: true });
    // Car now gets the whole allocation.
    expect((await getGoals()).find((g) => g.id === car.id)!.current).toBe(1000);
    expect((await getGoals()).map((g) => g.id)).toEqual([car.id, wedding.id]);

    const reopened = await reopenGoal(wedding.id);
    expect(reopened).toMatchObject({ status: "ACTIVE", priority: 1, current: 0, sources: [] });
    await expect(updateGoal(car.id, { sources: [] })).resolves.toBeTruthy();
  });

  test("deleting an allocation or account removes its reservations", async () => {
    const a = await cash("A", 1000);
    const b = await createAsset({ name: "B", category: "CASH", amount: 500 });
    const bAlloc = (await getAllocations(b.id))[0].id;
    const g = await createGoal({
      name: "X",
      target_amount: 2000,
      sources: [
        { allocation_id: a, earmark_amount: 300 },
        { allocation_id: bAlloc, earmark_amount: 300 },
      ],
    });
    await deleteAllocation(a);
    expect((await getGoals())[0].sources.map((s) => s.allocation_id)).toEqual([bAlloc]);
    await deleteAsset(b.id);
    const [after] = await getGoals();
    expect(after.id).toBe(g.id);
    expect(after.sources).toEqual([]);
    expect(after.current).toBe(0);
  });

  test("live gold allocations back goals at the current gold price", async () => {
    const bar = await createAsset({ name: "Gold", category: "GOLD", quantity: 2, use_live_gold_price: true });
    const allocId = (await getAllocations(bar.id))[0].id;
    const g = await createGoal({ name: "Hajj", target_amount: 1000, sources: [{ allocation_id: allocId, earmark_amount: null }] });
    expect(g.current).toBe(600); // 2g x RM300
  });
});
