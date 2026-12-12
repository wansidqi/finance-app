import { beforeAll, describe, expect, test } from "vitest";
import { TEST_GOOGLE_CLIENT_ID, installGoogleStub, makeGoogleIdToken } from "./google-stub";

const url = process.env.MYSQL_TEST_URL;
const d = url ? describe : describe.skip;

d("per-user settings on the server (state + tz)", () => {
  let settings: typeof import("../../src/features/ui-settings/ui-settings.service");
  let zakat: typeof import("../../src/features/zakat/zakat.service");
  let reports: typeof import("../../src/features/reports/reports.service");
  let assets: typeof import("../../src/features/assets/assets.service");
  let api: typeof import("../../src/routes/index").apiRouter;
  let query: typeof import("../../src/shared/db").query;
  const user = "set-" + Date.now();
  const other = user + "-other";

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    process.env.GOOGLE_CLIENT_ID = TEST_GOOGLE_CLIENT_ID;
    installGoogleStub();
    const { runMigrations } = await import("../../src/shared/migrate");
    await runMigrations();
    settings = await import("../../src/features/ui-settings/ui-settings.service");
    zakat = await import("../../src/features/zakat/zakat.service");
    reports = await import("../../src/features/reports/reports.service");
    assets = await import("../../src/features/assets/assets.service");
    api = (await import("../../src/routes/index")).apiRouter;
    query = (await import("../../src/shared/db")).query;
    (await import("../../src/shared/config")).config.googleClientId = TEST_GOOGLE_CLIENT_ID;
  });

  test("state_key and tz round-trip through the singleton", async () => {
    const row = await settings.putSettings(user, { state_key: "selangor", hide_amounts: true });
    expect(row).toMatchObject({ state_key: "selangor", hide_amounts: 1 });
    expect(await settings.getSettings(user)).toMatchObject({ state_key: "selangor", hide_amounts: 1, tz_offset_minutes: null });
  });

  test("zakat without X-State uses the stored state, with the header wins over it", async () => {
    await assets.createAccount(user, { name: "Savings", category: "cash", amount: 100000, label: "Main" });
    const stored = (await zakat.getAllCategories(user, undefined, Date.now())) as any[];
    expect(stored[0].nisab_source).toMatchObject({ kind: "state", state: "selangor" });

    const headed = (await zakat.getAllCategories(user, "johor", Date.now())) as any[];
    expect(headed[0].nisab_source.state).toBe("johor");

    // No stored state anywhere: PPZ fallback as before.
    await assets.createAccount(other, { name: "Savings", category: "cash", amount: 100000, label: "Main" });
    const ppz = (await zakat.getAllCategories(other, undefined, Date.now())) as any[];
    expect(ppz[0].nisab_source.kind).toBe("ppz_fallback");
  });

  test("X-Tz-Offset is captured per user in auth, invalid values ignored", async () => {
    const reg = await api.handle("POST", "/auth/google", {}, JSON.stringify({ idToken: makeGoogleIdToken(`tz-${Date.now()}@example.com`) }));
    expect(reg.status).toBe(200);
    const token = (reg.body as any).token as string;
    const uid = (reg.body as any).user.id as string;

    const call = (headers: Record<string, string>) => api.handle("GET", "/ui-settings", { authorization: "Bearer " + token, ...headers }, "");
    expect((await call({ "x-tz-offset": "480" })).status).toBe(200);
    let rows = (await query("SELECT tz_offset_minutes FROM ui_settings WHERE user_id = ?", [uid])) as any[];
    expect(rows[0].tz_offset_minutes).toBe(480);

    expect((await call({ "x-tz-offset": "9999" })).status).toBe(200);
    rows = (await query("SELECT tz_offset_minutes FROM ui_settings WHERE user_id = ?", [uid])) as any[];
    expect(rows[0].tz_offset_minutes).toBe(480);

    expect((await call({})).status).toBe(200);
    rows = (await query("SELECT tz_offset_minutes FROM ui_settings WHERE user_id = ?", [uid])) as any[];
    expect(rows[0].tz_offset_minutes).toBe(480);
  });

  test("reports resolve header first, then the stored offset, then 0", async () => {
    await settings.putSettings(user, { tz_offset_minutes: 480 });
    await expect(reports.resolveOffset(undefined, user)).resolves.toBe(480);
    await expect(reports.resolveOffset("60", user)).resolves.toBe(60);
    await expect(reports.resolveOffset(undefined, other)).resolves.toBe(0);
    await expect(reports.resolveOffset("9999", user)).rejects.toThrow(/X-Tz-Offset/);
  });
});
