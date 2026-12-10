import { beforeAll, describe, expect, test } from "vitest";

// Runs only when MYSQL_TEST_URL is set (see test/shared/mysql-client.integration.test.ts).
// Several callers hit the same rows at once (two phones on one account). Balances are built from deltas and
// settlements are computed from a value that was read first, so each flow must hold a row lock between the read and the
// write. MariaDB 11.8 (snapshot isolation) hides some of these by aborting the stale write; MySQL 8 does not, so run this
// against both (MySQL 8: mysql:8.0 with --default-authentication-plugin=mysql_native_password).
const url = process.env.MYSQL_TEST_URL;
const d = url ? describe : describe.skip;

d("concurrent writes on the same rows", () => {
  let assets: typeof import("../../src/features/assets/assets.service");
  let txns: typeof import("../../src/features/transactions/transactions.service");
  let liab: typeof import("../../src/features/liabilities/liabilities.service");
  let rec: typeof import("../../src/features/recurring/recurring.service");
  let goals: typeof import("../../src/features/goals/goals.service");
  let query: typeof import("../../src/shared/db").query;
  const user = "conc-" + Date.now();
  const N = 6;

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    const { runMigrations } = await import("../../src/shared/migrate");
    await runMigrations();
    assets = await import("../../src/features/assets/assets.service");
    txns = await import("../../src/features/transactions/transactions.service");
    liab = await import("../../src/features/liabilities/liabilities.service");
    rec = await import("../../src/features/recurring/recurring.service");
    goals = await import("../../src/features/goals/goals.service");
    query = (await import("../../src/shared/db")).query;
  });

  async function account(amount: number): Promise<{ asset: number; line: number }> {
    const a = await assets.createAccount(user, { name: "Bank " + Math.random(), category: "cash", amount, label: "Main" });
    const asset = a?.id as number;
    return { asset, line: (await assets.listAccountAllocations(user, asset))[0].id as number };
  }
  async function amountOf(line: number): Promise<number> {
    return (await assets.listAllocations(user)).find((r) => r.id === line)?.amount as number;
  }
  async function expense(line: number, amount: number): Promise<number> {
    const t = await txns.create(user, { type: "expense", amount, category: "bills", allocation_id: line, occurred_at: "2026-01-15T08:00:00.000Z" });
    return t?.id as number;
  }
  async function race<T>(n: number, fn: (i: number) => Promise<T>): Promise<PromiseSettledResult<T>[]> {
    return Promise.allSettled(Array.from({ length: n }, (_, i) => fn(i)));
  }
  const ok = (r: PromiseSettledResult<unknown>[]) => r.filter((x) => x.status === "fulfilled").length;

  test("deleting the same transaction from several phones gives the money back once", async () => {
    const { line } = await account(1000);
    const t = await expense(line, 100);
    expect(await amountOf(line)).toBe(900);
    await race(N, () => txns.remove(user, t));
    expect(await amountOf(line)).toBe(1000);
  });

  test("editing the same transaction at once leaves the balance matching the final amount", async () => {
    const { line } = await account(1000);
    const t = await expense(line, 100);
    await race(N, (i) => txns.update(user, t, { amount: 10 * (i + 1) }));
    const final = (await txns.getById(user, t))?.amount as number;
    expect(await amountOf(line)).toBe(1000 - final);
  });

  test("Pay now several times at once pays a debt down by every payment", async () => {
    const { asset, line } = await account(5000);
    const debt = (await liab.create(user, { category: "loan", name: "Car", total_balance: 1000, monthly_payment: 100 }))?.id as number;
    const r = await race(N, () => liab.pay(user, debt, { amount: 100, asset_id: asset, paid_at: "2026-01-20T08:00:00.000Z" }));
    expect(ok(r)).toBe(N);
    expect((await liab.getById(user, debt))?.total_balance).toBe(1000 - 100 * N);
    expect(await amountOf(line)).toBe(5000 - 100 * N);
    const pays = (await query("SELECT COUNT(*) AS c FROM liability_payments WHERE liability_id = ? AND user_id = ?", [debt, user])) as { c: number }[];
    expect(Number(pays[0].c)).toBe(N);
  });

  test("matching one expense to a debt from several phones counts it once", async () => {
    const { line } = await account(1000);
    const debt = (await liab.create(user, { category: "loan", name: "Loan", total_balance: 1000, monthly_payment: 100 }))?.id as number;
    const t = await expense(line, 100);
    const r = await race(N, () => liab.applyMatch(user, t, debt));
    expect(ok(r)).toBe(1);
    expect((await liab.getById(user, debt))?.total_balance).toBe(900);
    const pays = (await query("SELECT COUNT(*) AS c FROM liability_payments WHERE transaction_id = ? AND user_id = ?", [t, user])) as { c: number }[];
    expect(Number(pays[0].c)).toBe(1);
  });

  test("undoing one match from several phones gives the balance back once", async () => {
    const { line } = await account(1000);
    const debt = (await liab.create(user, { category: "loan", name: "Loan2", total_balance: 1000, monthly_payment: 100 }))?.id as number;
    const t = await expense(line, 100);
    await liab.applyMatch(user, t, debt);
    expect((await liab.getById(user, debt))?.total_balance).toBe(900);
    await race(N, () => liab.undoMatch(user, t));
    expect((await liab.getById(user, debt))?.total_balance).toBe(1000);
  });

  test("moving money between lines at once never takes a line below what it holds", async () => {
    const { asset, line } = await account(100);
    const second = (await assets.addAllocation(user, { asset_id: asset, category: "cash", amount: 5, label: "Second" }))?.id as number;
    const r = await race(3, () => assets.moveBetweenAllocations(user, line, second, 80));
    expect(ok(r)).toBe(1);
    expect(await amountOf(line)).toBe(20);
    expect(await amountOf(second)).toBe(85);
  });

  test("setting an account total from several phones lands on that total", async () => {
    const { asset, line } = await account(100);
    await race(N, () => assets.setAccountTotal(user, asset, 500, line));
    const lines = await assets.listAccountAllocations(user, asset);
    expect(lines.reduce((s, l) => s + (l.amount as number), 0)).toBe(500);
  });

  test("recording a repeat from several phones records it once and moves it on once", async () => {
    const { line } = await account(1000);
    const seed = await expense(line, 10);
    const r0 = await rec.create(user, { transaction_id: seed, frequency: "MONTHLY" });
    const id = r0?.id as number;
    const due = r0?.next_due as string;
    const before = await amountOf(line);
    const r = await race(N, () => rec.record(user, id));
    expect(ok(r)).toBe(1);
    expect(await amountOf(line)).toBe(before - 10);
    const made = (await query("SELECT COUNT(*) AS c FROM transactions WHERE recurring_id = ? AND user_id = ? AND id <> ?", [id, user, seed])) as { c: number }[];
    expect(Number(made[0].c)).toBe(1);
    expect((await rec.getById(user, id))?.next_due).not.toBe(due);
  });

  test("each account keeps exactly one default line when lines are added and removed at once", async () => {
    const { asset } = await account(100);
    await race(N, (i) => assets.addAllocation(user, { asset_id: asset, category: "cash", amount: 1 + i, label: "L" + i }));
    let lines = await assets.listAccountAllocations(user, asset);
    expect(lines.filter((l) => l.is_default === 1).length).toBe(1);
    const dflt = lines.find((l) => l.is_default === 1)?.id as number;
    await race(3, () => assets.deleteAllocation(user, dflt));
    lines = await assets.listAccountAllocations(user, asset);
    expect(lines.filter((l) => l.is_default === 1).length).toBe(1);
  });

  test("goals created and moved at once keep priorities 0..n-1 with no duplicates", async () => {
    const own = user + "-goals";
    const r = await race(N, (i) => goals.create(own, { name: "G" + i, target_amount: 100 + i }));
    expect(ok(r)).toBe(N);
    // Right after the creates, before any move renumbers them.
    const made = (await query("SELECT priority FROM goals WHERE user_id = ? AND status = 'ACTIVE' ORDER BY priority", [own])) as { priority: number }[];
    expect(made.map((x) => x.priority)).toEqual(Array.from({ length: N }, (_, k) => k));
    const ids = (await goals.list(own)).map((g) => g.id as number);
    await race(N, (i) => goals.move(own, ids[i % ids.length], { direction: i % 2 === 0 ? -1 : 1 }));
    const rows = (await query("SELECT priority FROM goals WHERE user_id = ? AND status = 'ACTIVE' ORDER BY priority", [own])) as { priority: number }[];
    expect(rows.map((x) => x.priority)).toEqual(Array.from({ length: N }, (_, k) => k));
  });
});
