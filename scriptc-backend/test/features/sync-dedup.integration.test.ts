import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, describe, expect, test } from "vitest";

const url = process.env.MYSQL_TEST_URL;
const d = url ? describe : describe.skip;

d("offline write dedup (client_uuid)", () => {
  let txns: typeof import("../../src/features/transactions/transactions.service");
  let liabilities: typeof import("../../src/features/liabilities/liabilities.service");
  let assets: typeof import("../../src/features/assets/assets.service");
  let recurring: typeof import("../../src/features/recurring/recurring.service");
  let receipts: typeof import("../../src/features/receipts/receipts.service");
  let vault: typeof import("../../src/features/vault/vault.service");
  const user = "dedup-" + Date.now();
  const other = user + "-other";

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    process.env.FILE_STORAGE_DIR = join(tmpdir(), "finance-dedup-test-" + Date.now());
    const { runMigrations } = await import("../../src/shared/migrate");
    await runMigrations();
    txns = await import("../../src/features/transactions/transactions.service");
    liabilities = await import("../../src/features/liabilities/liabilities.service");
    assets = await import("../../src/features/assets/assets.service");
    recurring = await import("../../src/features/recurring/recurring.service");
    receipts = await import("../../src/features/receipts/receipts.service");
    vault = await import("../../src/features/vault/vault.service");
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

  test("recording a repeat with the same client_uuid twice records once", async () => {
    const account: any = await assets.createAccount(user, { name: "Gym Bank", category: "cash", amount: 1000, label: "Main" });
    const lineId = (await assets.listAccountAllocations(user, account.id))[0].id as number;
    const base: any = await txns.create(user, {
      type: "expense",
      amount: 50,
      category: "bills",
      description: "Gym",
      allocation_id: lineId,
      occurred_at: "2026-01-31T08:00:00.000Z",
    });
    const repeat: any = await recurring.create(user, { transaction_id: base.id, frequency: "MONTHLY" });

    const first: any = await recurring.record(user, repeat.id, { client_uuid: "uuid-record-1" });
    const second: any = await recurring.record(user, repeat.id, { client_uuid: "uuid-record-1" });
    expect(second.id).toBe(first.id);

    // The repeat's own base transaction also carries its id; the recording is the other one.
    const recorded = ((await txns.list(user)) as any[]).filter((t) => t.recurring_id === repeat.id && t.id !== base.id);
    expect(recorded.length).toBe(1);
    // Advanced exactly one step (recorded 2026-02-28, next due 2026-03-31), money moved once.
    expect((await recurring.getById(user, repeat.id))?.next_due).toBe("2026-03-31");
    const lines = await assets.listAccountAllocations(user, account.id);
    expect(lines[0].amount).toBe(900);

    await expect(recurring.record(user, repeat.id, { client_uuid: "x".repeat(65) })).rejects.toThrow(/client_uuid/);
  });

  test("uploading a receipt with the same client_uuid twice stores it once", async () => {
    const t: any = await txns.create(user, { type: "expense", amount: 5, category: "x" });
    const first: any = await receipts.add(user, {
      transaction_id: t.id,
      file_name: "a.png",
      mime_type: "image/png",
      data: "aGk=",
      client_uuid: "uuid-receipt-1",
    });
    const second: any = await receipts.add(user, {
      transaction_id: t.id,
      file_name: "other.png",
      mime_type: "image/png",
      data: "aGVsbG8=",
      client_uuid: "uuid-receipt-1",
    });
    expect(second.id).toBe(first.id);
    expect(second.file_name).toBe("a.png");
    expect(second.data).toBe("aGk=");
    expect((await receipts.forTransaction(user, t.id)).length).toBe(1);

    await expect(
      receipts.add(user, { transaction_id: t.id, file_name: "a.png", mime_type: "image/png", data: "aGk=", client_uuid: "x".repeat(65) }),
    ).rejects.toThrow(/client_uuid/);
  });

  test("creating a vault document with the same client_uuid twice stores it once", async () => {
    const name = "DedupDoc-" + Date.now();
    const first: any = await vault.create(user, {
      name,
      file_name: "p.pdf",
      mime_type: "application/pdf",
      data: "aGk=",
      client_uuid: "uuid-vault-1",
    });
    const second: any = await vault.create(user, {
      name,
      file_name: "other.pdf",
      mime_type: "application/pdf",
      data: "aGVsbG8=",
      client_uuid: "uuid-vault-1",
    });
    expect(second.id).toBe(first.id);
    expect(second.file_name).toBe("p.pdf");
    expect(second.data).toBe("aGk=");
    expect(((await vault.list(user)) as any[]).filter((v) => v.name === name).length).toBe(1);

    await expect(
      vault.create(user, { name, file_name: "p.pdf", mime_type: "application/pdf", data: "aGk=", client_uuid: "x".repeat(65) }),
    ).rejects.toThrow(/client_uuid/);
  });

  test("an over-long client_uuid is refused", async () => {
    await expect(txns.create(user, { type: "expense", amount: 1, client_uuid: "x".repeat(65) })).rejects.toThrow(/client_uuid/);
  });
});
