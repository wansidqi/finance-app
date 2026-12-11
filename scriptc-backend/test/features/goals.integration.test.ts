import { beforeAll, describe, expect, test } from "vitest";
import { computeGoalProgress } from "../../src/features/goals/goals.progress";

const g = (id: number, priority: number, target: number, status = "ACTIVE") => ({ id, priority, target_amount: target, status, completed_amount: null, completed_at: null });
const s = (id: number, goal: number, alloc: number, earmark: number | null) => ({ id, goal_id: goal, allocation_id: alloc, earmark_amount: earmark });
const alloc = (value: number) => ({ value, label: "L", account_id: 1, account_name: "A", category: "CASH" });

describe("computeGoalProgress (pure)", () => {
  test("fixed reservations are filled first by priority, then 'whatever is left'", () => {
    const out = computeGoalProgress(
      [g(1, 0, 100), g(2, 1, 100), g(3, 2, 100)],
      [s(1, 3, 10, null), s(2, 1, 10, 60), s(3, 2, 10, 60)],
      new Map([[10, alloc(100)]]),
    );
    const by = (id: number) => out.find((x) => x.id === id)!;
    expect(by(1).current).toBe(60);
    expect(by(2).current).toBe(40);
    expect(by(2).shortfall).toBe(20);
    expect(by(3).current).toBe(0);
  });

  test("a missing allocation backs nothing; completed goals are frozen", () => {
    const out = computeGoalProgress(
      [g(1, 0, 50), { ...g(2, 1, 80, "COMPLETED"), completed_amount: 80, completed_at: "2026-01-01T00:00:00.000Z" }],
      [s(1, 1, 99, 50)],
      new Map(),
    );
    expect(out[0].sources).toMatchObject([{ missing: true, backed: 0, shortfall: 50 }]);
    expect(out[0].reached).toBe(false);
    expect(out[1]).toMatchObject({ id: 2, current: 80, progress: 1, reached: true });
  });
});

const url = process.env.MYSQL_TEST_URL;
const d = url ? describe : describe.skip;

d("goals against a database", () => {
  let goals: typeof import("../../src/features/goals/goals.service");
  let assets: typeof import("../../src/features/assets/assets.service");
  let txns: typeof import("../../src/features/transactions/transactions.service");
  const user = "goal-" + Date.now();

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    const { runMigrations } = await import("../../src/shared/migrate");
    await runMigrations();
    goals = await import("../../src/features/goals/goals.service");
    assets = await import("../../src/features/assets/assets.service");
    txns = await import("../../src/features/transactions/transactions.service");
  });

  test("progress follows the account; complete freezes it; reopen goes to the bottom", async () => {
    const acct = await assets.createAccount(user, { name: "Save", category: "cash", amount: 300, label: "Main" });
    const line = (await assets.listAccountAllocations(user, acct?.id as number))[0].id as number;

    await expect(goals.create(user, { name: " ", target_amount: 10 })).rejects.toThrow(/name/);
    await expect(goals.create(user, { name: "x", target_amount: 0 })).rejects.toThrow(/more than 0/);
    await expect(goals.create(user, { name: "x", target_amount: 5, sources: [{ allocation_id: 999999 }] })).rejects.toThrow(/not found/);
    await expect(goals.create(user, { name: "x", target_amount: 5, sources: [{ allocation_id: line }, { allocation_id: line }] })).rejects.toThrow(/added to a goal once/);

    const a = await goals.create(user, { name: "Trip", target_amount: 200, folder: " Travel ", sources: [{ allocation_id: line, earmark_amount: 150 }] });
    const b = await goals.create(user, { name: "Laptop", target_amount: 400, sources: [{ allocation_id: line }] });
    expect(a).toMatchObject({ priority: 0, current: 150, shortfall: 0, reached: false, folder: "Travel" });
    expect(b).toMatchObject({ priority: 1, current: 150, folder: null });

    const opts = await goals.sourceOptions(user, null);
    expect(opts.find((o) => o.allocation_id === line)).toMatchObject({ value: 300, reserved_by_others: 150, free: 150 });
    expect((await goals.sourceOptions(user, a?.id as number)).find((o) => o.allocation_id === line)?.free).toBe(300);

    await txns.create(user, { type: "expense", amount: 200, category: "x", allocation_id: line });
    const after = await goals.getById(user, a?.id as number);
    expect(after).toMatchObject({ current: 100, shortfall: 50 });
    expect((await goals.getById(user, b?.id as number))?.current).toBe(0);

    const moved = await goals.move(user, b?.id as number, { direction: -1 });
    expect(moved.map((x) => x.name)).toEqual(["Laptop", "Trip"]);
    await expect(goals.move(user, b?.id as number, { direction: 2 })).rejects.toThrow(/direction/);

    const done = await goals.complete(user, a?.id as number);
    expect(done).toMatchObject({ status: "COMPLETED", current: 100, sources: [] });
    expect((await goals.list(user)).map((x) => x.name)).toEqual(["Laptop", "Trip"]);
    await expect(goals.update(user, a?.id as number, { sources: [] })).rejects.toThrow(/reopen/);

    const re = await goals.reopen(user, a?.id as number);
    expect(re).toMatchObject({ status: "ACTIVE", priority: 1, current: 0, completed_at: null });

    const patched = await goals.update(user, b?.id as number, { name: "Laptop 2", folder: " Family ", sources: [] });
    expect(patched).toMatchObject({ name: "Laptop 2", current: 0, sources: [], folder: "Family" });

    await goals.remove(user, b?.id as number);
    expect((await goals.getById(user, a?.id as number))?.priority).toBe(0);
    expect(await goals.getById("other", a?.id as number)).toBeNull();
  });
});
