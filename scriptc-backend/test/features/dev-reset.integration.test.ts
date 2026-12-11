import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "vitest";

const url = process.env.MYSQL_TEST_URL;
const d = url ? describe : describe.skip;

d("dev resets (seed flag + delete-all)", () => {
  let imp: typeof import("../../src/features/import/import.service");
  let assets: typeof import("../../src/features/assets/assets.service");
  let receipts: typeof import("../../src/features/receipts/receipts.service");
  let txns: typeof import("../../src/features/transactions/transactions.service");
  let storage: typeof import("../../src/shared/storage");
  let cfg: typeof import("../../src/shared/config").config;
  let query: typeof import("../../src/shared/db").query;
  const user = "devreset-" + Date.now();
  const other = user + "-other";
  let seededKey = "";

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    process.env.FILE_STORAGE_DIR = join(tmpdir(), "finance-devreset-test-" + Date.now());
    const { runMigrations } = await import("../../src/shared/migrate");
    await runMigrations();
    imp = await import("../../src/features/import/import.service");
    assets = await import("../../src/features/assets/assets.service");
    receipts = await import("../../src/features/receipts/receipts.service");
    txns = await import("../../src/features/transactions/transactions.service");
    storage = await import("../../src/shared/storage");
    cfg = (await import("../../src/shared/config")).config;
    query = (await import("../../src/shared/db")).query;

    const account: any = await assets.createAccount(user, { name: "Bank", category: "cash", amount: 1000, label: "Main" });
    const lineId = (await assets.listAccountAllocations(user, account.id))[0].id as number;
    const t: any = await txns.create(user, { type: "expense", amount: 10, category: "food", allocation_id: lineId });
    await receipts.add(user, { transaction_id: t.id, file_name: "a.png", mime_type: "image/png", data: "aGVsbG8=" });
    const rows = (await query("SELECT storage_key FROM receipt_attachments WHERE user_id = ?", [user])) as any[];
    seededKey = rows[0].storage_key as string;
    await query("INSERT INTO data_seed_state (user_id, source_id) VALUES (?, 'dev-seed')", [user]);
    await assets.createAccount(other, { name: "OtherBank", category: "cash", amount: 5, label: "Main" });
  });

  afterAll(async () => {
    cfg.devResetSecret = "";
  });

  test("refused (403) unless DEV_RESET_SECRET is set and presented correctly", async () => {
    cfg.devResetSecret = "";
    await expect(imp.devResetFlag(user, "anything")).rejects.toMatchObject({ status: 403 });
    await expect(imp.devResetAll(user, "anything")).rejects.toThrow(/DEV_RESET_SECRET/);
    cfg.devResetSecret = "test-secret";
    await expect(imp.devResetFlag(user, "wrong")).rejects.toThrow(/Invalid dev reset secret/);
    await expect(imp.devResetFlag(user, undefined)).rejects.toThrow(/Invalid dev reset secret/);
    expect(storage.getObject(seededKey)?.toString()).toBe("hello");
    expect((await imp.seedState(user)).seeded).toBe(true);
  });

  test("flag reset clears only the flag, data and files stay", async () => {
    cfg.devResetSecret = "test-secret";
    await imp.devResetFlag(user, "test-secret");
    expect(await imp.seedState(user)).toMatchObject({ seeded: false });
    expect((await assets.listAccounts(user)).length).toBe(1);
    expect(storage.getObject(seededKey)?.toString()).toBe("hello");
  });

  test("delete-all wipes this user's rows, objects and flag — nobody else's", async () => {
    await query("INSERT INTO data_seed_state (user_id, source_id) VALUES (?, 'dev-seed')", [user]);
    const result: any = await imp.devResetAll(user, "test-secret");
    expect(result.seeded).toBe(false);
    expect(result.deleted.assets).toBeGreaterThan(0);
    expect(await imp.seedState(user)).toMatchObject({ seeded: false });
    expect(await assets.listAccounts(user)).toEqual([]);
    expect(storage.getObject(seededKey)).toBeNull();
    expect((await assets.listAccounts(other)).length).toBe(1);
  });
});
