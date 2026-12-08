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
import { applyLiabilityMatch, undoLiabilityMatch } from "../liability-matching";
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
    await account("CIMB Current", 5000, "CIMB");
    const car = await open("Car loan", "debt", 8000, 800);
    const alert = (await capture("com.cimb.octo", "CIMB OCTO", "You have transferred RM800.00 to EN AHMAD.", "2026-12-05T03:00:00.000Z"))!;
    expect(alert.liability_id).toBeNull();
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
