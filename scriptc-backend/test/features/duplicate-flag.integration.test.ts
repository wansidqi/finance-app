import { beforeAll, describe, expect, test } from "vitest";

// Runs only when MYSQL_TEST_URL is set (see test/shared/mysql-client.integration.test.ts).
const url = process.env.MYSQL_TEST_URL;
const d = url ? describe : describe.skip;

d("possible-duplicate soft-flag (cross-device re-entry)", () => {
  let assets: typeof import("../../src/features/assets/assets.service");
  let txns: typeof import("../../src/features/transactions/transactions.service");
  let liab: typeof import("../../src/features/liabilities/liabilities.service");
  let rec: typeof import("../../src/features/recurring/recurring.service");
  let query: typeof import("../../src/shared/db").query;
  const user = "dupflag-" + Date.now();
  let line = 0;

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    const { runMigrations } = await import("../../src/shared/migrate");
    await runMigrations();
    assets = await import("../../src/features/assets/assets.service");
    txns = await import("../../src/features/transactions/transactions.service");
    liab = await import("../../src/features/liabilities/liabilities.service");
    rec = await import("../../src/features/recurring/recurring.service");
    query = (await import("../../src/shared/db")).query;
    const acct = await assets.createAccount(user, { name: "Main", category: "cash", amount: 1000, label: "Spending" });
    const lines = await assets.listAccountAllocations(user, acct?.id as number);
    line = lines[0].id as number;
  });

  const expense = (amount: number, body: Record<string, unknown> = {}) =>
    txns.create(user, { type: "expense", amount, category: "food", allocation_id: line, ...body });

  test("same-device repeat is not flagged, and the device id is trimmed and stored", async () => {
    const first = await expense(25.1, { device_id: "dev-a" });
    expect(first?.attention).toBeNull();
    expect(first?.origin_device_id).toBe("dev-a");
    const again = await expense(25.1, { device_id: "  dev-a  " });
    expect(again?.origin_device_id).toBe("dev-a");
    expect(again?.attention).toBeNull();
  });

  test("a different device's matching row within the hour is flagged; acknowledge clears only that flag", async () => {
    await expense(25.2, { device_id: "dev-a" });
    const twin = await expense(25.2, { device_id: "dev-b" });
    expect(twin?.origin_device_id).toBe("dev-b");
    expect(twin?.attention).toBe("possible_duplicate");

    const cleared = await txns.acknowledge(user, twin?.id as number);
    expect(cleared?.attention).toBeNull();
    expect((await txns.getById(user, twin?.id as number))?.attention).toBeNull();

    // Another user's acknowledge finds nothing (the route answers 404).
    expect(await txns.acknowledge("someone-else", twin?.id as number)).toBeNull();

    // A non-duplicate attention value is left alone.
    const waiting = await expense(25.3);
    await query("UPDATE transactions SET attention = 'needs_account' WHERE id = ? AND user_id = ?", [waiting?.id, user]);
    const kept = await txns.acknowledge(user, waiting?.id as number);
    expect(kept?.attention).toBe("needs_account");
  });

  test("a different amount is not flagged, and neither is a create with no device_id", async () => {
    await expense(26.1, { device_id: "dev-a" });
    const otherAmount = await expense(26.2, { device_id: "dev-b" });
    expect(otherAmount?.attention).toBeNull();

    await expense(27.1, { device_id: "dev-a" });
    const noDevice = await expense(27.1);
    expect(noDevice?.origin_device_id).toBeNull();
    expect(noDevice?.attention).toBeNull();
  });

  test("an over-long device_id is a 400", async () => {
    await expect(expense(28.1, { device_id: "x".repeat(65) })).rejects.toMatchObject({ status: 400 });
  });

  test("Pay now goes through the same flag check", async () => {
    const acct = await assets.createAccount(user, { name: "Bills account", category: "cash", amount: 500 });
    const payLine = (await assets.listAccountAllocations(user, acct?.id as number))[0].id as number;
    await txns.create(user, { type: "expense", amount: 40.1, category: "bills", allocation_id: payLine, device_id: "dev-a" });
    const l = await liab.create(user, { category: "Commitment", name: "Rent", monthly_payment: 40.1, total_balance: 400 });
    const paid = await liab.pay(user, l?.id as number, { amount: 40.1, asset_id: acct?.id as number, device_id: "dev-b" });
    expect(paid?.origin_device_id).toBe("dev-b");
    expect(paid?.attention).toBe("possible_duplicate");
  });

  test("recording a repeat from another device is flagged too", async () => {
    const source = await expense(50.1, { device_id: "dev-a", occurred_at: "2026-01-31T08:00:00.000Z" });
    const r = await rec.create(user, { transaction_id: source?.id as number, frequency: "MONTHLY" });
    const made = await rec.record(user, r?.id as number, { device_id: "dev-b" });
    expect(made?.origin_device_id).toBe("dev-b");
    expect(made?.attention).toBe("possible_duplicate");
  });
});
