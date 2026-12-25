import { afterAll, beforeAll, describe, expect, test } from "vitest";

// Runs only when MYSQL_TEST_URL is set (see test/shared/crud.integration.test.ts).
const url = process.env.MYSQL_TEST_URL;
const d = url ? describe : describe.skip;

const HEX_KEY = "0123456789abcdef".repeat(4);

d("encryption at rest (store key set / unset)", () => {
  let txns: typeof import("../../src/features/transactions/transactions.service");
  let assets: typeof import("../../src/features/assets/assets.service");
  let goals: typeof import("../../src/features/goals/goals.service");
  let liabs: typeof import("../../src/features/liabilities/liabilities.service");
  let receipts: typeof import("../../src/features/receipts/receipts.service");
  let dbm: typeof import("../../src/shared/db");
  let storage: typeof import("../../src/shared/storage");
  let cfg: typeof import("../../src/shared/config").config;
  let rawObject: typeof import("../shared/fake-s3").rawObject;
  let prevKey = "";
  const user = "enc-" + Date.now();

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    const fakeS3 = await import("../shared/fake-s3");
    fakeS3.installFakeS3();
    rawObject = fakeS3.rawObject;
    const { runMigrations } = await import("../../src/shared/migrate");
    await runMigrations();
    txns = await import("../../src/features/transactions/transactions.service");
    assets = await import("../../src/features/assets/assets.service");
    goals = await import("../../src/features/goals/goals.service");
    liabs = await import("../../src/features/liabilities/liabilities.service");
    receipts = await import("../../src/features/receipts/receipts.service");
    dbm = await import("../../src/shared/db");
    storage = await import("../../src/shared/storage");
    cfg = (await import("../../src/shared/config")).config;
    prevKey = cfg.storeEncryptionKey;
    cfg.storeEncryptionKey = HEX_KEY;
  });

  afterAll(() => {
    cfg.storeEncryptionKey = prevKey;
  });

  async function raw(sql: string, params: unknown[]): Promise<any> {
    const rows = (await dbm.query(sql, params)) as any[];
    return rows[0];
  }

  test("transactions: description/note sealed in the DB, plaintext through the service", async () => {
    const t = await txns.create(user, { type: "expense", amount: 12, category: "food", description: "Secret Merchant XYZ", note: "hidden note" });
    const id = t?.id as number;
    expect(t?.description).toBe("Secret Merchant XYZ");
    expect(t?.note).toBe("hidden note");

    const stored = await raw("SELECT description, note FROM transactions WHERE id = ?", [id]);
    expect(stored.description.startsWith("enc:v1:")).toBe(true);
    expect(stored.note.startsWith("enc:v1:")).toBe(true);
    expect(stored.description).not.toContain("Secret Merchant");
    expect(stored.note).not.toContain("hidden note");

    const updated = await txns.update(user, id, { description: "Updated Secret" });
    expect(updated?.description).toBe("Updated Secret");
    expect(updated?.note).toBe("hidden note");
    const stored2 = await raw("SELECT description, note FROM transactions WHERE id = ?", [id]);
    expect(stored2.description.startsWith("enc:v1:")).toBe(true);
    expect(stored2.description).not.toContain("Updated Secret");
    expect((await txns.getById(user, id))?.note).toBe("hidden note");
    expect((await txns.list(user)).find((r) => r.id === id)?.description).toBe("Updated Secret");
  });

  test("assets: name/platform/note sealed, plaintext on read and after update", async () => {
    const acct = await assets.createAccount(user, { name: "Secret Bank XYZ", platform: "SecretPlatform", note: "asset secret note", category: "cash", amount: 100 });
    const id = acct?.id as number;
    expect(acct?.name).toBe("Secret Bank XYZ");
    expect(acct?.platform).toBe("SecretPlatform");
    expect(acct?.note).toBe("asset secret note");

    const stored = await raw("SELECT name, platform, note FROM assets WHERE id = ?", [id]);
    expect(stored.name.startsWith("enc:v1:")).toBe(true);
    expect(stored.platform.startsWith("enc:v1:")).toBe(true);
    expect(stored.note.startsWith("enc:v1:")).toBe(true);
    expect(stored.name).not.toContain("Secret Bank");
    expect(stored.note).not.toContain("asset secret");

    await assets.updateAccount(user, id, { name: "Renamed Secret Bank" });
    const stored2 = await raw("SELECT name FROM assets WHERE id = ?", [id]);
    expect(stored2.name.startsWith("enc:v1:")).toBe(true);
    expect((await assets.getAccount(user, id))?.name).toBe("Renamed Secret Bank");
  });

  test("goals and liabilities: name sealed, plaintext on read; liability rename goes through the raw patch path", async () => {
    const goal = await goals.create(user, { name: "Secret Trip Goal", target_amount: 100 });
    const gid = goal?.id as number;
    expect(goal?.name).toBe("Secret Trip Goal");
    const storedGoal = await raw("SELECT name FROM goals WHERE id = ?", [gid]);
    expect(storedGoal.name.startsWith("enc:v1:")).toBe(true);
    expect(storedGoal.name).not.toContain("Secret Trip");

    const liab = await liabs.create(user, { category: "debt", name: "Secret Loan XYZ", total_balance: 1000, monthly_payment: 50 });
    const lid = liab?.id as number;
    expect(liab?.name).toBe("Secret Loan XYZ");
    const storedLiab = await raw("SELECT name FROM liabilities WHERE id = ?", [lid]);
    expect(storedLiab.name.startsWith("enc:v1:")).toBe(true);
    expect(storedLiab.name).not.toContain("Secret Loan");

    const renamed = await liabs.update(user, lid, { name: "Renamed Secret Loan" });
    expect(renamed?.name).toBe("Renamed Secret Loan");
    const stored2 = await raw("SELECT name FROM liabilities WHERE id = ?", [lid]);
    expect(stored2.name.startsWith("enc:v1:")).toBe(true);
    expect(stored2.name).not.toContain("Renamed Secret");
  });

  test("objects: sealed in the bucket, plaintext through getObject/receipts; quota size stays plaintext", async () => {
    const key = storage.newStorageKey(user);
    await storage.putObject(key, Buffer.from("PLAINTEXT-MARKER-12345", "utf8"));
    const stored = rawObject(key);
    expect(stored).not.toBeNull();
    expect(stored!.subarray(0, 4).toString("utf8")).toBe("ENC1");
    expect(stored!.includes(Buffer.from("PLAINTEXT-MARKER", "utf8"))).toBe(false);
    expect((await storage.getObject(key))?.toString("utf8")).toBe("PLAINTEXT-MARKER-12345");

    const t = await txns.create(user, { type: "expense", amount: 5, category: "x" });
    const data = Buffer.from("receipt-secret-bytes", "utf8").toString("base64");
    const r = await receipts.add(user, { transaction_id: t?.id as number, file_name: "r.pdf", mime_type: "application/pdf", data });
    expect(r?.size_bytes).toBe(Buffer.byteLength("receipt-secret-bytes"));
    expect((await receipts.getById(user, r?.id as number))?.data).toBe(data);
    const row = await raw("SELECT storage_key FROM receipt_attachments WHERE id = ?", [r?.id as number]);
    const receiptBytes = rawObject(row.storage_key as string);
    expect(receiptBytes).not.toBeNull();
    expect(receiptBytes!.includes(Buffer.from("receipt-secret", "utf8"))).toBe(false);
  });

  test("key unset: plaintext stored byte-identical; sealed objects refuse; legacy rows still read once key returns", async () => {
    const sealedKey = storage.newStorageKey(user);
    await storage.putObject(sealedKey, Buffer.from("sealed bytes", "utf8"));
    let plainTxnId = 0;
    try {
      cfg.storeEncryptionKey = "";
      const plainKey = storage.newStorageKey(user);
      await storage.putObject(plainKey, Buffer.from("plain object", "utf8"));
      expect(rawObject(plainKey)?.toString("utf8")).toBe("plain object");
      expect((await storage.getObject(plainKey))?.toString("utf8")).toBe("plain object");
      await expect(storage.getObject(sealedKey)).rejects.toThrow(/STORE_ENCRYPTION_KEY is not set/);

      const t = await txns.create(user, { type: "expense", amount: 3, description: "Plain Merchant", note: "plain note" });
      plainTxnId = t?.id as number;
      const stored = await raw("SELECT description, note FROM transactions WHERE id = ?", [plainTxnId]);
      expect(stored.description).toBe("Plain Merchant");
      expect(stored.note).toBe("plain note");
    } finally {
      cfg.storeEncryptionKey = HEX_KEY;
    }
    // Legacy plaintext rows pass through shape() while the key is set.
    expect((await txns.getById(user, plainTxnId))?.description).toBe("Plain Merchant");
    expect((await storage.getObject(sealedKey))?.toString("utf8")).toBe("sealed bytes");
  });
});
