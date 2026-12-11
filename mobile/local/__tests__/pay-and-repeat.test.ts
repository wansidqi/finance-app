/**
 * Pay now on a commitment, monthly repeats, and keeping one payment once when
 * its bank alert is captured too. Against real SQLite (node:sqlite).
 */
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
jest.mock("../reminder-service", () => ({
  advanceOverdueRecurringReminders: async () => {},
  createReminder: async () => ({ id: 1 }),
  deleteReminder: async () => {},
  pauseReminder: async () => {},
  updateReminder: async () => {},
}));

import type { CapturedEvent } from "@/modules/transaction-capture";
import { createAsset, getAllocations } from "../asset-service";
import { parseCapturedEvent } from "../capture-parser";
import { recordCapture } from "../capture-recorder";
import { payLiability } from "../commitment-payment";
import { getDb } from "../db";
import { createLiability, getLiabilityById } from "../liability-service";
import { getDueRepeats, missedCount, nextDue, nextMonthly, recordRepeat, repeatMonthly, repeatTransaction, skipRepeat, stopRepeat, getRepeats, updateRepeat } from "../recurring-service";
import { createTransaction, getAllTransactions, getTransactionById } from "../transaction-service";

async function reset() {
  const db = await getDb();
  for (const table of [
    "assets",
    "asset_allocations",
    "asset_value_history",
    "transactions",
    "pending_transactions",
    "capture_account_rules",
    "liabilities",
    "liability_payments",
    "recurring_transactions",
  ]) {
    await db.runAsync(`DELETE FROM ${table}`);
  }
}

/** A cash account with one allocation. */
async function account(name: string, amount: number, platform?: string) {
  const a = await createAsset({ name, platform, category: "CASH", amount });
  return { asset: a.id, line: (await getAllocations(a.id))[0].id };
}

async function balance(line: number): Promise<number> {
  const db = await getDb();
  return (await db.getFirstAsync<{ amount: number }>("SELECT amount FROM asset_allocations WHERE id = ?", line))!.amount;
}

async function capture(app: string, label: string, text: string, at: string) {
  const event: CapturedEvent = {
    id: "e",
    source: "android_notification",
    app,
    appLabel: label,
    title: label,
    text,
    postedAt: Date.parse(at),
  };
  return recordCapture(event.source, parseCapturedEvent(event)!);
}

beforeEach(reset);

describe("Pay now", () => {
  test("records an expense from the chosen account and remembers it", async () => {
    const cimb = await account("CIMB Current", 1000, "CIMB");
    const rent = await createLiability({ name: "Rent", category: "commitment", total_balance: 0, monthly_payment: 800 });

    const t = await payLiability(rent.id, { amount: 800, assetId: cimb.asset, paidAt: "2026-12-05T04:00:00.000Z" });
    expect(t).toMatchObject({ type: "expense", amount: 800, category: "bills", description: "Rent", allocation_id: cimb.line, liability_id: rent.id });
    expect(await balance(cimb.line)).toBe(200);
    expect((await getLiabilityById(rent.id))!).toMatchObject({ pay_from_asset_id: cimb.asset, status: "ACTIVE" });
  });

  test("a debt is paid down, and closed at zero", async () => {
    const maybank = await account("Maybank Savings", 5000, "Maybank");
    const card = await createLiability({ name: "Credit Card", category: "debt", total_balance: 500, monthly_payment: 300 });

    const t = await payLiability(card.id, { amount: 300, assetId: maybank.asset });
    expect(t.category).toBe("debt");
    expect((await getLiabilityById(card.id))!.total_balance).toBe(200);
    await payLiability(card.id, { amount: 200, assetId: maybank.asset });
    expect((await getLiabilityById(card.id))!).toMatchObject({ total_balance: 0, status: "INACTIVE" });
    expect(await balance(maybank.line)).toBe(4500);
  });

  test("with no account, it is recorded but moves no balance", async () => {
    const maybank = await account("Maybank Savings", 1000, "Maybank");
    const rent = await createLiability({ name: "Rent", category: "commitment", total_balance: 0, monthly_payment: 800 });
    const t = await payLiability(rent.id, { amount: 800, assetId: null });
    expect(t.allocation_id).toBeNull();
    expect(await balance(maybank.line)).toBe(1000);
  });

  test("the bank alert captured first becomes the payment, not a second one", async () => {
    const cimb = await account("CIMB Current", 1000, "CIMB");
    const rent = await createLiability({ name: "Rent", category: "commitment", total_balance: 0, monthly_payment: 800 });
    const alert = await capture("com.cimb.octo", "CIMB OCTO", "You have transferred RM800.00 to EN AHMAD.", "2026-12-05T03:00:00.000Z");
    expect(await balance(cimb.line)).toBe(200);

    const t = await payLiability(rent.id, { amount: 800, assetId: cimb.asset, paidAt: "2026-12-05T04:00:00.000Z" });
    expect(t.id).toBe(alert!.id);
    expect(t).toMatchObject({ description: "Rent", category: "bills", liability_id: rent.id });
    expect(await getAllTransactions()).toHaveLength(1);
    expect(await balance(cimb.line)).toBe(200);
  });

  test("the bank alert arriving after Pay now confirms it, not a second one", async () => {
    const cimb = await account("CIMB Current", 1000, "CIMB");
    const rent = await createLiability({ name: "Rent", category: "commitment", total_balance: 0, monthly_payment: 800 });
    const t = await payLiability(rent.id, { amount: 800, assetId: cimb.asset, paidAt: "2026-12-05T04:00:00.000Z" });

    expect(await capture("com.cimb.octo", "CIMB OCTO", "You have transferred RM800.00 to EN AHMAD.", "2026-12-06T01:00:00.000Z")).toBeNull();
    expect(await getAllTransactions()).toHaveLength(1);
    expect(await getTransactionById(t.id)).toMatchObject({ capture_source: "android_notification" });
    expect(await balance(cimb.line)).toBe(200);
    // A second RM800 later on is a real second payment.
    await capture("com.cimb.octo", "CIMB OCTO", "You have transferred RM800.00 to EN AHMAD.", "2026-12-06T02:00:00.000Z");
    expect(await getAllTransactions()).toHaveLength(2);
  });

  test("an alert from another account is not this payment", async () => {
    const cimb = await account("CIMB Current", 1000, "CIMB");
    const maybank = await account("Maybank Savings", 1000, "Maybank");
    const rent = await createLiability({ name: "Rent", category: "commitment", total_balance: 0, monthly_payment: 800 });
    await payLiability(rent.id, { amount: 800, assetId: cimb.asset, paidAt: "2026-12-05T04:00:00.000Z" });
    await capture("com.maybank2u.life", "MAE", "You have transferred RM800.00 to SOMEONE.", "2026-12-05T05:00:00.000Z");
    expect(await getAllTransactions()).toHaveLength(2);
    expect(await balance(maybank.line)).toBe(200);
  });
});

describe("monthly repeats", () => {
  test("next month, same day; a 31st falls on a shorter month's last day", () => {
    expect(nextMonthly("2026-12-25", 25)).toBe("2027-01-25");
    expect(nextMonthly("2027-01-31", 31)).toBe("2027-02-28");
    expect(nextMonthly("2027-02-28", 31)).toBe("2027-03-31");
  });

  test("due on its day, recorded with one tap, then due next month", async () => {
    const maybank = await account("Maybank Savings", 1000, "Maybank");
    const salary = await createTransaction({
      type: "income",
      amount: 3000,
      description: "Salary",
      category: "salary",
      allocation_id: maybank.line,
      occurred_at: new Date(2026, 10, 25, 12).toISOString(),
    });
    const r = await repeatMonthly(salary);
    expect(r).toMatchObject({ day_of_month: 25, next_due: "2026-12-25" });
    expect((await getTransactionById(salary.id))!.recurring_id).toBe(r.id);

    expect(await getDueRepeats("2026-12-24")).toHaveLength(0);
    expect(await getDueRepeats("2026-12-25")).toHaveLength(1);

    const t = await recordRepeat(r.id);
    expect(t).toMatchObject({ type: "income", amount: 3000, category: "salary", recurring_id: r.id });
    expect(new Date(t.occurred_at).getDate()).toBe(25);
    expect(await balance(maybank.line)).toBe(7000);
    expect((await getRepeats())[0].next_due).toBe("2027-01-25");
    expect(await getDueRepeats("2026-12-31")).toHaveLength(0);
  });

  test("editing changes the fields, and a new next-due date sets the monthly day", async () => {
    const maybank = await account("Maybank Savings", 1000, "Maybank");
    const sub = await createTransaction({
      type: "expense",
      amount: 50,
      description: "Gym",
      allocation_id: maybank.line,
      occurred_at: new Date(2026, 10, 3, 12).toISOString(),
    });
    const r = await repeatMonthly(sub);
    const edited = await updateRepeat(r.id, {
      amount: 75,
      description: "Gym Plus",
      frequency: "WEEKLY",
      next_due: "2026-11-10",
    });
    expect(edited).toMatchObject({
      amount: 75,
      description: "Gym Plus",
      frequency: "WEEKLY",
      next_due: "2026-11-10",
      day_of_month: 10,
    });

    const monthly = await updateRepeat(r.id, { frequency: "MONTHLY", next_due: "2026-11-28" });
    expect(monthly).toMatchObject({ frequency: "MONTHLY", next_due: "2026-11-28", day_of_month: 28 });
  });

  test("skipping moves it on without recording; stopping ends it", async () => {
    const maybank = await account("Maybank Savings", 1000, "Maybank");
    const sub = await createTransaction({
      type: "expense",
      amount: 50,
      description: "Gym",
      allocation_id: maybank.line,
      occurred_at: new Date(2026, 10, 3, 12).toISOString(),
    });
    const r = await repeatMonthly(sub);
    await skipRepeat(r.id);
    expect((await getRepeats())[0].next_due).toBe("2027-01-03");
    expect(await getAllTransactions()).toHaveLength(1);
    await stopRepeat(r.id);
    expect(await getRepeats()).toHaveLength(0);
  });

  test("a repeating transfer: its two alerts are this transfer, not new spending and income", async () => {
    const maybank = await account("Maybank Savings", 1000, "Maybank");
    const tng = await account("Touch 'n Go eWallet", 100, "Touch 'n Go");
    const first = await createTransaction({
      type: "transfer",
      amount: 100,
      description: "Parents",
      allocation_id: maybank.line,
      to_allocation_id: tng.line,
      occurred_at: new Date(2026, 10, 1, 12).toISOString(),
    });
    const r = await repeatMonthly(first);
    const t = await recordRepeat(r.id);
    expect(await balance(maybank.line)).toBe(800);
    expect(await balance(tng.line)).toBe(300);

    const day = new Date(t.occurred_at);
    day.setHours(15);
    expect(await capture("com.maybank2u.life", "MAE", "You have transferred RM100.00 to Touch 'n Go eWallet.", day.toISOString())).toBeNull();
    day.setMinutes(1);
    expect(await capture("my.com.tngdigital.ewallet", "TNG eWallet", "Reload of RM100.00 received from MAYBANK.", day.toISOString())).toBeNull();
    expect(await getAllTransactions()).toHaveLength(2);
    expect(await balance(maybank.line)).toBe(800);
  });

  test("recording a repeat whose alert was captured first uses that transaction", async () => {
    const maybank = await account("Maybank Savings", 1000, "Maybank");
    const salary = await createTransaction({
      type: "income",
      amount: 3000,
      description: "Salary",
      category: "salary",
      allocation_id: maybank.line,
      occurred_at: new Date(2026, 10, 25, 12).toISOString(),
    });
    const r = await repeatMonthly(salary);
    const alert = await capture(
      "com.maybank2u.life",
      "MAE",
      "You have received RM3,000.00 from EMPLOYER SDN BHD.",
      new Date(2026, 11, 24, 9).toISOString(),
    );
    const t = await recordRepeat(r.id);
    expect(t.id).toBe(alert!.id);
    expect(t).toMatchObject({ description: "Salary", recurring_id: r.id });
    expect(await getAllTransactions()).toHaveLength(2);
    expect(await balance(maybank.line)).toBe(7000);
  });
});

describe("daily and weekly repeats", () => {
  test("a day or a week on, across month and year ends", () => {
    expect(nextDue("2026-12-31", "DAILY", 31)).toBe("2027-01-01");
    expect(nextDue("2026-02-28", "DAILY", 28)).toBe("2026-03-01");
    expect(nextDue("2026-12-28", "WEEKLY", 28)).toBe("2027-01-04");
    expect(nextDue("2026-01-31", "MONTHLY", 31)).toBe("2026-02-28");
  });

  test("a weekly one is due a week after its own date and records on the due date", async () => {
    const cimb = await account("CIMB Current", 1000, "CIMB");
    const t = await createTransaction({ type: "expense", amount: 20, description: "Badminton", allocation_id: cimb.line, occurred_at: new Date(2026, 11, 7, 12).toISOString() });
    const r = await repeatTransaction(t, "WEEKLY");
    expect(r).toMatchObject({ frequency: "WEEKLY", next_due: "2026-12-14" });

    const rec = await recordRepeat(r.id);
    expect(rec).toMatchObject({ amount: 20, recurring_id: r.id });
    expect((await getRepeats())[0].next_due).toBe("2026-12-21");
  });

  test("a daily one moves a day at a time, and skipping all clears what is waiting", async () => {
    const t = await createTransaction({ type: "expense", amount: 5, occurred_at: new Date(2026, 11, 1, 12).toISOString() });
    const r = await repeatTransaction(t, "DAILY");
    expect(r.next_due).toBe("2026-12-02");
    expect(missedCount(r, "2026-12-01")).toBe(0);
    expect(missedCount(r, "2026-12-02")).toBe(1);
    expect(missedCount(r, "2026-12-05")).toBe(4);

    await skipRepeat(r.id);
    expect((await getRepeats())[0].next_due).toBe("2026-12-03");
    await skipRepeat(r.id, true);
    const after = (await getRepeats())[0];
    expect(missedCount(after)).toBe(0);
    expect(after.next_due > new Date().toISOString().slice(0, 10)).toBe(true);
  });

  test("monthly stays the default", async () => {
    const t = await createTransaction({ type: "income", amount: 3000, occurred_at: new Date(2026, 11, 25, 12).toISOString() });
    expect(await repeatMonthly(t)).toMatchObject({ frequency: "MONTHLY", next_due: "2027-01-25" });
  });
});
