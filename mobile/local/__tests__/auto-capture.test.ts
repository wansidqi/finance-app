/**
 * Auto-capture end to end against real SQLite (node:sqlite): linked
 * transactions moving account balances, learning which account an alert
 * belongs to, and recording captured payments straight into the ledger.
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

import type { CapturedEvent } from "@/modules/transaction-capture";
import {
  addAllocation,
  createAsset,
  deleteAllocation,
  getAllocations,
  getAssetHistory,
  setDefaultAllocation,
} from "../asset-service";
import {
  getLinkableAccounts,
  learnAccountRule,
  paymentLine,
  suggestAccount,
} from "../capture-account-service";
import { findAccountHint, parseCapturedEvent } from "../capture-parser";
import { linkWaitingCaptures, recordCapture } from "../capture-recorder";
import { getDb } from "../db";
import { createTransaction, deleteTransaction, getTransactionById, updateTransaction } from "../transaction-service";

async function reset() {
  const db = await getDb();
  for (const table of [
    "assets",
    "asset_allocations",
    "asset_value_history",
    "transactions",
    "pending_transactions",
    "capture_account_rules",
  ]) {
    await db.runAsync(`DELETE FROM ${table}`);
  }
}

/** A cash account with one allocation; returns that allocation's id. */
async function account(name: string, amount: number, platform?: string): Promise<number> {
  const a = await createAsset({ name, platform, category: "CASH", amount });
  return (await getAllocations(a.id))[0].id;
}

async function balance(allocationId: number): Promise<number> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ amount: number }>("SELECT amount FROM asset_allocations WHERE id = ?", allocationId);
  return row!.amount;
}

let clock = Date.UTC(2026, 11, 7, 4, 0);
function alert(app: string, appLabel: string, text: string, minutesLater = 0): CapturedEvent {
  clock += minutesLater * 60000;
  return { id: "e", source: "android_notification", app, appLabel, title: appLabel, text, postedAt: clock };
}

async function capture(event: CapturedEvent) {
  const parsed = parseCapturedEvent(event);
  if (!parsed) throw new Error(`not parsed: ${event.text}`);
  return recordCapture(event.source, parsed);
}

beforeEach(async () => {
  await reset();
  clock += 60 * 60000; // keep each test's captures far apart in time
});

describe("linked transactions move the account balance", () => {
  test("expense down, income up, with history", async () => {
    const maybank = await account("Maybank Savings", 1000);
    await createTransaction({ type: "expense", amount: 45.9, allocation_id: maybank });
    expect(await balance(maybank)).toBe(954.1);
    await createTransaction({ type: "income", amount: 200, allocation_id: maybank });
    expect(await balance(maybank)).toBe(1154.1);
    await createTransaction({ type: "expense", category: "debt", amount: 154.1, allocation_id: maybank });
    expect(await balance(maybank)).toBe(1000);

    const db = await getDb();
    const assetId = (await db.getFirstAsync<{ asset_id: number }>("SELECT asset_id FROM asset_allocations WHERE id = ?", maybank))!.asset_id;
    expect((await getAssetHistory(assetId)).length).toBeGreaterThan(1);
  });

  test("editing the amount applies only the difference", async () => {
    const maybank = await account("Maybank Savings", 1000);
    const t = await createTransaction({ type: "expense", amount: 50, allocation_id: maybank });
    await updateTransaction(t.id, { amount: 80 });
    expect(await balance(maybank)).toBe(920);
    expect((await getTransactionById(t.id))!.applied_delta).toBe(-80);
  });

  test("changing type or account moves the effect", async () => {
    const maybank = await account("Maybank Savings", 1000);
    const cimb = await account("CIMB Current", 500);
    const t = await createTransaction({ type: "expense", amount: 100, allocation_id: maybank });
    await updateTransaction(t.id, { allocation_id: cimb });
    expect(await balance(maybank)).toBe(1000);
    expect(await balance(cimb)).toBe(400);
    await updateTransaction(t.id, { type: "income" });
    expect(await balance(cimb)).toBe(600);
    await updateTransaction(t.id, { allocation_id: null });
    expect(await balance(cimb)).toBe(500);
    expect((await getTransactionById(t.id))!.applied_delta).toBeNull();
  });

  test("deleting reverses it; unlinked transactions leave balances alone", async () => {
    const maybank = await account("Maybank Savings", 1000);
    const t = await createTransaction({ type: "expense", amount: 30, allocation_id: maybank });
    await deleteTransaction(t.id);
    expect(await balance(maybank)).toBe(1000);
    await createTransaction({ type: "expense", amount: 30 });
    expect(await balance(maybank)).toBe(1000);
  });

  test("a balance may go to zero or below", async () => {
    const tng = await account("Touch 'n Go eWallet", 20);
    await createTransaction({ type: "expense", amount: 20, allocation_id: tng });
    expect(await balance(tng)).toBe(0);
    await createTransaction({ type: "expense", amount: 5, allocation_id: tng });
    expect(await balance(tng)).toBe(-5);
  });

  test("only cash allocations are linkable", async () => {
    const cash = await account("Maybank Savings", 1000);
    await createAsset({ name: "Gold bar", category: "GOLD", amount: 3000, quantity: 10, unit: "gram" });
    const asb = await createAsset({ name: "ASB", category: "CASH", amount: 100 });
    await addAllocation({ asset_id: asb.id, label: "Units", category: "STOCK", amount: 500 });
    const ids = (await getLinkableAccounts()).map((a) => a.allocation_id);
    expect(ids).toContain(cash);
    expect(ids).toHaveLength(2); // Maybank + ASB's cash line
  });
});

describe("finding the account", () => {
  test("account digits in alerts", () => {
    expect(findAccountHint("You have spent RM45.90 at TESCO with card ending 1155.")).toBe("1155");
    expect(findAccountHint("RM500.00 credited to a/c no. 1234567890")).toBe("7890");
    expect(findAccountHint("Pembayaran dari akaun berakhir 4321")).toBe("4321");
    expect(findAccountHint("Paid RM8 using xxxx9876")).toBe("9876");
    expect(findAccountHint("You paid RM8.00 to Kopi Kenangan.")).toBeNull();
  });

  test("the account named after the app, including apps not called by the bank's name", async () => {
    const maybank = await account("Maybank Savings", 1000, "Maybank");
    const tng = await account("Touch 'n Go eWallet", 50);
    const cimb = await account("CIMB Current", 500);
    const match = (app: string, label: string) => suggestAccount(app, null, label);
    expect(await match("my.maybank", "Maybank (dev)")).toEqual({ allocation_id: maybank, via: "name" });
    expect(await match("com.maybank2u.life", "MAE")).toEqual({ allocation_id: maybank, via: "name" });
    expect(await match("my.com.tngdigital.ewallet", "TNG eWallet")).toEqual({ allocation_id: tng, via: "name" });
    expect(await match("com.cimb.octo", "CIMB OCTO")).toEqual({ allocation_id: cimb, via: "name" });
    // Apple Pay names the card.
    expect(await suggestAccount("apple_pay", null, "Maybank Visa")).toEqual({ allocation_id: maybank, via: "name" });
  });

  test("no account named after the app: none, even with others used recently", async () => {
    await account("Maybank Savings", 1000);
    const cimb = await account("CIMB Current", 500);
    await createTransaction({ type: "expense", amount: 5, allocation_id: cimb });
    expect(await suggestAccount("com.grabtaxi.passenger", null, "Grab")).toBeNull();
  });

  test("two accounts named after the app: the one used last", async () => {
    await account("Maybank Savings", 1000);
    const current = await account("Maybank Current", 300);
    await createTransaction({ type: "expense", amount: 5, allocation_id: current });
    expect(await suggestAccount("com.maybank2u.life", null, "MAE")).toEqual({ allocation_id: current, via: "name" });
  });

  test("no accounts at all: nothing to link", async () => {
    expect(await suggestAccount("com.maybank2u.life", null, "MAE")).toBeNull();
  });

  test("learned rules beat names: exact card first, then the app's general rule", async () => {
    const savings = await account("Maybank Savings", 1000);
    const current = await account("Current", 1000);
    await learnAccountRule("bank.app", "1155", current);
    expect(await suggestAccount("bank.app", "1155", "Maybank")).toEqual({ allocation_id: current, via: "rule" });
    // A card with no rule of its own: the app's only learned account.
    expect(await suggestAccount("bank.app", "9999", "Maybank")).toEqual({ allocation_id: current, via: "rule" });
    await learnAccountRule("bank.app", "4321", savings);
    // Two cards taught to different accounts and no general rule: fall back to the name.
    expect(await suggestAccount("bank.app", null, "Maybank")).toEqual({ allocation_id: savings, via: "name" });
    // Rules pointing at a deleted allocation are ignored: the app's one remaining rule applies.
    const db = await getDb();
    await db.runAsync("DELETE FROM asset_allocations WHERE id = ?", current);
    expect(await suggestAccount("bank.app", "1155", "Maybank")).toEqual({ allocation_id: savings, via: "rule" });
  });
});

describe("recording captured payments", () => {
  test("recorded straight away with type, category and matched account", async () => {
    const maybank = await account("Maybank Savings", 1000, "Maybank");
    const t = await capture(alert("my.maybank", "Maybank", "You have spent RM45.90 at TESCO SETIA ALAM with card ending 1155."));
    expect(t).toMatchObject({
      type: "expense",
      amount: 45.9,
      description: "TESCO SETIA ALAM",
      category: "groceries",
      allocation_id: maybank,
      capture_app: "my.maybank",
      capture_hint: "1155",
    });
    expect(await balance(maybank)).toBe(954.1);
  });

  test("the same alert twice is recorded once", async () => {
    const e = alert("w", "Wallet", "You paid RM8.00 to Kopi Kenangan. Ref 1");
    expect(await capture(e)).not.toBeNull();
    expect(await capture(e)).toBeNull();
  });

  test("loans, zakat, dividends and salary get their category from the alert", async () => {
    const cat = async (text: string, minutes: number) => {
      const t = (await capture(alert("b", "Bank", text, minutes)))!;
      return [t.type, t.category];
    };
    expect(await cat("Payment of RM780.00 to PERODUA MYVI LOAN successful.", 0)).toEqual(["expense", "debt"]);
    expect(await cat("You paid RM250.00 to LEMBAGA ZAKAT SELANGOR.", 20)).toEqual(["expense", "zakat"]);
    expect(await cat("ASB dividend of RM320.00 has been credited to your account.", 40)).toEqual(["income", "dividend"]);
    expect(await cat("You have received RM5,200.00 from ACME SDN BHD for salary.", 60)).toEqual(["income", "salary"]);
  });

  test("an app with no account of its own: listed with no account, no balance moves", async () => {
    const maybank = await account("Maybank Savings", 1000);
    const t = await capture(alert("com.grabtaxi.passenger", "Grab", "You paid RM12.00 to SHOP A."));
    expect(t).toMatchObject({ type: "expense", amount: 12, allocation_id: null, applied_delta: null });
    expect(await balance(maybank)).toBe(1000);
    // It isn't waiting for an account: adding one later doesn't pull it in.
    await account("Grab", 50);
    expect(await linkWaitingCaptures()).toBe(0);
    expect((await getTransactionById(t!.id))!.allocation_id).toBeNull();
  });

  test("linking a Grab payment by hand teaches later Grab payments", async () => {
    const tng = await account("Touch 'n Go eWallet", 100);
    const first = await capture(alert("com.grabtaxi.passenger", "Grab", "You paid RM12.00 to SHOP A."));
    await updateTransaction(first!.id, { allocation_id: tng });
    await learnAccountRule("com.grabtaxi.passenger", null, tng);
    const next = await capture(alert("com.grabtaxi.passenger", "Grab", "You paid RM5.00 to SHOP B.", 30));
    expect(next!.allocation_id).toBe(tng);
    expect(await balance(tng)).toBe(83);
  });

  test("captured before any account, from an app none of them is: stops waiting, no account", async () => {
    const early = await capture(alert("com.grabtaxi.passenger", "Grab", "You paid RM12.00 to SHOP A."));
    const maybank = await account("Maybank Savings", 1000);
    expect(await linkWaitingCaptures()).toBe(0);
    await account("Grab", 50);
    expect(await linkWaitingCaptures()).toBe(0);
    expect((await getTransactionById(early!.id))!.allocation_id).toBeNull();
    expect(await balance(maybank)).toBe(1000);
  });

  test("moving one to the right account teaches that app and card", async () => {
    const maybank = await account("Maybank Savings", 1000);
    const cimb = await account("CIMB Current", 500);
    const a = await capture(alert("com.mae", "MAE", "You have spent RM10.00 at SHOP A with card ending 1155."));
    expect(a!.allocation_id).toBe(maybank);

    await updateTransaction(a!.id, { allocation_id: cimb });
    await learnAccountRule("com.mae", "1155", cimb);
    expect(await balance(maybank)).toBe(1000);
    expect(await balance(cimb)).toBe(490);

    const next = await capture(alert("com.mae", "MAE", "You have spent RM1.00 at SHOP D with card ending 1155.", 30));
    expect(next!.allocation_id).toBe(cimb);
  });

  test("money out and the same amount into another account, minutes apart: one transfer", async () => {
    const maybank = await account("Maybank Savings", 1000, "Maybank");
    const tng = await account("Touch 'n Go eWallet", 50);
    const out = await capture(alert("my.maybank", "Maybank", "You have transferred RM100.00 to Touch 'n Go eWallet."));
    const into = await capture(alert("tng", "TNG eWallet", "Reload of RM100.00 received from MAYBANK.", 2));
    expect(into!.id).toBe(out!.id);
    expect(await getTransactionById(out!.id)).toMatchObject({
      type: "transfer",
      category: null,
      allocation_id: maybank,
      to_allocation_id: tng,
      description: "Touch 'n Go eWallet",
    });
    expect(await balance(maybank)).toBe(900);
    expect(await balance(tng)).toBe(150);
    const db = await getDb();
    expect((await db.getFirstAsync<{ n: number }>("SELECT COUNT(*) AS n FROM transactions"))!.n).toBe(1);
  });

  test("a transfer joins whichever side comes first", async () => {
    const maybank = await account("Maybank Savings", 1000, "Maybank");
    const tng = await account("Touch 'n Go eWallet", 50);
    const into = await capture(alert("tng", "TNG eWallet", "Reload of RM100.00 received from MAYBANK."));
    await capture(alert("my.maybank", "Maybank", "You have transferred RM100.00 to Touch 'n Go eWallet.", 1));
    expect(await getTransactionById(into!.id)).toMatchObject({
      type: "transfer",
      allocation_id: maybank,
      to_allocation_id: tng,
      description: "Touch 'n Go eWallet",
    });
    expect(await balance(maybank)).toBe(900);
    expect(await balance(tng)).toBe(150);
  });

  test("DuitNow from Maybank2u to Touch 'n Go, as the real alerts word it: one transfer", async () => {
    const maybank = await account("Maybank Savings", 1000, "Maybank");
    const tng = await account("Touch 'n Go eWallet", 50, "Touch 'n Go");
    const out = await capture({
      ...alert("com.maybank2u.life", "MAE", ""),
      title: "Maybank2u: Transfer",
      text: "DuitNow of RM 1.00 to ALI BIN ABU. Mobile No: 0123456789.",
    });
    const into = await capture({
      ...alert("my.com.tngdigital.ewallet", "TNG eWallet", "", 1),
      title: "You've received money!",
      text: "ALI BIN ABU has transferred RM 1.00 to you. Tap here to check the transaction details.",
    });
    expect(into!.id).toBe(out!.id);
    expect(await getTransactionById(out!.id)).toMatchObject({
      type: "transfer",
      allocation_id: maybank,
      to_allocation_id: tng,
    });
    expect(await balance(maybank)).toBe(999);
    expect(await balance(tng)).toBe(51);
  });

  test("the same payment alerted by two apps is recorded once", async () => {
    const maybank = await account("Maybank Savings", 1000);
    await capture(alert("com.maybank2u.life", "MAE", "You have spent RM33.00 at SHOP X with card ending 1155."));
    expect(await capture(alert("wallet", "Wallet", "You paid RM33.00 to SHOP X.", 1))).toBeNull();
    expect(await balance(maybank)).toBe(967);
  });

  test("captured before there was any account: linked, and the balance moved, once there is one", async () => {
    const early = await capture(alert("com.maybank2u.life", "MAE", "You paid RM12.00 to SHOP A."));
    expect(early!.allocation_id).toBeNull();
    expect(await linkWaitingCaptures()).toBe(0);

    const maybank = await account("Maybank Savings", 1000);
    expect(await linkWaitingCaptures()).toBe(1);
    expect(await getTransactionById(early!.id)).toMatchObject({ allocation_id: maybank, applied_delta: -12 });
    expect(await balance(maybank)).toBe(988);
    expect(await linkWaitingCaptures()).toBe(0);
  });

  test("one the user edited to have no account stays that way", async () => {
    const t = await capture(alert("com.maybank2u.life", "MAE", "You paid RM12.00 to SHOP A."));
    await updateTransaction(t!.id, { allocation_id: null, note: "cash" });
    const maybank = await account("Maybank Savings", 1000);
    expect(await linkWaitingCaptures()).toBe(0);
    expect(await balance(maybank)).toBe(1000);
  });

  test("old flagged ones from the review screen get linked too", async () => {
    const maybank = await account("Maybank Savings", 1000);
    const db = await getDb();
    const res = await db.runAsync(
      "INSERT INTO transactions (type, amount, description, capture_source, capture_app, attention) VALUES ('expense', 20, 'SHOP', 'android_notification', 'com.maybank2u.life', 'needs_account')",
    );
    await db.runAsync(
      "INSERT INTO transactions (type, amount, description, capture_source, capture_app, attention) VALUES ('income', 50, 'IN', 'android_notification', 'com.maybank2u.life', 'possible_transfer')",
    );
    expect(await linkWaitingCaptures()).toBe(2);
    expect((await getTransactionById(res.lastInsertRowId))!.allocation_id).toBe(maybank);
    expect(await balance(maybank)).toBe(1030);
  });

  test("the user's own category for a merchant beats the keyword guess", async () => {
    const first = await capture(alert("w", "Wallet", "You paid RM9.00 to Kopi Corner."));
    expect(first!.category).toBe("food");
    await updateTransaction(first!.id, { category: "family" });
    const again = await capture(alert("w", "Wallet", "You paid RM9.00 to Kopi Corner. Ref 2", 30));
    expect(again!.category).toBe("family");
  });
});

describe("default (payment) line", () => {
  async function linesOf(assetId: number) {
    return (await getAllocations(assetId)).map((a) => ({ label: a.label, is_default: a.is_default }));
  }

  test("a new account's first allocation is its default, labelled or not", async () => {
    const a = await createAsset({ name: "Maybank Savings", category: "CASH", amount: 1000 });
    await addAllocation({ asset_id: a.id, label: "Emergency fund", category: "CASH", amount: 500 });
    expect(await linesOf(a.id)).toEqual([
      { label: "", is_default: true },
      { label: "Emergency fund", is_default: false },
    ]);
  });

  test("an account created empty gets its default from its first allocation", async () => {
    const a = await createAsset({ name: "TNG" });
    await addAllocation({ asset_id: a.id, label: "My balance", category: "CASH", amount: 50 });
    await addAllocation({ asset_id: a.id, label: "GO+ Savings", category: "CASH", amount: 300 });
    expect((await linesOf(a.id)).map((l) => l.is_default)).toEqual([true, false]);
  });

  test("deleting the default hands it to the next line; set-as-default moves it", async () => {
    const a = await createAsset({ name: "TNG", category: "CASH", amount: 50 });
    const savings = await addAllocation({ asset_id: a.id, label: "GO+ Savings", category: "CASH", amount: 300 });
    const third = await addAllocation({ asset_id: a.id, label: "Travel", category: "CASH", amount: 100 });
    await setDefaultAllocation(third.id);
    expect((await linesOf(a.id)).map((l) => l.is_default)).toEqual([false, false, true]);
    await deleteAllocation(third.id);
    // The oldest remaining line takes over.
    expect((await linesOf(a.id)).map((l) => l.is_default)).toEqual([true, false]);
    expect((await getAllocations(a.id)).find((l) => l.id === savings.id)!.is_default).toBe(false);
  });

  test("payments matched by name go to the default line, not just the first", async () => {
    const a = await createAsset({ name: "Touch 'n Go eWallet", platform: "Touch 'n Go", category: "CASH", amount: 50 });
    const savings = await addAllocation({ asset_id: a.id, label: "GO+ Savings", category: "CASH", amount: 300 });
    await setDefaultAllocation(savings.id);
    const t = await capture(alert("tng", "Touch 'n Go", "You paid RM8.00 to Kopi Kenangan."));
    expect(t!.allocation_id).toBe(savings.id);
    expect(await balance(savings.id)).toBe(292);
  });

  test("a default that can't take payments (not cash) falls back to a cash line", async () => {
    const a = await createAsset({ name: "ASB", category: "STOCK", amount: 5000 });
    const cash = await addAllocation({ asset_id: a.id, label: "Cash", category: "CASH", amount: 100 });
    const lines = await getLinkableAccounts();
    expect(paymentLine(lines, a.id)!.allocation_id).toBe(cash.id);
  });

  test("a line not counted in net worth or zakat is picked like any other", async () => {
    // The default is not cash, so the first cash line is used whether or not it is counted.
    const a = await createAsset({ name: "ASB", category: "STOCK", amount: 5000 });
    const held = await addAllocation({ asset_id: a.id, label: "Held", category: "CASH", amount: 50, is_zakatable: false, is_mine: false });
    await addAllocation({ asset_id: a.id, label: "Mine", category: "CASH", amount: 50 });
    const lines = await getLinkableAccounts();
    expect(paymentLine(lines, a.id)!.allocation_id).toBe(held.id);
  });

  test("a rule taught on the default line follows the default; one on another line stays there", async () => {
    const a = await createAsset({ name: "Maybank Savings", category: "CASH", amount: 1000 });
    const [main] = await getAllocations(a.id);
    const fund = await addAllocation({ asset_id: a.id, label: "Emergency fund", category: "CASH", amount: 500 });

    await learnAccountRule("com.mae", "1155", main.id);
    await learnAccountRule("com.mae", "4321", fund.id);
    await setDefaultAllocation(fund.id);

    expect((await suggestAccount("com.mae", "1155", null))!.allocation_id).toBe(fund.id);
    await setDefaultAllocation(main.id);
    expect((await suggestAccount("com.mae", "1155", null))!.allocation_id).toBe(main.id);
    expect((await suggestAccount("com.mae", "4321", null))!.allocation_id).toBe(fund.id);
  });

  test("picker names: the default line by the account's name, other lines with their label", async () => {
    const a = await createAsset({ name: "Touch 'n Go eWallet", label: "My balance", category: "CASH", amount: 50 });
    await addAllocation({ asset_id: a.id, label: "GO+ Savings", category: "CASH", amount: 300 });
    await addAllocation({ asset_id: a.id, label: "", category: "CASH", amount: 1 });
    expect((await getLinkableAccounts()).map((l) => l.display_name)).toEqual([
      "Touch 'n Go eWallet",
      "Touch 'n Go eWallet · GO+ Savings",
      "Touch 'n Go eWallet · unnamed line",
    ]);
  });
});

describe("transfers move money between two lines", () => {
  test("From goes down, To goes up; editing and deleting reverse exactly", async () => {
    const maybank = await account("Maybank Savings", 1000);
    const goPlus = await account("GO+ Savings", 50);
    const t = await createTransaction({ type: "transfer", amount: 100, allocation_id: maybank, to_allocation_id: goPlus });
    expect(await balance(maybank)).toBe(900);
    expect(await balance(goPlus)).toBe(150);
    expect(t).toMatchObject({ applied_delta: -100, to_applied_delta: 100, category: null });

    await updateTransaction(t.id, { amount: 250 });
    expect(await balance(maybank)).toBe(750);
    expect(await balance(goPlus)).toBe(300);

    // Turning it into a plain expense takes the money back out of To.
    await updateTransaction(t.id, { type: "expense" });
    expect(await balance(maybank)).toBe(750);
    expect(await balance(goPlus)).toBe(50);
    expect((await getTransactionById(t.id))!.to_allocation_id).toBeNull();

    await updateTransaction(t.id, { type: "transfer", to_allocation_id: goPlus });
    await deleteTransaction(t.id);
    expect(await balance(maybank)).toBe(1000);
    expect(await balance(goPlus)).toBe(50);
  });

  test("a transfer needs two different lines", async () => {
    const maybank = await account("Maybank Savings", 1000);
    await expect(
      createTransaction({ type: "transfer", amount: 10, allocation_id: maybank, to_allocation_id: maybank }),
    ).rejects.toThrow("two different lines");
  });

});
