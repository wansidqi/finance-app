import { beforeAll, describe, expect, test } from "vitest";

// Runs only when MYSQL_TEST_URL is set (see test/shared/mysql-client.integration.test.ts).
const url = process.env.MYSQL_TEST_URL;
const d = url ? describe : describe.skip;

d("reminders, commitments and Pay now", () => {
  let reminders: typeof import("../../src/features/reminders/reminders.service");
  let liab: typeof import("../../src/features/liabilities/liabilities.service");
  let txns: typeof import("../../src/features/transactions/transactions.service");
  let assets: typeof import("../../src/features/assets/assets.service");
  const user = "liab-" + Date.now();

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    const { runMigrations } = await import("../../src/shared/migrate");
    await runMigrations();
    reminders = await import("../../src/features/reminders/reminders.service");
    liab = await import("../../src/features/liabilities/liabilities.service");
    txns = await import("../../src/features/transactions/transactions.service");
    assets = await import("../../src/features/assets/assets.service");
  });

  test("an overdue recurring reminder rolls forward; a one-time one stays", async () => {
    const monthly = await reminders.create(user, { name: "Rent", recurrence: "monthly", next_due_date: "2020-01-31T00:00:00.000Z" });
    const once = await reminders.create(user, { name: "Once", recurrence: "one_time", next_due_date: "2020-01-31T00:00:00.000Z" });
    const rows = await reminders.list(user);
    const m = rows.find((r) => r.id === monthly?.id);
    const o = rows.find((r) => r.id === once?.id);
    expect(new Date(m?.next_due_date as string).getTime()).toBeGreaterThan(Date.now() - 86400000);
    expect(m?.is_overdue).toBe(false);
    expect(o?.next_due_date).toBe("2020-01-31T00:00:00.000Z");
    expect(o?.is_overdue).toBe(true);
  });

  test("reminder validation and custom notification offsets", async () => {
    await expect(reminders.create(user, { name: "x", recurrence: "fortnightly", next_due_date: "2030-01-01" })).rejects.toThrow(/recurrence/);
    await expect(reminders.create(user, { name: "x", next_due_date: "not a date" })).rejects.toThrow(/date/);
    const r = await reminders.create(user, { name: "Custom", next_due_date: "2030-01-01", notification_mode: "custom", notification_offsets_days: [1, 7, 7, -3], notification_hour: 30 });
    expect(r?.notification_offsets_days).toEqual([7, 1, 0]);
    expect(r?.notification_hour).toBe(23);
    const s = await reminders.putReminderNotificationSettings(user, { mode: "custom", offsets_days: [2, 5], hour: 8, minute: 30 });
    expect(s).toEqual({ mode: "custom", offsets_days: [5, 2], hour: 8, minute: 30 });
    expect((await reminders.getReminderNotificationSettings("someone-new")).mode).toBe("default");
  });

  test("COMPLETED reminders and category-less liabilities are accepted, like the device", async () => {
    const r = await reminders.create(user, { name: "Done", next_due_date: "2030-01-01" });
    const done = await reminders.update(user, r?.id as number, { status: "COMPLETED" });
    expect(done?.status).toBe("COMPLETED");
    await expect(reminders.update(user, r?.id as number, { status: "BOGUS" })).rejects.toThrow(/status/);
    const l = await liab.create(user, { name: "No category", total_balance: 10 });
    expect(l?.category).toBe("");
  });

  let accountId = 0;
  let lineId = 0;
  async function lineAmount(): Promise<number> {
    return (await assets.listAllocations(user)).find((r) => r.id === lineId)?.amount as number;
  }

  test("a commitment creates and drops its monthly reminder", async () => {
    const acct = await assets.createAccount(user, { name: "Bank", category: "cash", amount: 500, label: "Main" });
    accountId = acct?.id as number;
    lineId = (await assets.listAccountAllocations(user, accountId))[0].id as number;
    const l = await liab.create(user, { category: "loan", name: "Car", total_balance: 1000, monthly_payment: 300, reminder_due_date: "2031-05-10T00:00:00.000Z" });
    expect(l?.remaining_month).toBe(4);
    expect(l?.reminder_due_date).toBe("2031-05-10T00:00:00.000Z");
    expect(l?.reminder_status).toBe("ACTIVE");
    const dropped = await liab.update(user, l?.id as number, { reminder_due_date: null });
    expect(dropped?.reminder_id).toBeNull();
    expect(dropped?.reminder_due_date).toBeNull();
    await liab.remove(user, l?.id as number);
    expect(await liab.getById(user, l?.id as number)).toBeNull();
  });

  test("Pay now settles a debt; edits and deletes take it back exactly", async () => {
    const l = await liab.create(user, { category: "loan", name: "Loan", total_balance: 1000, monthly_payment: 100, reminder_due_date: "2031-05-10T00:00:00.000Z" });
    const id = l?.id as number;

    const t = await liab.pay(user, id, { amount: 300, asset_id: accountId });
    const tid = t?.id as number;
    expect(t).toMatchObject({ type: "expense", category: "debt", description: "Loan", amount: 300, allocation_id: lineId, liability_id: id });
    expect(await lineAmount()).toBe(200);
    expect((await liab.getById(user, id))?.total_balance).toBe(700);
    expect((await liab.getById(user, id))?.pay_from_asset_id).toBe(accountId);
    expect((await liab.listLiabilityPayments(user)).length).toBeGreaterThanOrEqual(1);

    await txns.update(user, tid, { amount: 400 });
    expect(await lineAmount()).toBe(100);
    expect((await liab.getById(user, id))?.total_balance).toBe(600);

    await txns.update(user, tid, { type: "income" });
    expect((await liab.getById(user, id))?.total_balance).toBe(1000);
    expect((await txns.getById(user, tid))?.liability_id).toBeNull();
    expect(await lineAmount()).toBe(900);
    await txns.remove(user, tid);
    expect(await lineAmount()).toBe(500);

    // Paid in full closes the debt and pauses its reminder; deleting the payment reopens both.
    const full = await liab.pay(user, id, { amount: 1000, asset_id: accountId });
    const closed = await liab.getById(user, id);
    expect(closed?.status).toBe("INACTIVE");
    expect(closed?.total_balance).toBe(0);
    expect(closed?.reminder_status).toBe("PAUSED");
    expect((await liab.list(user)).some((x) => x.id === id)).toBe(false);
    await txns.remove(user, full?.id as number);
    const reopened = await liab.getById(user, id);
    expect(reopened).toMatchObject({ status: "ACTIVE", total_balance: 1000, reminder_status: "ACTIVE" });
    expect(await lineAmount()).toBe(500);
  });

  test("a commitment without a balance only logs the payment; others cannot pay it", async () => {
    const l = await liab.create(user, { category: "Commitment", name: "Rent", monthly_payment: 800 });
    const t = await liab.pay(user, l?.id as number, { amount: 800 });
    expect(t).toMatchObject({ category: "bills", description: "Rent", allocation_id: null });
    expect((await liab.getById(user, l?.id as number))?.total_balance).toBe(0);
    await expect(liab.pay(user, l?.id as number, { amount: 0 })).rejects.toThrow(/greater than zero/);
    expect(await liab.pay("someone-else", l?.id as number, { amount: 5 })).toBeNull();
    await txns.remove(user, t?.id as number);
  });
});
