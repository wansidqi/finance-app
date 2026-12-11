import { beforeAll, describe, expect, test } from "vitest";

const url = process.env.MYSQL_TEST_URL;
const d = url ? describe : describe.skip;

d("offline write dedup (client_uuid)", () => {
  let txns: typeof import("../../src/features/transactions/transactions.service");
  let liabilities: typeof import("../../src/features/liabilities/liabilities.service");
  let assets: typeof import("../../src/features/assets/assets.service");
  const user = "dedup-" + Date.now();
  const other = user + "-other";

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    const { runMigrations } = await import("../../src/shared/migrate");
    await runMigrations();
    txns = await import("../../src/features/transactions/transactions.service");
    liabilities = await import("../../src/features/liabilities/liabilities.service");
    assets = await import("../../src/features/assets/assets.service");
  });

  test("creating with the same client_uuid twice applies once and returns the same row", async () => {
    const account: any = await assets.createAccount(user, { name: "Bank", category: "cash", amount: 1000, label: "Main" });
    const lineId = (await assets.listAccountAllocations(user, account.id))[0].id as number;

    const first: any = await txns.create(user, { type: "expense", amount: 100, category: "food", allocation_id: lineId, client_uuid: "uuid-txn-1" });
    const second: any = await txns.create(user, { type: "expense", amount: 999, category: "food", allocation_id: lineId, client_uuid: "uuid-txn-1" });
    expect(second.id).toBe(first.id);
    expect(second.amount).toBe(100);

    const lines = await assets.listAccountAllocations(user, account.id);
    expect(lines[0].amount).toBe(900);
    expect((await txns.list(user)).length).toBe(1);

    // The dedup key is per user: another account may reuse the same uuid.
    const otherAccount: any = await assets.createAccount(other, { name: "Bank", category: "cash", amount: 1000, label: "Main" });
    const theirs: any = await txns.create(other, {
      type: "expense",
      amount: 100,
      category: "food",
      allocation_id: (await assets.listAccountAllocations(other, otherAccount.id))[0].id,
      client_uuid: "uuid-txn-1",
    });
    expect(theirs.id).not.toBe(first.id);
    expect((await txns.list(other)).length).toBe(1);
  });

  test("paying with the same client_uuid twice settles once", async () => {
    const account: any = await assets.createAccount(user, { name: "Second", category: "cash", amount: 1000, label: "Main" });
    const debt: any = await liabilities.create(user, { name: "Car", category: "debt", total_balance: 500, monthly_payment: 200 });
    await liabilities.pay(user, debt.id, { amount: 200, asset_id: account.id, client_uuid: "uuid-pay-1" });
    await liabilities.pay(user, debt.id, { amount: 200, asset_id: account.id, client_uuid: "uuid-pay-1" });

    const after = (await liabilities.getById(user, debt.id)) as any;
    expect(after.total_balance).toBe(300);
    const payments = ((await txns.list(user)) as any[]).filter((t) => t.liability_id === debt.id);
    expect(payments.length).toBe(1);
  });

  test("an over-long client_uuid is refused", async () => {
    await expect(txns.create(user, { type: "expense", amount: 1, client_uuid: "x".repeat(65) })).rejects.toThrow(/client_uuid/);
  });
});
