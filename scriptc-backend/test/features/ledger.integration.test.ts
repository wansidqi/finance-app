import { beforeAll, describe, expect, test } from "vitest";

// Runs only when MYSQL_TEST_URL is set (see test/shared/mysql-client.integration.test.ts).
const url = process.env.MYSQL_TEST_URL;
const d = url ? describe : describe.skip;

d("accounts, allocations and the transaction ledger", () => {
  let assets: typeof import("../../src/features/assets/assets.service");
  let txns: typeof import("../../src/features/transactions/transactions.service");
  const user = "ledger-" + Date.now();

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    const { runMigrations } = await import("../../src/shared/migrate");
    await runMigrations();
    assets = await import("../../src/features/assets/assets.service");
    txns = await import("../../src/features/transactions/transactions.service");
  });

  async function amountOf(allocationId: number): Promise<number> {
    const rows = await assets.listAllocations(user);
    return rows.find((r) => r.id === allocationId)?.amount as number;
  }

  let accountId = 0;
  let spending = 0;
  let savings = 0;

  test("creating an account with an amount makes a default line and a history entry", async () => {
    const acct = await assets.createAccount(user, { name: " Maybank ", category: "cash", amount: 100, label: "Spending" });
    accountId = acct?.id as number;
    expect(acct?.name).toBe("Maybank");
    expect(acct?.price).toBe(100);
    expect(acct?.categories).toEqual(["CASH"]);
    const lines = await assets.listAccountAllocations(user, accountId);
    spending = lines[0].id as number;
    expect(lines[0].is_default).toBe(1);
    expect((await assets.accountHistory(user, accountId)).length).toBe(1);
    const sav = await assets.addAllocation(user, { asset_id: accountId, label: "Savings", category: "CASH", amount: 50 });
    savings = sav?.id as number;
    expect(sav?.is_default).toBe(0);
  });

  test("allocation validation", async () => {
    await expect(assets.addAllocation(user, { asset_id: accountId, category: "CASH", amount: 0 })).rejects.toMatchObject({ status: 400 });
    await expect(assets.addAllocation(user, { asset_id: accountId, category: "FOO", amount: 5 })).rejects.toMatchObject({ status: 400 });
    await expect(assets.addAllocation(user, { asset_id: 999999, category: "CASH", amount: 5 })).rejects.toMatchObject({ status: 404 });
  });

  test("editing a line may set the amount to 0; creating one may not", async () => {
    const zero = await assets.addAllocation(user, { asset_id: accountId, label: "Zero", category: "CASH", amount: 5 });
    const updated = await assets.updateAllocation(user, zero?.id as number, { amount: 0 });
    expect(updated?.amount).toBe(0);
  });

  test("an expense lowers the line; editing and deleting reverse exactly", async () => {
    const t = await txns.create(user, { type: "expense", amount: 30, category: "food", allocation_id: spending });
    const id = t?.id as number;
    expect(t?.applied_delta).toBe(-30);
    expect(await amountOf(spending)).toBe(70);

    await txns.update(user, id, { amount: 50 });
    expect(await amountOf(spending)).toBe(50);

    await txns.update(user, id, { allocation_id: savings });
    expect(await amountOf(spending)).toBe(100);
    expect(await amountOf(savings)).toBe(0);

    await txns.remove(user, id);
    expect(await amountOf(savings)).toBe(50);
    expect(await txns.getById(user, id)).toBeNull();
  });

  test("income raises; a transfer moves From down and To up", async () => {
    await txns.create(user, { type: "income", amount: 20, allocation_id: spending });
    expect(await amountOf(spending)).toBe(120);
    const tr = await txns.create(user, { type: "transfer", amount: 40, allocation_id: spending, to_allocation_id: savings, category: "ignored" });
    expect(tr?.category).toBeNull();
    expect(await amountOf(spending)).toBe(80);
    expect(await amountOf(savings)).toBe(90);
    await expect(txns.create(user, { type: "transfer", amount: 1, allocation_id: spending, to_allocation_id: spending })).rejects.toMatchObject({ status: 400 });
    await txns.remove(user, tr?.id as number);
    expect(await amountOf(spending)).toBe(120);
    expect(await amountOf(savings)).toBe(50);
  });

  test("a deleted line stops being applied; invalid input is 400", async () => {
    const extra = await assets.addAllocation(user, { asset_id: accountId, label: "Tmp", category: "CASH", amount: 10 });
    const t = await txns.create(user, { type: "expense", amount: 5, allocation_id: extra?.id as number });
    await assets.deleteAllocation(user, extra?.id as number);
    await txns.update(user, t?.id as number, { amount: 6 });
    expect((await txns.getById(user, t?.id as number))?.applied_delta).toBeNull();
    await expect(txns.create(user, { type: "expense", amount: -1 })).rejects.toMatchObject({ status: 400 });
    await expect(txns.create(user, { type: "bogus", amount: 1 })).rejects.toMatchObject({ status: 400 });
  });

  test("move, set total, default line and deleting the account", async () => {
    await assets.moveBetweenAllocations(user, spending, savings, 20);
    expect(await amountOf(spending)).toBe(100);
    expect(await amountOf(savings)).toBe(70);
    await expect(assets.moveBetweenAllocations(user, spending, savings, 9999)).rejects.toMatchObject({ status: 400 });
    expect(await assets.setAccountTotal(user, accountId, 200, spending)).toBe(30);
    expect(await amountOf(spending)).toBe(130);
    await assets.setDefaultAllocation(user, savings);
    const lines = await assets.listAccountAllocations(user, accountId);
    expect(lines.filter((l) => l.is_default === 1).map((l) => l.id)).toEqual([savings]);
    await assets.deleteAccount(user, accountId);
    expect(await assets.getAccount(user, accountId)).toBeNull();
    expect((await assets.listAllocations(user)).length).toBe(0);
  });

  test("another user cannot touch these rows", async () => {
    const acct = await assets.createAccount(user, { name: "Mine", category: "CASH", amount: 10 });
    const lines = await assets.listAccountAllocations(user, acct?.id as number);
    const t = await txns.create("intruder", { type: "expense", amount: 5, allocation_id: lines[0].id as number });
    expect(t?.applied_delta).toBeNull();
    expect((await assets.listAccountAllocations(user, acct?.id as number))[0].amount).toBe(10);
    expect(await txns.getById("intruder", 1)).toBeNull();
  });
});
