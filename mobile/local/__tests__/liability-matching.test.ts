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

import { createAsset, getAllocations } from "../asset-service";
import { payLiability } from "../commitment-payment";
import { getDb } from "../db";
import { createLiability, getLiabilityById } from "../liability-service";
import { applyLiabilityMatch, canUndoLiabilityMatch, undoLiabilityMatch } from "../liability-matching";
import { createTransaction, deleteTransaction, getAllTransactions, getTransactionById, updateTransaction } from "../transaction-service";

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

/**
 * A transaction as the server's capture ingest would have recorded it
 * (retirement phase 2b chunk 3: capture is server-only, so tests seed the
 * captured transaction directly instead of running a device recorder).
 */
async function capturedExpense(line: number, app: string, amount: number, description: string, at: string) {
  return createTransaction({
    type: "expense",
    amount,
    description,
    allocation_id: line,
    occurred_at: at,
    capture_source: "android_notification",
    capture_app: app,
    capture_hint: null,
  });
}

beforeEach(reset);

const open = (name: string, category: string, balance: number, monthly: number) =>
  createLiability({ name, category: category as any, total_balance: balance, monthly_payment: monthly });

describe("counting an expense toward a commitment by hand", () => {
  test("pays a debt down, names and categorises it, and can be undone", async () => {
    const cimb = await account("CIMB Current", 5000, "CIMB");
    const car = await open("Car loan", "debt", 8000, 800);
    const t = await createTransaction({ type: "expense", amount: 800, description: "Transfer to EN AHMAD", allocation_id: cimb.line });

    const linked = await applyLiabilityMatch(t.id, car.id);
    expect(linked).toMatchObject({ liability_id: car.id, category: "debt", description: "Car loan" });
    expect((await getLiabilityById(car.id))!.total_balance).toBe(7200);
    expect(await balance(cimb.line)).toBe(4200);

    await undoLiabilityMatch(t.id);
    expect((await getLiabilityById(car.id))!.total_balance).toBe(8000);
    expect(await getTransactionById(t.id)).toMatchObject({ liability_id: null });
    expect(await balance(cimb.line)).toBe(4200);
  });

  test("a captured alert that matched nothing can be linked afterwards", async () => {
    const cimb = await account("CIMB Current", 5000, "CIMB");
    const car = await open("Car loan", "debt", 8000, 800);
    const alert = await capturedExpense(cimb.line, "com.cimb.octo", 800, "EN AHMAD", "2026-12-05T03:00:00.000Z");
    expect(alert.liability_id).toBeNull();
    expect(await balance(cimb.line)).toBe(4200);
    expect((await getLiabilityById(car.id))!.total_balance).toBe(8000);
    await applyLiabilityMatch(alert.id, car.id);
    expect((await getLiabilityById(car.id))!.total_balance).toBe(7200);
  });

  test("a rent-style commitment has no balance: only the link", async () => {
    const rent = await open("Rent", "commitment", 0, 800);
    const t = await createTransaction({ type: "expense", amount: 800 });
    await applyLiabilityMatch(t.id, rent.id);
    expect(await getTransactionById(t.id)).toMatchObject({ liability_id: rent.id, category: "bills" });
    expect((await getLiabilityById(rent.id))!.total_balance).toBe(0);
  });

  test("a debt paid off closes, and undo reopens it", async () => {
    const car = await open("Car loan", "debt", 800, 800);
    const t = await createTransaction({ type: "expense", amount: 800 });
    await applyLiabilityMatch(t.id, car.id);
    expect(await getLiabilityById(car.id)).toMatchObject({ total_balance: 0, status: "INACTIVE" });
    await undoLiabilityMatch(t.id);
    expect(await getLiabilityById(car.id)).toMatchObject({ total_balance: 800, status: "ACTIVE" });
  });

  test("one payment can't be counted twice, and only expenses count", async () => {
    const car = await open("Car loan", "debt", 8000, 800);
    const t = await createTransaction({ type: "expense", amount: 800 });
    await applyLiabilityMatch(t.id, car.id);
    await expect(applyLiabilityMatch(t.id, car.id)).rejects.toThrow();
    const income = await createTransaction({ type: "income", amount: 800 });
    await expect(applyLiabilityMatch(income.id, car.id)).rejects.toThrow();
  });
});

describe("a counted payment stays true to its transaction", () => {
  test("unlinking puts back the category and description it overwrote", async () => {
    const car = await open("Car loan", "debt", 8000, 800);
    const t = await createTransaction({ type: "expense", amount: 800, description: "Transfer to EN AHMAD", category: "shopping" as any });
    await applyLiabilityMatch(t.id, car.id);
    await undoLiabilityMatch(t.id);
    expect(await getTransactionById(t.id)).toMatchObject({ liability_id: null, category: "shopping", description: "Transfer to EN AHMAD" });
  });

  test("a payment logged before links were tracked cannot be unlinked, and nothing changes", async () => {
    const car = await open("Car loan", "debt", 7200, 800);
    const t = await createTransaction({ type: "expense", amount: 800, liability_id: car.id });
    expect(await canUndoLiabilityMatch(t.id)).toBe(false);
    await expect(undoLiabilityMatch(t.id)).rejects.toThrow();
    expect(await getTransactionById(t.id)).toMatchObject({ liability_id: car.id });
    expect((await getLiabilityById(car.id))!.total_balance).toBe(7200);
  });

  test("deleting the transaction gives the balance back", async () => {
    const car = await open("Car loan", "debt", 800, 800);
    const t = await createTransaction({ type: "expense", amount: 800 });
    await applyLiabilityMatch(t.id, car.id);
    await deleteTransaction(t.id);
    expect(await getLiabilityById(car.id)).toMatchObject({ total_balance: 800, status: "ACTIVE" });
  });

  test("changing the amount re-applies it, and undo still restores the original", async () => {
    const car = await open("Car loan", "debt", 8000, 800);
    const t = await createTransaction({ type: "expense", amount: 800, description: "Transfer" });
    await applyLiabilityMatch(t.id, car.id);
    await updateTransaction(t.id, { amount: 500 });
    expect((await getLiabilityById(car.id))!.total_balance).toBe(7500);
    await undoLiabilityMatch(t.id);
    expect((await getLiabilityById(car.id))!.total_balance).toBe(8000);
    expect(await getTransactionById(t.id)).toMatchObject({ description: "Transfer" });
  });

  test("no longer an expense: it stops counting", async () => {
    const car = await open("Car loan", "debt", 8000, 800);
    const t = await createTransaction({ type: "expense", amount: 800 });
    await applyLiabilityMatch(t.id, car.id);
    await updateTransaction(t.id, { type: "income" });
    expect((await getLiabilityById(car.id))!.total_balance).toBe(8000);
    expect(await getTransactionById(t.id)).toMatchObject({ liability_id: null });
  });

  test("all transactions list newest first, whatever the date format", async () => {
    const a = await createTransaction({ type: "expense", amount: 1, occurred_at: "2026-12-05" });
    const b = await createTransaction({ type: "expense", amount: 2, occurred_at: "2026-12-05T10:00:00.000Z" });
    const c = await createTransaction({ type: "expense", amount: 3, occurred_at: "2026-12-06T08:00:00+08:00" });
    expect((await getAllTransactions()).map((x) => x.id)).toEqual([c.id, b.id, a.id]);
  });
});
