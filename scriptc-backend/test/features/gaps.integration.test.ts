import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, describe, expect, test } from "vitest";

// Runs only when MYSQL_TEST_URL is set (see test/shared/mysql-client.integration.test.ts).
const url = process.env.MYSQL_TEST_URL;
const d = url ? describe : describe.skip;

d("endpoints the app needs in server mode: links, balance delta, bulk receipts, match state", () => {
  let assets: typeof import("../../src/features/assets/assets.service");
  let txns: typeof import("../../src/features/transactions/transactions.service");
  let liab: typeof import("../../src/features/liabilities/liabilities.service");
  let rec: typeof import("../../src/features/recurring/recurring.service");
  let receipts: typeof import("../../src/features/receipts/receipts.service");
  const user = "gaps-" + Date.now();
  const other = user + "-other";
  let line = 0;
  let liabilityId = 0;
  let recurringId = 0;

  async function amountOf(id: number): Promise<number> {
    return (await assets.listAllocations(user)).find((r) => r.id === id)?.amount as number;
  }

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    // Test uploads go to the in-memory fake bucket, never the live S3 service.
    const { installFakeS3 } = await import("../shared/fake-s3");
    installFakeS3();
    const { runMigrations } = await import("../../src/shared/migrate");
    await runMigrations();
    assets = await import("../../src/features/assets/assets.service");
    txns = await import("../../src/features/transactions/transactions.service");
    liab = await import("../../src/features/liabilities/liabilities.service");
    rec = await import("../../src/features/recurring/recurring.service");
    receipts = await import("../../src/features/receipts/receipts.service");
    const acct = await assets.createAccount(user, { name: "Bank", category: "cash", amount: 100, label: "Main" });
    line = (await assets.listAccountAllocations(user, acct?.id as number))[0].id as number;
    liabilityId = (await liab.create(user, { category: "loan", name: "Car", total_balance: 1000, monthly_payment: 300 }))?.id as number;
    const seed = await txns.create(user, { type: "expense", amount: 50, category: "bills", allocation_id: line, occurred_at: "2026-01-31T08:00:00.000Z" });
    recurringId = (await rec.create(user, { transaction_id: seed?.id, frequency: "MONTHLY" }))?.id as number;
  });

  test("adjust adds a delta atomically, lands on zero, goes negative, and ignores a missing line", async () => {
    const start = await amountOf(line);
    expect(await assets.adjustBalance(user, line, 25.5)).toBe(true);
    expect(await amountOf(line)).toBe(Math.round((start + 25.5) * 100) / 100);
    expect(await assets.adjustBalance(user, line, -(await amountOf(line)))).toBe(true);
    expect(await amountOf(line)).toBe(0);
    expect(await assets.adjustBalance(user, line, -10)).toBe(true);
    expect(await amountOf(line)).toBe(-10);
    expect(await assets.adjustBalance(user, line, 10)).toBe(true);
    expect(await assets.adjustBalance(user, line, 0)).toBe(false);
    expect(await assets.adjustBalance(user, 999999999, 5)).toBe(false);
    expect(await assets.adjustBalance(other, line, 5)).toBe(false);
    expect(await amountOf(line)).toBe(0);
  });

  test("ten concurrent adjusts all count", async () => {
    await Promise.all(Array.from({ length: 10 }, () => assets.adjustBalance(user, line, 1)));
    expect(await amountOf(line)).toBe(10);
  });

  test("create with a commitment, a repeat and capture fields keeps them; foreign ids are refused", async () => {
    const t = (await txns.create(user, {
      type: "expense", amount: 5, allocation_id: line, liability_id: liabilityId, recurring_id: recurringId,
      capture_source: "notification", capture_app: "my.bank", capture_hint: "1234",
    })) as any;
    expect(t).toMatchObject({ liability_id: liabilityId, recurring_id: recurringId, capture_source: "notification", capture_app: "my.bank", capture_hint: "1234" });
    expect(await amountOf(line)).toBe(5);
    await expect(txns.create(other, { type: "expense", amount: 5, liability_id: liabilityId })).rejects.toThrow(/commitment not found/);
    await expect(txns.create(other, { type: "expense", amount: 5, recurring_id: recurringId })).rejects.toThrow(/repeat not found/);
    const plain = (await txns.create(user, { type: "expense", amount: 1, allocation_id: line })) as any;
    expect(plain).toMatchObject({ liability_id: null, recurring_id: null, capture_source: null });
  });

  test("a rejected create leaves no row and no balance change", async () => {
    const before = (await txns.list(user)).length;
    const bal = await amountOf(line);
    await expect(txns.create(user, { type: "expense", amount: 5, allocation_id: line, liability_id: 999999999 })).rejects.toThrow(/not found/);
    expect((await txns.list(user)).length).toBe(before);
    expect(await amountOf(line)).toBe(bal);
  });

  test("link ties an existing transaction; it needs one id and refuses other people's rows", async () => {
    const t = (await txns.create(user, { type: "expense", amount: 2, allocation_id: line })) as any;
    await expect(txns.link(user, t.id, {})).rejects.toThrow(/required/);
    await expect(txns.link(user, 999999999, { liability_id: liabilityId })).rejects.toThrow(/transaction not found/);
    await expect(txns.link(user, t.id, { liability_id: 999999999 })).rejects.toThrow(/commitment not found/);
    await expect(txns.link(other, t.id, { liability_id: liabilityId })).rejects.toThrow(/not found/);
    const linked = (await txns.link(user, t.id, { liability_id: liabilityId })) as any;
    expect(linked.liability_id).toBe(liabilityId);
    expect(linked.recurring_id).toBeNull();
    const both = (await txns.link(user, t.id, { recurring_id: recurringId })) as any;
    expect(both).toMatchObject({ liability_id: liabilityId, recurring_id: recurringId });
  });

  test("confirmByAlert fills empty capture fields and keeps ones already set", async () => {
    const t = (await txns.create(user, { type: "expense", amount: 3, allocation_id: line })) as any;
    await expect(txns.confirmByAlert(user, t.id, {})).rejects.toThrow(/source/);
    await expect(txns.confirmByAlert(user, 999999999, { source: "notification" })).rejects.toThrow(/not found/);
    await expect(txns.confirmByAlert(other, t.id, { source: "notification" })).rejects.toThrow(/not found/);
    const first = (await txns.confirmByAlert(user, t.id, { source: "notification", app: "a.bank", hint: "1111" })) as any;
    expect(first).toMatchObject({ capture_source: "notification", capture_app: "a.bank", capture_hint: "1111" });
    const second = (await txns.confirmByAlert(user, t.id, { source: "sms", app: "b.bank", hint: "2222" })) as any;
    expect(second).toMatchObject({ capture_source: "notification", capture_app: "a.bank", capture_hint: "1111" });
  });

  test("bulk receipt delete removes only that transaction's files and only for its owner", async () => {
    const a = (await txns.create(user, { type: "expense", amount: 1, allocation_id: line })) as any;
    const b = (await txns.create(user, { type: "expense", amount: 1, allocation_id: line })) as any;
    await receipts.add(user, { transaction_id: a.id, file_name: "1.png", mime_type: "image/png", data: "aGk=" });
    await receipts.add(user, { transaction_id: a.id, file_name: "2.png", mime_type: "image/png", data: "aGk=" });
    await receipts.add(user, { transaction_id: b.id, file_name: "3.png", mime_type: "image/png", data: "aGk=" });
    expect(await receipts.removeForTransaction(other, a.id)).toBe(0);
    expect(await receipts.removeForTransaction(user, a.id)).toBe(2);
    expect((await receipts.forTransaction(user, a.id)).length).toBe(0);
    expect((await receipts.forTransaction(user, b.id)).length).toBe(1);
    expect(await receipts.removeForTransaction(user, a.id)).toBe(0);
  });

  test("match state reports what a match overwrote, and nothing for an ordinary transaction", async () => {
    const t = (await txns.create(user, { type: "expense", amount: 40, category: "food", description: "Lunch", allocation_id: line })) as any;
    expect(await liab.matchState(user, t.id)).toEqual({ can_undo: false, previous_fields: null });
    await liab.applyMatch(user, t.id, liabilityId);
    const state = (await liab.matchState(user, t.id)) as any;
    expect(state.can_undo).toBe(true);
    expect(JSON.parse(state.previous_fields)).toEqual({ category: "food", description: "Lunch" });
    await liab.undoMatch(user, t.id);
    expect(await liab.matchState(user, t.id)).toEqual({ can_undo: false, previous_fields: null });
  });
});
