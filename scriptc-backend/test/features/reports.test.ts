import { describe, expect, test } from "vitest";
import {
  buildPeriodHistory,
  buildPeriodReport,
  foldSlices,
  periodContaining,
  shiftPeriod,
  toLocal,
  uncategorisedInPeriod,
  zakatPaidInYear,
} from "../../src/features/reports/reports.calc";
import type { TxnLite } from "../../src/features/reports/reports.calc";
import { parseOffset } from "../../src/features/reports/reports.service";

const t = (type: string, amount: number, category: string | null, iso: string, off = 0): TxnLite => ({ type, amount, category, at: toLocal(iso, off) });
const dec = periodContaining("month", Date.UTC(2026, 11, 9));

describe("periods", () => {
  test("week runs Monday to Sunday; month and year boundaries", () => {
    const wk = periodContaining("week", Date.UTC(2026, 11, 9)); // Wed 9 Dec 2026
    expect(new Date(wk.start).toISOString()).toBe("2026-12-07T00:00:00.000Z");
    expect(new Date(wk.end).toISOString()).toBe("2026-12-14T00:00:00.000Z");
    const sun = periodContaining("week", Date.UTC(2026, 11, 13));
    expect(sun.start).toBe(wk.start);
    expect(new Date(shiftPeriod(dec, 1).start).toISOString()).toBe("2027-01-01T00:00:00.000Z");
    expect(new Date(shiftPeriod(periodContaining("year", Date.UTC(2026, 5, 1)), -1).start).toISOString()).toBe("2025-01-01T00:00:00.000Z");
  });
});

describe("buildPeriodReport", () => {
  const txns = [
    t("expense", 100, "food", "2026-12-02T10:00:00Z"),
    t("expense", 50, null, "2026-12-03T10:00:00Z"),
    t("expense", 200, "debt", "2026-12-04T10:00:00Z"),
    t("income", 1000, "salary", "2026-12-01T10:00:00Z"),
    t("expense", 300, "investment", "2026-12-05T10:00:00Z"),
    t("income", 100, "investment", "2026-12-06T10:00:00Z"),
    t("transfer", 999, null, "2026-12-07T10:00:00Z"),
    t("expense", 70, "food", "2026-11-30T10:00:00Z"),
  ];

  test("slices, investment excluded, transfers uncounted, savings split", () => {
    const r = buildPeriodReport(txns, dec);
    expect(r.expenses.total).toBe(350);
    expect(r.expenses.slices.map((s) => s.key)).toEqual(["commitments", "food", "other"]);
    expect(r.income.total).toBe(1000);
    expect(r.savings).toEqual({ income: 1000, expenses: 350, invested: 200, net: 650, kept: 450 });
    expect(r.transactionCount).toBe(7); // transfer counts as a transaction, not as money
    expect(uncategorisedInPeriod(txns, dec)).toBe(1);
  });

  test("the client's timezone decides the month", () => {
    // 2026-11-30 17:00Z is 1 Dec 01:00 in Malaysia (+480): it belongs to December there.
    const edge = [t("expense", 10, "food", "2026-11-30T17:00:00Z", 480)];
    expect(buildPeriodReport(edge, dec).expenses.total).toBe(10);
    expect(buildPeriodReport([t("expense", 10, "food", "2026-11-30T17:00:00Z", 0)], dec).expenses.total).toBe(0);
  });

  test("all includes everything; bad dates are ignored", () => {
    const all = periodContaining("all", 0);
    expect(buildPeriodReport(txns, all).expenses.total).toBe(420);
    expect(buildPeriodReport([{ type: "expense", amount: 5, category: null, at: NaN }], all).transactionCount).toBe(1);
    expect(buildPeriodReport([{ type: "expense", amount: 5, category: null, at: NaN }], dec).transactionCount).toBe(0);
  });
});

describe("foldSlices", () => {
  const s = (key: string, amount: number) => ({ key, amount, share: amount / 100 });
  test("folds the tail and an existing other slice into one last slice", () => {
    const out = foldSlices([s("a", 40), s("b", 30), s("c", 15), s("d", 10), s("other", 5)], 3, "other");
    expect(out.map((x) => x.key)).toEqual(["a", "b", "other"]);
    expect(out[2].amount).toBeCloseTo(30);
  });
  test("leaves a fitting list alone and drops an empty other", () => {
    expect(foldSlices([s("a", 60), s("b", 40)], 3, "other").map((x) => x.key)).toEqual(["a", "b"]);
  });
});

describe("history and zakat", () => {
  test("months oldest first, gaps are zero", () => {
    const pts = buildPeriodHistory([t("expense", 10, "food", "2026-12-02T00:00:00Z"), t("income", 90, null, "2026-10-02T00:00:00Z")], dec, 3);
    expect(pts.map((p) => new Date(p.start).toISOString().slice(0, 7))).toEqual(["2026-10", "2026-11", "2026-12"]);
    expect(pts.map((p) => [p.income, p.expenses])).toEqual([[90, 0], [0, 0], [0, 10]]);
  });
  test("zakat paid counts only zakat expenses in that year", () => {
    const list = [t("expense", 100, "zakat", "2026-03-01T00:00:00Z"), t("expense", 50, "zakat", "2025-03-01T00:00:00Z"), t("income", 9, "zakat", "2026-03-01T00:00:00Z")];
    expect(zakatPaidInYear(list, 2026)).toBe(100);
  });
  test("tz offset header", () => {
    expect(parseOffset(undefined)).toBe(0);
    expect(parseOffset("480")).toBe(480);
    expect(() => parseOffset("abc")).toThrow();
  });
});

describe("money rounding", () => {
  test("sums of many cents come out at 2 decimals, not 0.1+0.2 noise", () => {
    const txns: TxnLite[] = [];
    for (let i = 0; i < 10; i++) txns.push(t("expense", 0.1, "food", "2026-12-05T10:00:00Z"));
    txns.push(t("income", 0.2, "salary", "2026-12-05T10:00:00Z"), t("income", 0.1, "salary", "2026-12-06T10:00:00Z"));
    const r = buildPeriodReport(txns, dec);
    expect(r.expenses.total).toBe(1);
    expect(r.expenses.slices[0].amount).toBe(1);
    expect(r.income.total).toBe(0.3); // 0.1 + 0.2 is 0.30000000000000004 as a raw double
    expect(r.savings.net).toBe(-0.7);
    expect(zakatPaidInYear(txns.map((x) => (x.type === "expense" ? { ...x, category: "zakat" } : x)), 2026)).toBe(1);
  });
});
