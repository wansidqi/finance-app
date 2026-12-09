import { beforeAll, describe, expect, test } from "vitest";
import { firstAmount, parseReliefAmounts } from "../../src/features/tax-relief/tax-relief.parser";
import { DEFAULT_CAPS } from "../../src/features/tax-relief/tax-relief.categories";

const FIXTURE_HTML = `
<table>
<tr><td>Individual and dependent relatives</td><td>9,000</td></tr>
<tr><td>Purchase or subscription of books / journals / magazines / newspapers / other similar publications (Not banned reading materials)</td><td>2,500 (Restricted)</td></tr>
<tr><td>Purchase of sports equipment for any sports activity as defined under the Sports Development Act 1997</td><td>1,000 (Restricted)</td></tr>
<tr><td>Medical expenses on: 1. Serious diseases for self, spouse or child 2. Fertility treatment for self or spouse</td><td>10,000 (Restricted)</td></tr>
<tr><td>Expenses for parents and grandparents: 1. Medical treatment, dental treatment, special needs and carer expenses</td><td>8,000 (Restricted)</td></tr>
<tr><td>Education fees (Self): 1. Other than a degree at masters or doctorate level</td><td>7,000 (Restricted)</td></tr>
<tr><td>Life insurance and EPF: 1. Mandatory contributions to approved schemes or voluntary contributions to EPF</td><td>7,000 (Restricted)</td></tr>
<tr><td>Deferred Annuity and Private Retirement Scheme (PRS)</td><td>3,000 (Restricted)</td></tr>
<tr><td>Net deposit in Skim Simpanan Pendidikan Nasional (Net deposit is the total deposit in 2025 MINUS total withdrawal in 2025)</td><td>8,000 (Restricted)</td></tr>
<tr><td>Purchase of basic supporting equipment for disabled self, spouse, child or parent</td><td>6,000 (Restricted)</td></tr>
<tr><td>Purchase of breastfeeding equipment for own use for a child aged 2 years and below</td><td>1,000 (Restricted)</td></tr>
<tr><td>Child care fees to a registered child care centre / kindergarten for a child aged 6 years and below</td><td>3,000 (Restricted)</td></tr>
<tr><td>Expenses on charging facilities for Electric Vehicle and domestic food waste composting machine</td><td>2,500 (Restricted)</td></tr>
</table>`;

describe("LHDN page parser (pure)", () => {
  test("extracts every category, matching the defaults", () => {
    expect(parseReliefAmounts(FIXTURE_HTML)).toEqual(DEFAULT_CAPS);
  });

  test("a missing anchor is -1, not a guess; a changed amount is picked up", () => {
    const html = FIXTURE_HTML.replace("Skim Simpanan Pendidikan Nasional", "SSPN").replace("<td>2,500 (Restricted)</td></tr>\n<tr><td>Purchase of sports", "<td>2,600 (Restricted)</td></tr>\n<tr><td>Purchase of sports");
    const out = parseReliefAmounts(html);
    expect(out[7]).toBe(-1);
    expect(out[0]).toBe(2600);
    expect(out[1]).toBe(1000);
  });

  test("list markers and tags are not amounts", () => {
    expect(firstAmount("1. serious 2. other 10,000 (restricted)")).toBe(10000);
    expect(firstAmount("year 2025 and 1234,567")).toBe(-1);
    expect(firstAmount("none here")).toBe(-1);
    expect(parseReliefAmounts("<p>Education&nbsp;fees (Self)</p><b>7,000</b>")[4]).toBe(7000);
  });
});

const url = process.env.MYSQL_TEST_URL;
const d = url ? describe : describe.skip;

d("tax relief against a database", () => {
  let relief: typeof import("../../src/features/tax-relief/tax-relief.service");
  let txns: typeof import("../../src/features/transactions/transactions.service");
  let assets: typeof import("../../src/features/assets/assets.service");
  const user = "tr-" + Date.now();

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    const { runMigrations } = await import("../../src/shared/migrate");
    await runMigrations();
    relief = await import("../../src/features/tax-relief/tax-relief.service");
    txns = await import("../../src/features/transactions/transactions.service");
    assets = await import("../../src/features/assets/assets.service");
  });

  test("caps seed once, edits stick; summary and evidence follow tagged transactions", async () => {
    expect(() => relief.parseYear("99")).toThrow(/year/);
    const caps = await relief.getCapsForYear(user, 2025);
    expect(caps).toHaveLength(12);
    expect(caps[0]).toEqual({ assessment_year: 2025, category_key: "lifestyle", cap_amount: 2500 });

    await expect(relief.updateCap(user, 2025, "nope", { cap_amount: 1 })).rejects.toThrow(/unknown/);
    await expect(relief.updateCap(user, 2025, "lifestyle", { cap_amount: -1 })).rejects.toThrow(/negative/);
    await relief.updateCap(user, 2025, "lifestyle", { cap_amount: 3000 });
    expect((await relief.getCapsForYear(user, 2025))[0].cap_amount).toBe(3000);
    expect((await relief.getCapsForYear(user, 2026))[0].cap_amount).toBe(2500);

    const acct = await assets.createAccount(user, { name: "A", category: "cash", amount: 9000, label: "Main" });
    const line = (await assets.listAccountAllocations(user, acct?.id as number))[0].id as number;
    await txns.create(user, { type: "expense", amount: 2000, category: "x", allocation_id: line, tax_relief_category: "lifestyle", assessment_year: 2025, description: "Laptop" });
    await txns.create(user, { type: "expense", amount: 1500, category: "x", allocation_id: line, tax_relief_category: "lifestyle", assessment_year: 2025 });
    await txns.create(user, { type: "expense", amount: 50, category: "x", allocation_id: line, tax_relief_category: "prs", assessment_year: 2024 });

    const sum = await relief.getReliefSummary(user, 2025);
    expect(sum[0]).toMatchObject({ category_key: "lifestyle", claimed: 3500, cap: 3000, remaining: 0, over_cap: true });
    expect(sum[6]).toMatchObject({ category_key: "prs", claimed: 0, remaining: 3000, over_cap: false });

    const ev = await relief.getReliefTransactions(user, 2025);
    expect(ev).toHaveLength(2);
    expect(ev[0]).toMatchObject({ category_key: "lifestyle", category_label: expect.stringContaining("Lifestyle"), receipt_count: 0 });
    expect(await relief.getReliefTransactions("other", 2025)).toEqual([]);
  });

  test("a check records diffs, apply updates caps, dismiss clears; a bad key is refused", async () => {
    const u = "trs-" + Date.now();
    expect(await relief.getSyncState(u)).toMatchObject({ last_checked_at: null, pending_diffs: [], due: true });
    const html = "<td>Purchase or subscription of books</td><td>2,600</td><td>Education fees (Self)</td><td>7,000</td>";
    await relief.getCapsForYear(u, 2025);
    const r = await relief.recordCheck(u, 2025, html);
    expect(r.diffs).toEqual([{ category_key: "lifestyle", current_cap: 2500, scraped_amount: 2600 }]);
    expect((r.unmatched as string[]).length).toBe(10);
    const st = await relief.getSyncState(u);
    expect(st).toMatchObject({ due: false, last_error: null });

    await expect(relief.applySyncDiffs(u, 2025, { category_keys: ["nope"] })).rejects.toThrow(/unknown/);
    await relief.applySyncDiffs(u, 2025, { category_keys: ["lifestyle"] });
    expect((await relief.getCapsForYear(u, 2025))[0].cap_amount).toBe(2600);
    expect((await relief.getSyncState(u)).pending_diffs).toEqual([]);

    await relief.recordCheck(u, 2025, html.replace("2,600", "2,700"));
    expect(((await relief.getSyncState(u)).pending_diffs as unknown[]).length).toBe(1);
    expect((await relief.dismissPendingDiffs(u)).pending_diffs).toEqual([]);
    expect((await relief.getCapsForYear(u, 2025))[0].cap_amount).toBe(2600);
  });
});
