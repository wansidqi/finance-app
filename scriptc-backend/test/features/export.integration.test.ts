import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, describe, expect, test } from "vitest";

const url = process.env.MYSQL_TEST_URL;
const d = url ? describe : describe.skip;

const ts = "2026-03-01T08:00:00.000Z";

function dump() {
  return {
    payment_reminders: [{ id: 7, name: "Car loan", category: "loan", amount: 500, recurrence: "monthly", next_due_date: "2026-04-01", status: "ACTIVE", created_at: ts }],
    assets: [{ id: 3, platform: "Maybank", category: "cash", name: "Savings", status: "ACTIVE", is_calculate: 1, created_at: ts }],
    asset_allocations: [{ id: 10, asset_id: 3, label: "Main", amount: 900, is_mine: 1, is_zakatable: 1, is_default: 1, created_at: ts }],
    liabilities: [{ id: 2, category: "loan", name: "Car", total_balance: 9000, monthly_payment: 500, status: "ACTIVE", reminder_id: 7, pay_from_asset_id: 3, created_at: ts }],
    transactions: [{ id: 100, type: "expense", amount: 500, occurred_at: ts, category: "loan", allocation_id: 10, applied_delta: -500, liability_id: 2, created_at: ts }],
    receipt_attachments: [{ id: 1, transaction_id: 100, file_name: "r.png", mime_type: "image/png", size_bytes: 5, data: "aGVsbG8=", created_at: ts }],
    vault_documents: [{ id: 1, category: "document", name: "Passport", file_name: "p.pdf", mime_type: "application/pdf", size_bytes: 2, data: "aGk=", created_at: ts }],
    zakat_tracker: [{ id: 1, category: "gold", last_paid_date: "2025-12-01", haul_start_date: "2025-01-01", status: "ACTIVE", created_at: ts }],
    ui_settings: [{ id: 1, hide_amounts: 1, theme_id: "rose" }],
  };
}

d("exporting a user's data", () => {
  let imp: typeof import("../../src/features/import/import.service");
  let exp: typeof import("../../src/features/import/export.service");
  const user = "exp-" + Date.now();

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    process.env.FILE_STORAGE_DIR = join(tmpdir(), "finance-export-test-" + Date.now());
    const { runMigrations } = await import("../../src/shared/migrate");
    await runMigrations();
    imp = await import("../../src/features/import/import.service");
    exp = await import("../../src/features/import/export.service");
    await imp.importData(user, { source_id: "dev-a", tables: dump() });
  });

  test("rejects an unknown table", async () => {
    await expect(exp.exportData(user, "nope")).rejects.toThrow(/unknown table/);
  });

  test("default export has every table but the file tables, with no user_id", async () => {
    const out = (await exp.exportData(user, undefined)) as any;
    expect(out.tables.assets.length).toBe(1);
    expect(out.tables.transactions.length).toBe(1);
    expect(out.tables.receipt_attachments).toBeUndefined();
    expect(out.tables.vault_documents).toBeUndefined();
    expect(out.tables.assets[0].user_id).toBeUndefined();
    expect(out.tables.assets[0].created_at).toBe(ts);
  });

  test("references point at the server's own ids", async () => {
    const out = (await exp.exportData(user, undefined)) as any;
    const t = out.tables;
    expect(t.transactions[0].allocation_id).toBe(t.asset_allocations[0].id);
    expect(t.transactions[0].liability_id).toBe(t.liabilities[0].id);
    expect(t.liabilities[0].pay_from_asset_id).toBe(t.assets[0].id);
    expect(t.liabilities[0].reminder_id).toBe(t.payment_reminders[0].id);
  });

  test("files come back as base64 only when asked for", async () => {
    const out = (await exp.exportData(user, "receipt_attachments,vault_documents")) as any;
    expect(Object.keys(out.tables).sort()).toEqual(["receipt_attachments", "vault_documents"]);
    expect(out.tables.receipt_attachments[0].data).toBe("aGVsbG8=");
    expect(out.tables.vault_documents[0].data).toBe("aGk=");
  });

  test("metadata-only export omits file bytes but keeps the rest of the row", async () => {
    const out = (await exp.exportData(user, "receipt_attachments,vault_documents", false)) as any;
    expect(out.tables.receipt_attachments[0]).not.toHaveProperty("data");
    expect(out.tables.vault_documents[0]).not.toHaveProperty("data");
    expect(out.tables.receipt_attachments[0].file_name).toBe("r.png");
    expect(out.tables.vault_documents[0].name).toBe("Passport");
  });

  test("another user's export is empty", async () => {
    const out = (await exp.exportData(user + "-other", undefined)) as any;
    for (const k of Object.keys(out.counts)) expect(out.counts[k]).toBe(0);
  });

  test("round trip: import, export, import the export elsewhere, export again gives the same data", async () => {
    const first = (await exp.exportData(user, "payment_reminders,assets,asset_allocations,liabilities,transactions,receipt_attachments,zakat_tracker,ui_settings")) as any;
    const u2 = user + "-copy";
    const res = (await imp.importData(u2, { source_id: "server", tables: first.tables })) as any;
    expect(res.warnings_total).toBe(0);
    const second = (await exp.exportData(u2, "payment_reminders,assets,asset_allocations,liabilities,transactions,receipt_attachments,zakat_tracker,ui_settings")) as any;
    // Ids differ between the two users; everything else (and the links between rows) must match.
    const strip = (rows: any[]) => rows.map((r) => {
      const c = { ...r };
      for (const k of Object.keys(c)) if (k === "id" || k.endsWith("_id") || k === "updated_at") delete c[k];
      return c;
    });
    for (const name of Object.keys(first.tables)) {
      expect(strip(second.tables[name]), name).toEqual(strip(first.tables[name]));
    }
    expect(second.tables.transactions[0].allocation_id).toBe(second.tables.asset_allocations[0].id);
    expect(second.tables.receipt_attachments[0].transaction_id).toBe(second.tables.transactions[0].id);
  });
});
