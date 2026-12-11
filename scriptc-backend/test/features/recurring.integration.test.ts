import { beforeAll, describe, expect, test } from "vitest";

// Runs only when MYSQL_TEST_URL is set (see test/shared/mysql-client.integration.test.ts).
const url = process.env.MYSQL_TEST_URL;
const d = url ? describe : describe.skip;

d("repeating transactions", () => {
  let rec: typeof import("../../src/features/recurring/recurring.service");
  let txns: typeof import("../../src/features/transactions/transactions.service");
  let assets: typeof import("../../src/features/assets/assets.service");
  const user = "rec-" + Date.now();

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    const { runMigrations } = await import("../../src/shared/migrate");
    await runMigrations();
    rec = await import("../../src/features/recurring/recurring.service");
    txns = await import("../../src/features/transactions/transactions.service");
    assets = await import("../../src/features/assets/assets.service");
  });

  test("month maths keeps the day and clamps short months", () => {
    expect(rec.nextMonthly("2026-01-31", 31)).toBe("2026-02-28");
    expect(rec.nextMonthly("2026-02-28", 31)).toBe("2026-03-31");
    expect(rec.nextMonthly("2026-12-15", 15)).toBe("2027-01-15");
    expect(rec.nextDue("2026-12-30", "DAILY", 30)).toBe("2026-12-31");
    expect(rec.nextDue("2026-12-30", "WEEKLY", 30)).toBe("2027-01-06");
    expect(rec.missedCount("2026-01-01", "DAILY", 1, "2026-01-03")).toBe(3);
    expect(rec.missedCount("2026-02-01", "DAILY", 1, "2026-01-03")).toBe(0);
  });

  test("create from a transaction, record it, skip, stop", async () => {
    const acct = await assets.createAccount(user, { name: "Bank", category: "cash", amount: 1000 });
    const line = (await assets.listAccountAllocations(user, acct?.id as number))[0].id as number;
    const amountNow = async () => (await assets.listAllocations(user)).find((r) => r.id === line)?.amount as number;

    const t = await txns.create(user, { type: "expense", amount: 50, category: "bills", description: "Netflix", allocation_id: line, occurred_at: "2026-01-31T08:00:00.000Z" });
    expect(await amountNow()).toBe(950);

    const r = await rec.create(user, { transaction_id: t?.id, frequency: "MONTHLY" });
    expect(r).toMatchObject({ next_due: "2026-02-28", day_of_month: 31, frequency: "MONTHLY", status: "ACTIVE" });
    expect((await txns.getById(user, t?.id as number))?.recurring_id).toBe(r?.id);
    await expect(rec.create(user, { transaction_id: t?.id, frequency: "YEARLY" })).rejects.toThrow(/frequency/);
    await expect(rec.create(user, { transaction_id: 999999999 })).rejects.toThrow(/not found/);

    expect((await rec.due(user, "2026-02-27")).length).toBe(0);
    expect((await rec.due(user, "2026-02-28")).length).toBe(1);
    await expect(rec.due(user, "02/28")).rejects.toThrow(/X-Today/);

    const made = await rec.record(user, r?.id as number);
    expect(made).toMatchObject({ type: "expense", amount: 50, description: "Netflix", allocation_id: line, recurring_id: r?.id, occurred_at: "2026-02-28T12:00:00.000Z" });
    expect(await amountNow()).toBe(900);
    expect((await rec.getById(user, r?.id as number))?.next_due).toBe("2026-03-31");

    const skipped = await rec.skip(user, r?.id as number, {}, undefined);
    expect(skipped?.next_due).toBe("2026-04-30");
    const all = await rec.skip(user, r?.id as number, { all: true }, "2026-07-01");
    expect(all?.next_due).toBe("2026-07-31");
    expect(await amountNow()).toBe(900);

    const edited = await rec.update(user, r?.id as number, { amount: 60, frequency: "WEEKLY", next_due: "2026-07-10", category: "bills" });
    expect(edited).toMatchObject({ amount: 60, frequency: "WEEKLY", next_due: "2026-07-10", day_of_month: 10 });
    await expect(rec.update(user, r?.id as number, { next_due: "10/07" })).rejects.toThrow(/next_due/);
    await expect(rec.update(user, r?.id as number, { type: "transfer", allocation_id: line, to_allocation_id: line })).rejects.toThrow(/two different/);
    await expect(rec.update("other", r?.id as number, { amount: 1 })).resolves.toBeNull();

    const stopped = await rec.stop(user, r?.id as number);
    expect(stopped?.status).toBe("STOPPED");
    expect((await rec.list(user)).length).toBe(0);

    // Recording a stopped repeat (device parity): the transaction is still made and
    // applied, next_due advances one step, but the repeat stays STOPPED and unlisted.
    const madeAfterStop = await rec.record(user, r?.id as number);
    expect(madeAfterStop).toMatchObject({ type: "expense", amount: 60, category: "bills", allocation_id: line, recurring_id: r?.id, occurred_at: "2026-07-10T12:00:00.000Z" });
    expect(await amountNow()).toBe(840);
    const afterStopRecord = await rec.getById(user, r?.id as number);
    expect(afterStopRecord?.status).toBe("STOPPED");
    expect(afterStopRecord?.next_due).toBe("2026-07-17");
    expect((await rec.list(user)).length).toBe(0);
    expect((await rec.due(user, "2026-07-17")).length).toBe(0);
    expect((await txns.getById(user, madeAfterStop?.id as number))?.recurring_id).toBe(r?.id);

    // Skipping/editing a stopped repeat also follows the device: allowed, status untouched.
    const editedStopped = await rec.update(user, r?.id as number, { amount: 70 });
    expect(editedStopped).toMatchObject({ amount: 70, status: "STOPPED", next_due: "2026-07-17" });
    const skippedStopped = await rec.skip(user, r?.id as number, {}, undefined);
    expect(skippedStopped).toMatchObject({ status: "STOPPED", next_due: "2026-07-24" });

    expect(await rec.record("other", r?.id as number)).toBeNull();
    expect((await txns.getById(user, made?.id as number))?.recurring_id).toBe(r?.id);
  });
});
