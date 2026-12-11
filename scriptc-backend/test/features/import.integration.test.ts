import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, describe, expect, test } from "vitest";

const url = process.env.MYSQL_TEST_URL;
const d = url ? describe : describe.skip;

const ts = "2026-03-01T08:00:00.000Z";

// Shaped like rows read straight out of the app's SQLite (device ids, 0/1 flags, user_id NULL).
function dump() {
  return {
    payment_reminders: [{ id: 7, user_id: null, name: "Car loan", category: "loan", amount: 500, recurrence: "monthly", next_due_date: "2026-04-01", status: "ACTIVE", created_at: ts }],
    assets: [
      { id: 3, user_id: null, platform: "Maybank", category: "cash", name: "Savings", status: "ACTIVE", is_calculate: 1, created_at: ts },
      { id: 4, user_id: null, platform: "Gold", category: "gold", name: "Bars", status: "ACTIVE", is_calculate: 1, created_at: ts },
    ],
    asset_allocations: [
      { id: 10, asset_id: 3, label: "Main", amount: 900, is_mine: 1, is_zakatable: 1, is_default: 1, created_at: ts },
      { id: 11, asset_id: 4, label: "10g", amount: 2000, is_mine: 1, is_zakatable: 1, is_default: 1, created_at: ts },
      { id: 12, asset_id: 99, label: "Orphan", amount: 5, created_at: ts },
    ],
    liabilities: [{ id: 2, category: "loan", name: "Car", total_balance: 9000, monthly_payment: 500, status: "ACTIVE", reminder_id: 7, pay_from_asset_id: 3, created_at: ts }],
    liability_payments: [{ id: 1, liability_id: 2, amount: 500, paid_date: ts, created_at: ts }],
    recurring_transactions: [{ id: 5, type: "income", amount: 3000, day_of_month: 25, frequency: "MONTHLY", next_due: "2026-04-25", status: "ACTIVE", allocation_id: 10, created_at: ts }],
    transactions: [
      { id: 100, type: "expense", amount: 500, occurred_at: ts, category: "loan", allocation_id: 10, applied_delta: -500, liability_id: 2, created_at: ts },
      { id: 101, type: "income", amount: 3000, occurred_at: ts, category: "salary", allocation_id: 10, applied_delta: 3000, recurring_id: 5, created_at: ts },
      { id: 102, type: "expense", amount: 9, occurred_at: ts, category: "x", allocation_id: 555, applied_delta: -9, created_at: ts },
    ],
    goals: [{ id: 1, name: "Trip", target_amount: 1000, priority: 0, status: "ACTIVE", created_at: ts }],
    goal_sources: [{ id: 1, goal_id: 1, allocation_id: 10, earmark_amount: 300, created_at: ts }, { id: 2, goal_id: 1, allocation_id: 777, created_at: ts }],
    pending_transactions: [{ id: 1, source: "android", type: "expense", amount: 9, occurred_at: ts, fingerprint: "fp-1", status: "accepted", transaction_id: 100, created_at: ts }],
    capture_account_rules: [{ id: 1, source_app: "my.bank", account_hint: "1234", allocation_id: 10, asset_id: 3, updated_at: ts }],
    receipt_attachments: [{ id: 1, transaction_id: 100, file_name: "r.png", mime_type: "image/png", size_bytes: 5, data: "aGVsbG8=", created_at: ts }],
    vault_documents: [{ id: 1, category: "document", name: "Passport", file_name: "p.pdf", mime_type: "application/pdf", size_bytes: 2, data: "aGk=", created_at: ts }],
    tax_relief_caps: [{ id: 1, assessment_year: 2026, category_key: "lifestyle", cap_amount: 2500, created_at: ts }],
    zakat_tracker: [{ id: 1, category: "gold", last_paid_date: "2025-12-01", haul_start_date: "2025-01-01", status: "ACTIVE", created_at: ts }],
    backup_metadata: [{ id: 1, filename: "b.zip", schema_version: 17, app_version: "1.0.0", size_bytes: 10, encrypted: 1, status: "SUCCESS", created_at: ts }],
    ui_settings: [{ id: 1, hide_amounts: 1, theme_id: "rose" }],
    backup_settings: [{ id: 1, auto_backup_enabled: 1, google_account_email: "me@example.com" }],
    hijri_cache: [{ gregorian_date: "2026-01-01", hijri_date: "x" }],
  };
}

d("importing a device's SQLite data", () => {
  let imp: typeof import("../../src/features/import/import.service");
  let assets: typeof import("../../src/features/assets/assets.service");
  let txns: typeof import("../../src/features/transactions/transactions.service");
  let goals: typeof import("../../src/features/goals/goals.service");
  let receipts: typeof import("../../src/features/receipts/receipts.service");
  let liabilities: typeof import("../../src/features/liabilities/liabilities.service");
  let uiSettings: typeof import("../../src/shared/crud");
  const user = "imp-" + Date.now();

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    process.env.FILE_STORAGE_DIR = join(tmpdir(), "finance-import-test-" + Date.now());
    const { runMigrations } = await import("../../src/shared/migrate");
    await runMigrations();
    imp = await import("../../src/features/import/import.service");
    assets = await import("../../src/features/assets/assets.service");
    txns = await import("../../src/features/transactions/transactions.service");
    goals = await import("../../src/features/goals/goals.service");
    receipts = await import("../../src/features/receipts/receipts.service");
    liabilities = await import("../../src/features/liabilities/liabilities.service");
    uiSettings = await import("../../src/shared/crud");
  });

  test("validates the request", async () => {
    await expect(imp.importData(user, { tables: {} })).rejects.toThrow(/source_id/);
    await expect(imp.importData(user, { source_id: "dev", tables: [] })).rejects.toThrow(/tables/);
    await expect(imp.importData(user, { source_id: "dev", tables: { nope: [] } })).rejects.toThrow(/unknown table/);
    await expect(imp.importData(user, { source_id: "dev", tables: { assets: {} } })).rejects.toThrow(/array/);
  });

  test("dry run reports and keeps nothing", async () => {
    const out = await imp.importData(user, { source_id: "dev-a", dry_run: true, tables: dump() });
    expect(out.dry_run).toBe(true);
    expect((out.tables as any).assets).toMatchObject({ imported: 2 });
    expect(await assets.listAccounts(user)).toEqual([]);
    expect(await txns.list(user)).toEqual([]);
  });

  test("imports with remapped ids, skips orphans, ignores caches, and is repeatable", async () => {
    // Pre-existing server data shifts ids so a wrong remap cannot pass by luck.
    await assets.createAccount(user, { name: "Existing", category: "cash", amount: 1, label: "L" });

    const out = (await imp.importData(user, { source_id: "dev-a", tables: dump() })) as any;
    expect(out.tables.assets).toMatchObject({ imported: 2, skipped: 0 });
    expect(out.tables.asset_allocations).toMatchObject({ imported: 2, skipped: 1 });
    expect(out.tables.transactions).toMatchObject({ imported: 3 });
    expect(out.tables.goal_sources).toMatchObject({ imported: 1, skipped: 1 });
    expect(out.tables.receipt_attachments).toMatchObject({ imported: 1 });
    expect(out.ignored).toEqual(["hijri_cache"]);
    expect(out.warnings.join("\n")).toMatch(/asset_id 99/);
    expect(out.warnings.join("\n")).toMatch(/allocation_id 555/);

    const accounts = await assets.listAccounts(user);
    const savings = accounts.find((a: any) => a.name === "Savings") as any;
    expect(savings).toBeTruthy();
    expect(savings.id).not.toBe(3);
    const lines = await assets.listAccountAllocations(user, savings.id);
    const main = lines.find((l: any) => l.label === "Main") as any;
    expect(main).toMatchObject({ amount: 900 });

    const all = (await txns.list(user)) as any[];
    const loan = all.find((t) => t.category === "loan");
    expect(loan.allocation_id).toBe(main.id);
    expect(loan.applied_delta).toBe(-500);
    const car = (await liabilities.list(user)).find((l: any) => l.name === "Car") as any;
    expect(loan.liability_id).toBe(car.id);
    const dangling = all.find((t) => t.category === "x");
    expect(dangling.allocation_id).toBeNull();

    const rec = (await receipts.forTransaction(user, loan.id)) as any[];
    expect(rec.length).toBe(1);
    expect((await receipts.getById(user, rec[0].id))?.data).toBe("aGVsbG8=");

    const g = (await goals.list(user)) as any[];
    expect(g.length).toBe(1);
    expect(g[0].sources[0].allocation_id).toBe(main.id);

    const ui = await uiSettings.getSingleton((await import("../../src/features/ui-settings/ui-settings.model")).uiSettingsTable, user);
    expect(ui).toMatchObject({ hide_amounts: 1, theme_id: "rose" });

    // Same device again: nothing new, nothing duplicated.
    const again = (await imp.importData(user, { source_id: "dev-a", tables: dump() })) as any;
    expect(again.tables.assets).toMatchObject({ imported: 0, already_imported: 2 });
    expect(again.tables.transactions).toMatchObject({ imported: 0, already_imported: 3 });
    expect(again.tables.ui_settings).toMatchObject({ imported: 0, already_imported: 1 });
    expect((await txns.list(user)).length).toBe(3);
    expect((await assets.listAccounts(user)).length).toBe(3);
  });

  test("a second device merges natural keys instead of duplicating them", async () => {
    const out = (await imp.importData(user, { source_id: "dev-b", tables: dump() })) as any;
    expect(out.tables.zakat_tracker).toMatchObject({ imported: 0, merged: 1 });
    expect(out.tables.tax_relief_caps).toMatchObject({ imported: 0, merged: 1 });
    expect(out.tables.capture_account_rules).toMatchObject({ imported: 0, merged: 1 });
    expect(out.tables.pending_transactions).toMatchObject({ imported: 0, merged: 1 });
    // Entity rows are different records on a different device, so they are added.
    expect(out.tables.assets).toMatchObject({ imported: 2 });
  });

  test("replace is one-time: it wipes existing data, sets the seed flag, then refuses", async () => {
    const ru = user + "-replace";
    await assets.createAccount(ru, { name: "Existing", category: "cash", amount: 1, label: "L" });
    await imp.importData(ru, { source_id: "dev-r", tables: dump() });
    expect(await imp.seedState(ru)).toMatchObject({ seeded: false });
    expect((await assets.listAccounts(ru)).length).toBe(3);

    // Empty replace is refused before anything is touched.
    await expect(imp.importData(ru, { source_id: "dev-r", replace: true, tables: {} })).rejects.toThrow(/empty/);

    // Dry-run replace reports against the emptied set and keeps everything (including no flag).
    const dry = (await imp.importData(ru, { source_id: "dev-r", replace: true, dry_run: true, tables: dump() })) as any;
    expect(dry).toMatchObject({ dry_run: true, replace: true, seeded: true });
    expect(dry.tables.assets).toMatchObject({ imported: 2 });
    expect((await assets.listAccounts(ru)).length).toBe(3);
    expect(await imp.seedState(ru)).toMatchObject({ seeded: false });

    // Real replace: pre-existing server data is gone, only the phone's dump remains.
    const out = (await imp.importData(ru, { source_id: "dev-r", replace: true, tables: dump() })) as any;
    expect(out).toMatchObject({ replace: true, seeded: true });
    const names = (await assets.listAccounts(ru)).map((a: any) => a.name).sort();
    expect(names).toEqual(["Bars", "Savings"]);
    expect(await imp.seedState(ru)).toMatchObject({ seeded: true, source_id: "dev-r" });

    // A second replace is refused, from the same device and from any other.
    await expect(imp.importData(ru, { source_id: "dev-r", replace: true, tables: dump() })).rejects.toThrow(/already replaced/);
    await expect(imp.importData(ru, { source_id: "dev-other", replace: true, tables: dump() })).rejects.toThrow(/already replaced/);

    // Additive imports still work after seeding (file uploads, retries) and skip what is there.
    const again = (await imp.importData(ru, { source_id: "dev-r", tables: dump() })) as any;
    expect(again.tables.assets).toMatchObject({ imported: 0, already_imported: 2 });

    // The other user's data is untouched.
    expect((await assets.listAccounts(user)).length).toBeGreaterThan(0);
  });

  test("tables can arrive in separate requests, parents first", async () => {
    const u2 = user + "-split";
    const full = dump();
    await imp.importData(u2, { source_id: "dev", tables: { assets: full.assets, asset_allocations: full.asset_allocations } });
    const second = (await imp.importData(u2, { source_id: "dev", tables: { assets: full.assets, transactions: full.transactions } })) as any;
    expect(second.tables.assets).toMatchObject({ already_imported: 2 });
    expect(second.tables.transactions).toMatchObject({ imported: 3 });
    const all = (await txns.list(u2)) as any[];
    expect(all.find((t) => t.category === "loan").allocation_id).not.toBeNull();
  });
});
