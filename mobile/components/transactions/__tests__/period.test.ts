import {
  inPeriod,
  periodContaining,
  periodLabel,
  periodNearName,
  shiftPeriod,
  stepBounds,
} from "@/components/transactions/period";

const local = (y: number, m: number, d: number, h = 0) => new Date(y, m - 1, d, h);
const iso = (y: number, m: number, d: number, h = 12) => local(y, m, d, h).toISOString();

describe("periodContaining", () => {
  it("starts a week on Monday", () => {
    // Tue 8 Dec 2026 → Mon 7 Dec … Sun 13 Dec
    const p = periodContaining("week", local(2026, 12, 8, 15));
    expect(p.start).toEqual(local(2026, 12, 7));
    expect(p.end).toEqual(local(2026, 12, 14));
  });

  it("puts a Sunday in the week that started the Monday before", () => {
    const p = periodContaining("week", local(2026, 12, 13, 23));
    expect(p.start).toEqual(local(2026, 12, 7));
  });

  it("covers a whole month and year", () => {
    const m = periodContaining("month", local(2026, 2, 14));
    expect(m.start).toEqual(local(2026, 2, 1));
    expect(m.end).toEqual(local(2026, 3, 1));
    const y = periodContaining("year", local(2026, 7, 1));
    expect(y.start).toEqual(local(2026, 1, 1));
    expect(y.end).toEqual(local(2027, 1, 1));
  });
});

describe("shiftPeriod", () => {
  it("steps weeks across a year boundary", () => {
    const p = shiftPeriod(periodContaining("week", local(2026, 1, 1)), -1);
    expect(p.start).toEqual(local(2025, 12, 22));
    expect(periodLabel(shiftPeriod(p, 1))).toBe("29 Dec 2025 – 4 Jan 2026");
  });

  it("steps months across a year boundary", () => {
    const p = shiftPeriod(periodContaining("month", local(2026, 1, 20)), -1);
    expect(periodLabel(p)).toBe("December 2025");
  });
});

describe("inPeriod", () => {
  const dec = periodContaining("month", local(2026, 12, 8));
  it("includes the first instant and excludes the end", () => {
    expect(inPeriod(dec, local(2026, 12, 1).toISOString())).toBe(true);
    expect(inPeriod(dec, local(2027, 1, 1).toISOString())).toBe(false);
  });
  it("keeps everything for all, and drops bad dates otherwise", () => {
    expect(inPeriod(periodContaining("all", new Date()), "not a date")).toBe(true);
    expect(inPeriod(dec, "not a date")).toBe(false);
  });
});

describe("periodLabel", () => {
  it("names weeks inside and across months", () => {
    expect(periodLabel(periodContaining("week", local(2026, 12, 8)))).toBe("7 – 13 Dec 2026");
    expect(periodLabel(periodContaining("week", local(2026, 12, 1)))).toBe("30 Nov – 6 Dec 2026");
  });
});

describe("periodNearName", () => {
  const now = local(2026, 12, 8, 10);
  it("names the current and previous period", () => {
    expect(periodNearName(periodContaining("month", now), now)).toBe("This month");
    expect(periodNearName(shiftPeriod(periodContaining("week", now), -1), now)).toBe("Last week");
    expect(periodNearName(shiftPeriod(periodContaining("year", now), -2), now)).toBeNull();
  });
});

describe("stepBounds", () => {
  const now = local(2026, 12, 8, 10);
  const dec = periodContaining("month", now);

  it("stops at the current period when nothing is recorded later", () => {
    expect(stepBounds(dec, [iso(2026, 11, 3), iso(2026, 12, 2)], now)).toEqual({ canBack: true, canForward: false });
  });

  it("stops going back at the earliest record", () => {
    expect(stepBounds(dec, [iso(2026, 12, 2)], now).canBack).toBe(false);
  });

  it("allows stepping forward to a future-dated record", () => {
    expect(stepBounds(dec, [iso(2027, 2, 1)], now).canForward).toBe(true);
  });
});
