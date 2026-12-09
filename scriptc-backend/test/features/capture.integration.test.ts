import { beforeAll, describe, expect, test } from "vitest";

const url = process.env.MYSQL_TEST_URL;
const d = url ? describe : describe.skip;

d("capture against a database", () => {
  let capture: typeof import("../../src/features/capture/capture.service");
  let assets: typeof import("../../src/features/assets/assets.service");
  let txns: typeof import("../../src/features/transactions/transactions.service");
  let liabilities: typeof import("../../src/features/liabilities/liabilities.service");
  let recurring: typeof import("../../src/features/recurring/recurring.service");
  let dbq: typeof import("../../src/shared/db");
  const stamp = Date.now();
  let n = 0;
  const fresh = () => "cap" + stamp + "-" + n++;

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    const { runMigrations } = await import("../../src/shared/migrate");
    await runMigrations();
    capture = await import("../../src/features/capture/capture.service");
    assets = await import("../../src/features/assets/assets.service");
    txns = await import("../../src/features/transactions/transactions.service");
    liabilities = await import("../../src/features/liabilities/liabilities.service");
    recurring = await import("../../src/features/recurring/recurring.service");
    dbq = await import("../../src/shared/db");
  });

  async function account(user: string, name: string, platform: string, amount: number) {
    const a = await assets.createAccount(user, { name, platform, category: "cash", amount, label: "Main" });
    return (await assets.listAccountAllocations(user, a?.id as number))[0].id as number;
  }
  async function balance(user: string, line: number): Promise<number> {
    const all = await assets.listAllocations(user);
    return all.find((x) => x.id === line)?.amount as number;
  }
  const alert = (app: string, label: string, text: string, at: string) =>
    ({ source: "android_notification", app, appLabel: label, title: label, text, postedAt: Date.parse(at) });
  const MAE = (text: string, at: string) => alert("com.maybank2u.life", "MAE", text, at);
  const CIMB = (text: string, at: string) => alert("com.cimb.octo", "CIMB OCTO", text, at);
  const TNG = (text: string, at: string) => alert("my.com.tngdigital.ewallet", "TNG eWallet", text, at);

  test("an alert becomes a transaction on the account it names, once", async () => {
    const u = fresh();
    const line = await account(u, "Maybank Savings", "Maybank", 1000);
    const a = MAE("You have spent RM45.90 at TESCO SETIA ALAM on 07/12 with card ending 1234.", "2026-12-07T04:30:00.000Z");

    const first = await capture.ingest(u, a);
    expect(first.status).toBe("recorded");
    expect(first.transaction).toMatchObject({ type: "expense", amount: 45.9, description: "TESCO SETIA ALAM", category: "groceries", allocation_id: line, capture_source: "android_notification", capture_app: "com.maybank2u.life", capture_hint: "1234" });
    expect(await balance(u, line)).toBe(954.1);

    expect((await capture.ingest(u, a)).status).toBe("skipped"); // the same alert again
    expect(await balance(u, line)).toBe(954.1);
    expect((await capture.logAfter(u, 0)).map((x) => x.status)).toEqual(["accepted"]);

    expect((await capture.ingest(u, MAE("Your TAC for transfer of RM250.00 is 123456.", "2026-12-07T05:00:00.000Z"))).status).toBe("unreadable");
    await expect(capture.ingest(u, { source: "nope" })).rejects.toThrow(/source/);
  });

  test("an app with no account of the user's is read but not saved; Apple Pay is kept with no account", async () => {
    const u = fresh();
    const line = await account(u, "Maybank Savings", "Maybank", 500);
    const grab = await capture.ingest(u, alert("com.grabtaxi.passenger", "Grab", "You paid RM12.00 to GRAB.", "2026-12-07T04:00:00.000Z"));
    expect(grab.status).toBe("skipped");
    expect((await capture.logAfter(u, 0))[0].status).toBe("ignored");

    const pay = await capture.ingest(u, { source: "ios_shortcut", app: "apple_pay", appLabel: "Visa 1155", amount: "RM8.00", merchant: "Kopi Kenangan", postedAt: Date.parse("2026-12-07T06:00:00.000Z") });
    expect(pay.transaction).toMatchObject({ type: "expense", amount: 8, allocation_id: null, category: "food" });
    expect(await balance(u, line)).toBe(500);
  });

  test("the same payment from two apps is recorded once; out and in between own accounts is one transfer", async () => {
    const u = fresh();
    const mae = await account(u, "Maybank Savings", "Maybank", 1000);
    const tng = await account(u, "Touch 'n Go eWallet", "Touch 'n Go", 100);

    await capture.ingest(u, MAE("You paid RM20.00 to SHELL.", "2026-12-07T04:00:00.000Z"));
    expect((await capture.ingest(u, TNG("You paid RM20.00 to SHELL.", "2026-12-07T04:01:00.000Z"))).status).toBe("skipped");
    expect((await txns.list(u)).length).toBe(1);

    await capture.ingest(u, MAE("DuitNow of RM100.00 to TOUCH N GO EWALLET.", "2026-12-07T08:00:00.000Z"));
    const moved = await capture.ingest(u, TNG("You have received RM100.00 from MAYBANK.", "2026-12-07T08:02:00.000Z"));
    expect(moved.transaction).toMatchObject({ type: "transfer", category: null, allocation_id: mae, to_allocation_id: tng });
    expect((await txns.list(u)).length).toBe(2);
    expect(await balance(u, mae)).toBe(880);
    expect(await balance(u, tng)).toBe(200);
  });

  test("a learned rule wins; suggestions and waiting payments follow the accounts", async () => {
    const u = fresh();
    const mae = await account(u, "Maybank Savings", "Maybank", 1000);
    const other = await account(u, "Bank Rakyat", "Rakyat", 1000);
    expect(await capture.suggest(u, { source_app: "com.maybank2u.life", source_label: "MAE" })).toEqual({ allocation_id: mae, via: "name" });
    expect(await capture.suggest(u, { source_app: "x.unknown", source_label: "Kenanga Digital" })).toBeNull();

    await capture.learn(u, { source_app: "com.maybank2u.life", allocation_id: other });
    expect(await capture.suggest(u, { source_app: "com.maybank2u.life", source_label: "MAE" })).toEqual({ allocation_id: other, via: "rule" });
    const oa = (await assets.listAccountAllocations(u, (await assets.listAccounts(u)).find((x) => x.name === "Bank Rakyat")?.id as number))[0];
    expect((await capture.rulesForAccount(u, oa.asset_id as number))).toEqual([{ source_app: "com.maybank2u.life", account_hint: "" }]);
    expect((await capture.linkableAccounts(u)).map((a) => a.display_name)).toEqual(["Bank Rakyat", "Maybank Savings"]);
    await expect(capture.learn(u, { allocation_id: other })).rejects.toThrow(/source_app/);

    // A captured payment recorded with no account waits for one.
    const t = await txns.create(u, { type: "expense", amount: 5, description: "x" });
    await dbq.query("UPDATE transactions SET attention = 'needs_account', capture_app = 'com.maybank2u.life' WHERE id = ?", [t?.id]);
    expect(await capture.linkWaiting(u)).toEqual({ linked: 1 });
    expect((await txns.getById(u, t?.id as number))?.allocation_id).toBe(other);
    expect(await capture.linkWaiting(u)).toEqual({ linked: 0 });
  });

  test("Pay now adopts an alert already captured; an alert after Pay now confirms it", async () => {
    const u = fresh();
    const cimb = await account(u, "CIMB Current", "CIMB", 5000);
    const car = await liabilities.create(u, { category: "debt", name: "Car loan", total_balance: 8000, monthly_payment: 800 });
    const assetId = (await assets.listAccounts(u))[0].id as number;

    await capture.ingest(u, CIMB("You have transferred RM800.00 to EN AHMAD.", "2026-12-05T03:00:00.000Z"));
    const paid = await liabilities.pay(u, car?.id as number, { amount: 800, asset_id: assetId, paid_at: "2026-12-05T04:00:00.000Z" });
    expect((await txns.list(u)).length).toBe(1);
    expect(paid).toMatchObject({ liability_id: car?.id, category: "debt", description: "Car loan", allocation_id: cimb, capture_source: "android_notification" });
    expect(await balance(u, cimb)).toBe(4200);
    expect((await liabilities.getById(u, car?.id as number))?.total_balance).toBe(7200);

    // The reverse order: Pay now first, then the bank's alert.
    await liabilities.pay(u, car?.id as number, { amount: 700, asset_id: assetId, paid_at: "2026-12-06T04:00:00.000Z" });
    const again = await capture.ingest(u, CIMB("You have transferred RM700.00 to EN AHMAD.", "2026-12-06T03:00:00.000Z"));
    expect(again.status).toBe("skipped");
    expect((await txns.list(u)).length).toBe(2);
    expect((await txns.list(u))[0]).toMatchObject({ capture_source: "android_notification", liability_id: car?.id });
    expect(await balance(u, cimb)).toBe(3500);
    expect((await capture.logAfter(u, 0)).map((x) => x.status)).toEqual(["accepted", "accepted"]);
  });

  test("recording a repeat adopts an alert already captured", async () => {
    const u = fresh();
    const mae = await account(u, "Maybank Savings", "Maybank", 1000);
    const base = await txns.create(u, { type: "expense", amount: 50, description: "Netflix", category: "entertainment", allocation_id: mae, occurred_at: "2026-12-05T10:00:00.000Z" });
    const rep = await recurring.create(u, { transaction_id: base?.id, frequency: "MONTHLY" });
    expect(rep?.next_due).toBe("2027-01-05");

    const alerted = await capture.ingest(u, MAE("You paid RM50.00 to NETFLIX.", "2027-01-05T04:00:00.000Z"));
    expect(alerted.status).toBe("recorded");
    const recorded = await recurring.record(u, rep?.id as number);
    expect(recorded?.id).toBe((alerted.transaction as { id: number }).id);
    expect(recorded).toMatchObject({ recurring_id: rep?.id, description: "Netflix", category: "entertainment", capture_source: "android_notification" });
    expect((await txns.list(u)).length).toBe(2);
    expect(await balance(u, mae)).toBe(900);
  });

  test("counting an expense toward a commitment by hand, and undoing it", async () => {
    const u = fresh();
    const cimb = await account(u, "CIMB Current", "CIMB", 5000);
    const car = await liabilities.create(u, { category: "debt", name: "Car loan", total_balance: 800, monthly_payment: 800 });
    const t = await txns.create(u, { type: "expense", amount: 800, description: "Transfer to EN AHMAD", category: "shopping", allocation_id: cimb });

    const linked = await liabilities.applyMatch(u, t?.id as number, car?.id as number);
    expect(linked).toMatchObject({ liability_id: car?.id, category: "debt", description: "Car loan" });
    expect(await liabilities.getById(u, car?.id as number)).toMatchObject({ total_balance: 0, status: "INACTIVE" });
    expect(await liabilities.canUndoMatch(u, t?.id as number)).toBe(true);
    await expect(liabilities.applyMatch(u, t?.id as number, car?.id as number)).rejects.toThrow(/already/);

    // Changing the amount re-applies it; undo restores the original and what the link overwrote.
    await txns.update(u, t?.id as number, { amount: 500 });
    expect((await liabilities.getById(u, car?.id as number))?.total_balance).toBe(300);
    await liabilities.undoMatch(u, t?.id as number);
    expect(await liabilities.getById(u, car?.id as number)).toMatchObject({ total_balance: 800, status: "ACTIVE" });
    expect(await txns.getById(u, t?.id as number)).toMatchObject({ liability_id: null, category: "shopping", description: "Transfer to EN AHMAD" });
    await expect(liabilities.undoMatch(u, t?.id as number)).rejects.toThrow(/could be undone/);

    const income = await txns.create(u, { type: "income", amount: 800 });
    await expect(liabilities.applyMatch(u, income?.id as number, car?.id as number)).rejects.toThrow(/only an expense/);
    await expect(liabilities.applyMatch(u, 999999, car?.id as number)).rejects.toThrow(/not found/);
    await txns.remove(u, t?.id as number);
  });

  test("the log can be read after an id and pruned of old rows", async () => {
    const u = fresh();
    await account(u, "Maybank Savings", "Maybank", 100);
    expect(await capture.lastLogId(u)).toEqual({ id: 0 });
    await capture.ingest(u, MAE("You paid RM1.00 to X.", "2026-12-07T04:00:00.000Z"));
    const last = (await capture.lastLogId(u)).id as number;
    expect(last).toBeGreaterThan(0);
    expect(await capture.logAfter(u, last)).toEqual([]);
    expect(await capture.prune(u)).toEqual({ removed: 0 });
    await dbq.query("UPDATE pending_transactions SET created_at = '2020-01-01 00:00:00' WHERE user_id = ?", [u]);
    expect(await capture.prune(u)).toEqual({ removed: 1 });
  });
});
