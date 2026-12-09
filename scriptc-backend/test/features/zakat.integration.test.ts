import { beforeAll, describe, expect, test } from "vitest";
import { addHijriYear, estimate, formatHijri } from "../../src/features/zakat/zakat.hijri";
import { computeHaulStatus } from "../../src/features/zakat/zakat.haul";

const day = (s: string) => Date.parse(s + "T00:00:00.000Z");
const DAY = 86400000;

describe("hijri (pure)", () => {
  test("anchor: 1 Muharram 1447H = 27 June 2025", () => {
    expect(estimate(day("2025-06-27"))).toEqual({ year: 1447, month: 1, day: 1 });
    expect(formatHijri(day("2025-06-27"))).toBe("1 Muharram 1447H");
  });

  test("addHijriYear keeps the Hijri day and month, and is 354-355 days", () => {
    const from = day("2025-06-27");
    const to = addHijriYear(from);
    expect(estimate(to)).toEqual({ year: 1448, month: 1, day: 1 });
    const days = (to - from) / DAY;
    expect(days === 354 || days === 355).toBe(true);
  });
});

describe("computeHaulStatus (pure)", () => {
  const now = day("2026-06-01");

  test("no start and nisab not held: pending, nothing stored", () => {
    expect(computeHaulStatus(-1, -1, false, now)).toEqual({ status: "PENDING", nextDueMs: -1, newHaulStartMs: -1 });
  });

  test("no start, nisab held: anchors to the last payment, else to now", () => {
    expect(computeHaulStatus(-1, -1, true, now).newHaulStartMs).toBe(now);
    const paid = day("2026-03-01");
    expect(computeHaulStatus(-1, paid, true, now).newHaulStartMs).toBe(paid);
  });

  test("pending, then due inside 7 days, then overdue", () => {
    const start = day("2025-06-27");
    const due = addHijriYear(start);
    expect(computeHaulStatus(start, -1, true, due - 30 * DAY).status).toBe("PENDING");
    expect(computeHaulStatus(start, -1, true, due - 5 * DAY).status).toBe("DUE");
    expect(computeHaulStatus(start, -1, true, due + DAY).status).toBe("OVERDUE");
  });

  test("a checkpoint passed without nisab rolls to the next year", () => {
    const start = day("2023-01-01");
    const r = computeHaulStatus(start, -1, false, now);
    expect(r.nextDueMs).toBeGreaterThan(now);
    expect(r.newHaulStartMs).toBe(start);
  });
});

const url = process.env.MYSQL_TEST_URL;
const d = url ? describe : describe.skip;

d("zakat against a database", () => {
  let zakat: typeof import("../../src/features/zakat/zakat.service");
  let assets: typeof import("../../src/features/assets/assets.service");
  const user = "zk-" + Date.now();

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    const { runMigrations } = await import("../../src/shared/migrate");
    await runMigrations();
    zakat = await import("../../src/features/zakat/zakat.service");
    assets = await import("../../src/features/assets/assets.service");
    const { query } = await import("../../src/shared/db");
    await query("INSERT INTO nisab_state_rates (state, nisab_rm, source_url, as_of) VALUES ('wp_kl_putrajaya_labuan', 1000, 'https://ppz', '2026-01'), ('johor', 500, '', '2026-01') ON DUPLICATE KEY UPDATE nisab_rm = VALUES(nisab_rm)");
  });

  test("nisab resolves to the state, then PPZ; categories, haul start and payment", async () => {
    expect((await zakat.resolveNisab("johor")).source).toMatchObject({ kind: "ai_fallback", state: "johor" });
    expect(await zakat.resolveNisab(undefined)).toMatchObject({ nisabRM: 1000, source: { kind: "ppz_fallback" } });

    await assets.createAccount(user, { name: "Bank", platform: "Maybank", category: "cash", amount: 2000, label: "Main" });
    await assets.createAccount(user, { name: "Other", category: "cash", amount: 100, label: "Mine", is_zakatable: false });
    const now = Date.parse("2026-06-01T00:00:00.000Z");

    const first = await zakat.getAllCategories(user, undefined, now);
    expect(first).toHaveLength(1);
    expect(first[0]).toMatchObject({ category: "CASH", value: 2000, nisab: 1000, nisab_reached: true, zakat_due: 50, haul_status: "PENDING" });
    expect(first[0].platform_breakdown).toEqual([{ platform: "Maybank", value: 2000, zakat_due: 50 }]);
    expect(first[0].haul_start_date).toBe("2026-06-01T00:00:00.000Z");

    await expect(zakat.setHaulStart(user, { category: "cash", date: "nope" })).rejects.toThrow(/date/);
    await zakat.setHaulStart(user, { category: "cash", date: "2025-06-27" });
    const later = await zakat.getAllCategories(user, undefined, Date.parse("2026-06-01T00:00:00.000Z"));
    expect(later[0].haul_start_date).toBe("2025-06-27T00:00:00.000Z");
    expect(later[0].haul_status).toBe("PENDING");

    await expect(zakat.upsertTracker(user, { category: "cash", status: "NOPE" })).rejects.toThrow(/status/);
    const paid = await zakat.upsertTracker(user, { category: "cash", last_paid_date: "2026-05-01", status: "ACTIVE" });
    expect(paid).toMatchObject({ category: "CASH", last_paid_date: "2026-05-01", haul_start_date: "2026-05-01" });
    const after = await zakat.getAllCategories(user, undefined, now);
    expect(after[0].last_paid_date_hijri).toMatch(/H$/);

    expect(await zakat.getAllCategories("nobody", undefined, now)).toEqual([]);
  });
});
