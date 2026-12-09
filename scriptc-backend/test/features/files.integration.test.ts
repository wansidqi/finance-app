import { beforeAll, describe, expect, test } from "vitest";
import { base64Size } from "../../src/shared/blob";

describe("base64Size (pure)", () => {
  test("decoded length without decoding; rejects non-base64", () => {
    expect(base64Size("d", "")).toBe(0);
    expect(base64Size("d", "aGk=")).toBe(2);
    expect(base64Size("d", "aGVsbG8=")).toBe(5);
    expect(base64Size("d", "aGVsbA==")).toBe(4);
    expect(base64Size("d", "YWJj")).toBe(3);
    expect(() => base64Size("d", "abc")).toThrow(/base64/);
    expect(() => base64Size("d", "a$b=")).toThrow(/base64/);
    expect(() => base64Size("d", 5)).toThrow(/base64/);
  });
  test("over 10 MB is refused", () => {
    expect(() => base64Size("d", "AAAA".repeat(Math.ceil((10 * 1024 * 1024) / 3) + 1))).toThrow(/too large/);
  });
});

const url = process.env.MYSQL_TEST_URL;
const d = url ? describe : describe.skip;

d("receipts, vault and backup against a database", () => {
  let receipts: typeof import("../../src/features/receipts/receipts.service");
  let vault: typeof import("../../src/features/vault/vault.service");
  let backup: typeof import("../../src/features/backup/backup.service");
  let txns: typeof import("../../src/features/transactions/transactions.service");
  const user = "files-" + Date.now();
  const other = user + "-b";

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    const { runMigrations } = await import("../../src/shared/migrate");
    await runMigrations();
    receipts = await import("../../src/features/receipts/receipts.service");
    vault = await import("../../src/features/vault/vault.service");
    backup = await import("../../src/features/backup/backup.service");
    txns = await import("../../src/features/transactions/transactions.service");
  });

  test("receipts: size is computed, lists have no bytes, other users' transactions are refused, deleting the transaction removes them", async () => {
    const t = await txns.create(user, { type: "expense", amount: 5, category: "x" });
    const tid = t?.id as number;
    await expect(receipts.add(user, { transaction_id: tid, file_name: "a.png", mime_type: "image/png", data: "not base64!" })).rejects.toThrow(/base64/);
    await expect(receipts.add(other, { transaction_id: tid, file_name: "a.png", mime_type: "image/png", data: "aGk=" })).rejects.toThrow(/not found/);
    await expect(receipts.add(user, { transaction_id: tid, file_name: " ", mime_type: "image/png", data: "aGk=" })).rejects.toThrow(/file_name/);

    const r1 = await receipts.add(user, { transaction_id: tid, file_name: "a.png", mime_type: "image/png", data: "aGk=" });
    const r2 = await receipts.add(user, { transaction_id: tid, file_name: "b.pdf", mime_type: "application/pdf", size_bytes: 999, data: "aGVsbG8=" });
    expect(r1?.size_bytes).toBe(2);
    expect(r2?.size_bytes).toBe(5);

    const list = await receipts.forTransaction(user, tid);
    expect(list.map((r) => r.file_name)).toEqual(["b.pdf", "a.png"]);
    expect(list[0]).not.toHaveProperty("data");
    expect(typeof list[0].created_at).toBe("string");
    expect(await receipts.forTransaction(other, tid)).toEqual([]);

    expect((await receipts.getById(user, r2?.id as number))?.data).toBe("aGVsbG8=");
    expect(await receipts.getById(other, r2?.id as number)).toBeNull();

    await receipts.remove(user, r1?.id as number);
    expect((await receipts.forTransaction(user, tid)).length).toBe(1);
    await txns.remove(user, tid);
    expect(await receipts.forTransaction(user, tid)).toEqual([]);
  });

  test("vault: create, list without bytes, update keeps or swaps the file, delete", async () => {
    await expect(vault.create(user, { name: "", file_name: "p.pdf", mime_type: "application/pdf", data: "aGk=" })).rejects.toThrow(/name/);
    const a = await vault.create(user, { name: "Passport", file_name: "p.pdf", mime_type: "application/pdf", data: "aGk=", expiry_date: "2030-01-01", note: "renew", folder: "ID" });
    const b = await vault.create(user, { name: "Car policy", file_name: "c.pdf", mime_type: "application/pdf", data: "aGVsbG8=" });
    expect(a).toMatchObject({ category: "document", size_bytes: 2, folder: "ID", expiry_date: "2030-01-01" });
    expect(b).toMatchObject({ expiry_date: null, note: null, folder: null });

    const list = await vault.list(user);
    expect(list.map((r) => r.name)).toEqual(["Car policy", "Passport"]);
    expect(list[0]).not.toHaveProperty("data");
    expect(await vault.list(other)).toEqual([]);

    const renamed = await vault.update(user, a?.id as number, { name: "Passport 2" });
    expect(renamed).toMatchObject({ name: "Passport 2", expiry_date: null, note: null, folder: null, size_bytes: 2, data: "aGk=" });

    const swapped = await vault.update(user, a?.id as number, { name: "Passport 2", file: { file_name: "new.png", mime_type: "image/png", data: "aGVsbG8=" } });
    expect(swapped).toMatchObject({ file_name: "new.png", mime_type: "image/png", size_bytes: 5, data: "aGVsbG8=" });
    await expect(vault.update(user, a?.id as number, { name: "x", file: { file_name: "n", mime_type: "m", data: "zz" } })).rejects.toThrow(/base64/);
    expect(await vault.update(other, a?.id as number, { name: "hijack" })).toBeNull();
    expect((await vault.getById(user, a?.id as number))?.name).toBe("Passport 2");

    await vault.remove(user, b?.id as number);
    expect((await vault.list(user)).length).toBe(1);
  });

  test("backup: settings default, merge, validate; history newest first", async () => {
    const s0 = await backup.getSettings(user);
    expect(s0).toMatchObject({ auto_backup_enabled: 0, encryption_enabled: 0, google_account_email: null, last_backup_status: null });

    const s1 = await backup.putSettings(user, { auto_backup_enabled: true, google_account_email: "me@example.com" });
    expect(s1).toMatchObject({ auto_backup_enabled: 1, encryption_enabled: 0, google_account_email: "me@example.com" });
    const s2 = await backup.putSettings(user, { last_backup_status: "SUCCESS", last_backup_at: "2026-01-01T00:00:00.000Z" });
    expect(s2).toMatchObject({ auto_backup_enabled: 1, last_backup_status: "SUCCESS", last_backup_at: "2026-01-01T00:00:00.000Z" });
    await expect(backup.putSettings(user, { last_backup_status: "DONE" })).rejects.toThrow(/PENDING/);
    await expect(backup.putSettings(user, { retention_daily: -1 })).rejects.toThrow(/negative/);
    await expect(backup.putSettings(user, { auto_backup_enabled: "yes" })).rejects.toThrow(/boolean/);
    expect((await backup.getSettings(other)).auto_backup_enabled).toBe(0);

    const h1 = await backup.record(user, { filename: "b1.zip", schema_version: 10, app_version: "1.0.0", size_bytes: 123, encrypted: true, status: "SUCCESS", drive_file_id: "d1" });
    const h2 = await backup.record(user, { filename: "b2.zip", schema_version: 10, app_version: "1.0.0", status: "FAILED", error_message: "offline" });
    expect(h1).toMatchObject({ encrypted: 1, status: "SUCCESS", size_bytes: 123 });
    expect(h2).toMatchObject({ encrypted: 0, size_bytes: 0, error_message: "offline" });
    await expect(backup.record(user, { filename: "x", schema_version: 1, app_version: "1", status: "NOPE" })).rejects.toThrow(/PENDING/);
    await expect(backup.record(user, { schema_version: 1, app_version: "1" })).rejects.toThrow(/filename/);

    expect((await backup.history(user)).map((r) => r.filename)).toEqual(["b2.zip", "b1.zip"]);
    expect(await backup.history(other)).toEqual([]);
    await backup.remove(user, h2?.id as number);
    expect((await backup.history(user)).length).toBe(1);
  });
});
