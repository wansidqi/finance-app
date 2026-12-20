import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, describe, expect, test, vi } from "vitest";
import { TEST_GOOGLE_CLIENT_ID, installGoogleStub, registerGoogleToken } from "./google-stub";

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
    expect(second).not.toHaveProperty("data");
    expect((await vault.getById(user, second.id))?.data).toBe("aGk=");
    expect(((await vault.list(user)) as any[]).filter((v) => v.name === name).length).toBe(1);

    await expect(
      vault.create(user, { name, file_name: "p.pdf", mime_type: "application/pdf", data: "aGk=", client_uuid: "x".repeat(65) }),
    ).rejects.toThrow(/client_uuid/);
  });

  test("an over-long client_uuid is refused", async () => {
    await expect(txns.create(user, { type: "expense", amount: 1, client_uuid: "x".repeat(65) })).rejects.toThrow(/client_uuid/);
  });
});

// The same dedup over the real routes (apiRouter.handle harness, as in hostile-http.integration.test.ts):
// a retry with the same client_uuid returns the first row and creates nothing; without one, two rows are made.
d("offline write dedup over HTTP (client_uuid)", () => {
  let api: typeof import("../../src/routes/index").apiRouter;
  let token = "";
  const stamp = Date.now();
  const due = new Date(Date.now() + 864e5 * 30).toISOString();

  async function call(method: string, path: string, body?: unknown, bearer?: string) {
    const headers: Record<string, string> = {};
    if (bearer !== undefined) headers.authorization = `Bearer ${bearer}`;
    const { HttpError } = await import("../../src/shared/errors");
    const raw = body === undefined ? "" : JSON.stringify(body);
    return api.handle(method, path, headers, raw, {}).catch((err: unknown) => {
      if (err instanceof HttpError) return { status: err.status, body: { error: err.message } };
      return { status: 500, body: { error: String(err) } };
    });
  }
  async function post(path: string, body: unknown): Promise<any> {
    const r = await call("POST", path, body, token);
    expect(r.status, `${path}: ${JSON.stringify(r.body)}`).toBe(201);
    return r.body as any;
  }
  async function list(path: string): Promise<any[]> {
    const r = await call("GET", path, undefined, token);
    expect(r.status, `${path}: ${JSON.stringify(r.body)}`).toBe(200);
    return r.body as any[];
  }
  async function makeAccount(name: string): Promise<any> {
    return post("/assets", { name, category: "CASH", amount: 1000, label: "Main" });
  }

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    process.env.GOOGLE_CLIENT_ID = TEST_GOOGLE_CLIENT_ID;
    installGoogleStub();
    const { runMigrations } = await import("../../src/shared/migrate");
    await runMigrations();
    api = (await import("../../src/routes/index")).apiRouter;
    (await import("../../src/shared/config")).config.googleClientId = TEST_GOOGLE_CLIENT_ID;
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    token = await registerGoogleToken(call, `dedup-http-${stamp}@example.com`);
  });

  test("POST /assets with the same client_uuid twice creates one account; without, two", async () => {
    const name = `dedup asset ${stamp}`;
    const first: any = await post("/assets", { name, category: "CASH", amount: 100, client_uuid: `uuid-asset-${stamp}` });
    const second: any = await post("/assets", { name: name + " retry", category: "CASH", amount: 999, client_uuid: `uuid-asset-${stamp}` });
    expect(second.id).toBe(first.id);
    expect(second.name).toBe(name);
    expect((await list("/assets")).filter((a) => a.name === name).length).toBe(1);

    const plain = `plain asset ${stamp}`;
    const a: any = await post("/assets", { name: plain, category: "CASH", amount: 100 });
    const b: any = await post("/assets", { name: plain, category: "CASH", amount: 100 });
    expect(b.id).not.toBe(a.id);
    expect((await list("/assets")).filter((x) => x.name === plain).length).toBe(2);
  });

  test("POST /assets/allocations with the same client_uuid twice creates one line; without, two", async () => {
    const account: any = await makeAccount(`alloc account ${stamp}`);
    const label = `dedup line ${stamp}`;
    const first: any = await post("/assets/allocations", { asset_id: account.id, category: "CASH", amount: 50, label, client_uuid: `uuid-alloc-${stamp}` });
    const second: any = await post("/assets/allocations", { asset_id: account.id, category: "CASH", amount: 999, label, client_uuid: `uuid-alloc-${stamp}` });
    expect(second.id).toBe(first.id);
    expect(second.amount).toBe(first.amount);
    expect((await list(`/assets/${account.id}/allocations`)).filter((x) => x.label === label).length).toBe(1);

    const plainLabel = `plain line ${stamp}`;
    const a: any = await post("/assets/allocations", { asset_id: account.id, category: "CASH", amount: 50, label: plainLabel });
    const b: any = await post("/assets/allocations", { asset_id: account.id, category: "CASH", amount: 50, label: plainLabel });
    expect(b.id).not.toBe(a.id);
    expect((await list(`/assets/${account.id}/allocations`)).filter((x) => x.label === plainLabel).length).toBe(2);
  });

  test("POST /liabilities with the same client_uuid twice creates one row; without, two", async () => {
    const name = `dedup liability ${stamp}`;
    const first: any = await post("/liabilities", { category: "debt", name, total_balance: 500, monthly_payment: 100, client_uuid: `uuid-liab-${stamp}` });
    const second: any = await post("/liabilities", { category: "debt", name: name + " retry", total_balance: 999, monthly_payment: 100, client_uuid: `uuid-liab-${stamp}` });
    expect(second.id).toBe(first.id);
    expect(second.name).toBe(name);
    expect((await list("/liabilities")).filter((x) => x.name === name).length).toBe(1);

    const plain: any = await post("/liabilities", { category: "debt", name, total_balance: 500, monthly_payment: 100 });
    const other: any = await post("/liabilities", { category: "debt", name, total_balance: 500, monthly_payment: 100 });
    expect(other.id).not.toBe(plain.id);
    expect((await list("/liabilities")).filter((x) => x.name === name).length).toBe(3);
  });

  test("POST /goals with the same client_uuid twice creates one goal; without, two", async () => {
    const name = `dedup goal ${stamp}`;
    const first: any = await post("/goals", { name, target_amount: 1000, client_uuid: `uuid-goal-${stamp}` });
    const second: any = await post("/goals", { name: name + " retry", target_amount: 9999, client_uuid: `uuid-goal-${stamp}` });
    expect(second.id).toBe(first.id);
    expect(second.name).toBe(name);
    expect((await list("/goals")).filter((x) => x.name === name).length).toBe(1);

    const a: any = await post("/goals", { name, target_amount: 1000 });
    const b: any = await post("/goals", { name, target_amount: 1000 });
    expect(b.id).not.toBe(a.id);
    expect((await list("/goals")).filter((x) => x.name === name).length).toBe(3);
  });

  test("POST /reminders with the same client_uuid twice creates one reminder; without, two", async () => {
    const name = `dedup reminder ${stamp}`;
    const first: any = await post("/reminders", { name, recurrence: "monthly", next_due_date: due, client_uuid: `uuid-rem-${stamp}` });
    const second: any = await post("/reminders", { name: name + " retry", recurrence: "monthly", next_due_date: due, client_uuid: `uuid-rem-${stamp}` });
    expect(second.id).toBe(first.id);
    expect(second.name).toBe(name);
    expect((await list("/reminders")).filter((x) => x.name === name).length).toBe(1);

    const a: any = await post("/reminders", { name, recurrence: "monthly", next_due_date: due });
    const b: any = await post("/reminders", { name, recurrence: "monthly", next_due_date: due });
    expect(b.id).not.toBe(a.id);
    expect((await list("/reminders")).filter((x) => x.name === name).length).toBe(3);
  });

  test("POST /recurring with the same client_uuid twice creates one repeat; without, two", async () => {
    const account: any = await makeAccount(`repeat account ${stamp}`);
    const line = ((await list(`/assets/${account.id}/allocations`))[0] as any).id as number;
    const base: any = await post("/transactions", {
      type: "expense",
      amount: 50,
      category: "bills",
      description: `dedup repeat ${stamp}`,
      allocation_id: line,
      occurred_at: "2026-01-31T08:00:00.000Z",
    });
    const first: any = await post("/recurring", { transaction_id: base.id, frequency: "MONTHLY", client_uuid: `uuid-rec-${stamp}` });
    const second: any = await post("/recurring", { transaction_id: base.id, frequency: "MONTHLY", client_uuid: `uuid-rec-${stamp}` });
    expect(second.id).toBe(first.id);
    expect((await list("/recurring")).filter((x) => x.id === first.id).length).toBe(1);

    const plainBase: any = await post("/transactions", {
      type: "expense",
      amount: 50,
      category: "bills",
      description: `plain repeat ${stamp}`,
      allocation_id: line,
      occurred_at: "2026-01-31T08:00:00.000Z",
    });
    const a: any = await post("/recurring", { transaction_id: plainBase.id, frequency: "MONTHLY" });
    const b: any = await post("/recurring", { transaction_id: plainBase.id, frequency: "MONTHLY" });
    expect(b.id).not.toBe(a.id);
    expect((await list("/recurring")).filter((x) => x.description === `plain repeat ${stamp}`).length).toBe(2);
  });

  test("an over-long client_uuid is refused over HTTP", async () => {
    const long = "x".repeat(65);
    for (const [path, body] of [
      ["/assets", { name: `long ${stamp}`, category: "CASH", amount: 1, client_uuid: long }],
      ["/goals", { name: `long ${stamp}`, target_amount: 1, client_uuid: long }],
      ["/liabilities", { category: "debt", name: `long ${stamp}`, total_balance: 1, client_uuid: long }],
      ["/reminders", { name: `long ${stamp}`, recurrence: "monthly", next_due_date: due, client_uuid: long }],
    ] as [string, unknown][]) {
      const r = await call("POST", path, body, token);
      expect(r.status, `${path}: ${JSON.stringify(r.body)}`).toBe(400);
      expect(JSON.stringify(r.body)).toContain("client_uuid is too long (max 64)");
    }
  });
});
