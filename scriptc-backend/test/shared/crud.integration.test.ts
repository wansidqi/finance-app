import { beforeAll, describe, expect, test } from "vitest";

// Runs only when MYSQL_TEST_URL is set (see mysql-client.integration.test.ts).
const url = process.env.MYSQL_TEST_URL;
const d = url ? describe : describe.skip;

d("crud over the real schema", () => {
  let crud: typeof import("../../src/shared/crud");
  let assets: typeof import("../../src/features/assets/assets.model");
  let vault: typeof import("../../src/features/vault/vault.model");
  let zakat: typeof import("../../src/features/zakat/zakat.model");
  let ui: typeof import("../../src/features/ui-settings/ui-settings.model");

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    const { runMigrations } = await import("../../src/shared/migrate");
    await runMigrations();
    crud = await import("../../src/shared/crud");
    assets = await import("../../src/features/assets/assets.model");
    vault = await import("../../src/features/vault/vault.model");
    zakat = await import("../../src/features/zakat/zakat.model");
    ui = await import("../../src/features/ui-settings/ui-settings.model");
  });

  const user = "crud-test-" + Date.now();

  test("create applies defaults, drops unknown keys, coerces booleans", async () => {
    const row = await crud.create(assets.assetsTable, user, { category: "cash", name: "A", is_calculate: false, bogus: 1 });
    expect(row?.status).toBe("ACTIVE");
    expect(row?.is_calculate).toBe(0);
    expect(row).not.toHaveProperty("bogus");
  });

  test("missing/invalid fields are 400, duplicates 409", async () => {
    await expect(crud.create(assets.assetsTable, user, { name: "x" })).rejects.toMatchObject({ status: 400 });
    await expect(crud.create(assets.assetsTable, user, { category: "c", name: 5 })).rejects.toMatchObject({ status: 400 });
    await crud.create(zakat.zakatTrackerTable, user, { category: "gold" });
    await expect(crud.create(zakat.zakatTrackerTable, user, { category: "gold" })).rejects.toMatchObject({ status: 409 });
  });

  test("timestamps round-trip as ISO", async () => {
    const row = await crud.create(assets.assetsTable, user, { category: "c", name: "T", created_at: "2026-01-02T03:04:05.678Z" });
    expect(row?.created_at).toBe("2026-01-02T03:04:05.678Z");
  });

  test("blobs are base64 in/out and omitted from list", async () => {
    const row = await crud.create(vault.vaultDocumentsTable, user, {
      category: "id", name: "n", file_name: "f", mime_type: "text/plain", size_bytes: 6, data: "aGVsbG8h",
    });
    expect(row?.data).toBe("aGVsbG8h");
    const rows = await crud.list(vault.vaultDocumentsTable, user);
    expect(rows[0]).not.toHaveProperty("data");
  });

  test("rows are isolated per user; singleton is created from defaults", async () => {
    expect((await crud.list(assets.assetsTable, user + "-other")).length).toBe(0);
    const s = await crud.putSingleton(ui.uiSettingsTable, user, { theme_id: "rose", hide_amounts: true });
    expect(s.theme_id).toBe("rose");
    expect(s.hide_amounts).toBe(1);
  });
});
