import { periodContaining } from "@/components/transactions/period";
import { TransactionInterface } from "@/interface/transaction";
import {
  buildHistory,
  buildMonthReport,
  buildPeriodHistory,
  buildPeriodReport,
  uncategorisedInPeriod,
  foldSlices,
  shiftMonth,
  uncategorisedCount,
  zakatPaidInYear,
} from "../report";

let nextId = 1;
function txn(partial: Partial<TransactionInterface> & Pick<TransactionInterface, "type" | "amount">): TransactionInterface {
  return {
    id: nextId++,
    occurred_at: new Date(2026, 11, 5, 12).toISOString(),
    description: null,
    note: null,
    tax_relief_category: null,
    assessment_year: null,
    category: null,
    allocation_id: null,
    applied_delta: null,
    to_allocation_id: null,
    to_applied_delta: null,
    capture_source: null,
    capture_app: null,
    capture_hint: null,
    liability_id: null,
    recurring_id: null,
    ...partial,
  };
}

const at = (year: number, month: number, day = 10) => new Date(year, month, day, 12).toISOString();
const DEC = { year: 2026, month: 11 };

describe("shiftMonth", () => {
  it("crosses year boundaries both ways", () => {
    expect(shiftMonth({ year: 2026, month: 0 }, -1)).toEqual({ year: 2025, month: 11 });
    expect(shiftMonth({ year: 2026, month: 11 }, 1)).toEqual({ year: 2027, month: 0 });
    expect(shiftMonth({ year: 2026, month: 5 }, -18)).toEqual({ year: 2024, month: 11 });
  });
});

describe("buildMonthReport", () => {
  const data = [
    txn({ type: "expense", amount: 200, category: "food" }),
    txn({ type: "expense", amount: 50 }), // untagged -> other
    txn({ type: "expense", amount: 450, category: "debt" }),
    txn({ type: "expense", amount: 100, category: "zakat" }),
    txn({ type: "income", amount: 5000, category: "salary" }),
    txn({ type: "income", amount: 120, category: "dividend" }),
    txn({ type: "expense", amount: 1000, category: "investment" }),
    txn({ type: "income", amount: 300, category: "investment" }),
    txn({ type: "transfer", amount: 777, allocation_id: 1, to_allocation_id: 2 }), // own money moving: never counted
    txn({ type: "expense", amount: 999, category: "food", occurred_at: at(2026, 10) }), // other month
  ];
  const r = buildMonthReport(data, DEC);

  it("groups expenses by category, commitments and zakat, largest first", () => {
    expect(r.expenses.total).toBe(800);
    expect(r.expenses.slices.map((s) => [s.key, s.amount])).toEqual([
      ["commitments", 450],
      ["food", 200],
      ["zakat", 100],
      ["other", 50],
    ]);
    expect(r.expenses.slices[0].share).toBeCloseTo(450 / 800);
  });

  it("groups income by category, not counting investment sales as income", () => {
    expect(r.income.total).toBe(5120);
    expect(r.income.slices.map((s) => s.key)).toEqual(["salary", "dividend"]);
  });

  it("files untagged income under other", () => {
    expect(buildMonthReport([txn({ type: "income", amount: 10 })], DEC).income.slices[0].key).toBe("other");
  });

  it("splits savings into invested (net of sales) and kept", () => {
    expect(r.savings).toEqual({ income: 5120, expenses: 800, invested: 700, net: 4320, kept: 3620 });
  });

  it("ignores other months", () => {
    expect(r.transactionCount).toBe(9);
  });

  it("never reports negative investing when sales exceed purchases", () => {
    const s = buildMonthReport([txn({ type: "income", amount: 500, category: "investment" })], DEC).savings;
    expect(s.invested).toBe(0);
  });
});

describe("foldSlices", () => {
  const s = (key: string, amount: number) => ({ key, amount, share: amount / 100 });

  it("leaves short lists alone but moves Others last", () => {
    expect(foldSlices([s("other", 60), s("food", 40)], 5, "other").map((x) => x.key)).toEqual(["food", "other"]);
  });

  it("folds the tail and any existing Others into one last slice", () => {
    const out = foldSlices([s("a", 30), s("b", 20), s("other", 15), s("c", 15), s("d", 10), s("e", 10)], 4, "other");
    expect(out.map((x) => [x.key, x.amount])).toEqual([
      ["a", 30],
      ["b", 20],
      ["c", 15],
      ["other", 35],
    ]);
    expect(out[3].share).toBeCloseTo(0.35);
  });
});

describe("buildHistory", () => {
  it("returns oldest-first months, including empty ones", () => {
    const data = [
      txn({ type: "income", amount: 3000, occurred_at: at(2026, 11) }),
      txn({ type: "expense", amount: 400, occurred_at: at(2026, 11) }),
      txn({ type: "expense", amount: 250, occurred_at: at(2026, 9) }),
      txn({ type: "expense", amount: 9, occurred_at: at(2026, 5) }), // outside the window
    ];
    const h = buildHistory(data, DEC, 3);
    expect(h.map((p) => [p.month, p.income, p.expenses])).toEqual([
      [9, 0, 250],
      [10, 0, 0],
      [11, 3000, 400],
    ]);
  });
});

describe("zakat and categorisation helpers", () => {
  const data = [
    txn({ type: "expense", amount: 300, category: "zakat", occurred_at: at(2026, 2) }),
    txn({ type: "expense", amount: 200, category: "zakat", occurred_at: at(2025, 2) }),
    txn({ type: "expense", amount: 10 }),
    txn({ type: "expense", amount: 10, category: "transport" }),
    txn({ type: "income", amount: 10 }),
  ];

  it("sums zakat paid in a calendar year", () => {
    expect(zakatPaidInYear(data, 2026)).toBe(300);
  });

  it("counts only untagged expenses in the month", () => {
    expect(uncategorisedCount(data, DEC)).toBe(1);
  });
});

describe("day and week periods", () => {
  const day = (d: number, h = 12) => new Date(2026, 11, d, h).toISOString();
  const data = [
    txn({ type: "expense", amount: 40, category: "food", occurred_at: day(8, 9) }),
    txn({ type: "expense", amount: 60, category: "food", occurred_at: day(8, 23) }),
    txn({ type: "income", amount: 500, occurred_at: day(9) }),
    txn({ type: "expense", amount: 15, occurred_at: day(13) }), // Sunday, last day of the 7-13 week
    txn({ type: "expense", amount: 99, occurred_at: day(14) }), // Monday, next week
  ];

  it("reports a single day", () => {
    const r = buildPeriodReport(data, periodContaining("day", new Date(2026, 11, 8)));
    expect(r.expenses.total).toBe(100);
    expect(r.income.total).toBe(0);
  });

  it("reports a Monday to Sunday week", () => {
    const r = buildPeriodReport(data, periodContaining("week", new Date(2026, 11, 10)));
    expect(r.expenses.total).toBe(115);
    expect(r.income.total).toBe(500);
    expect(uncategorisedInPeriod(data, periodContaining("week", new Date(2026, 11, 10)))).toBe(1);
  });

  it("builds oldest-first daily history, including empty days", () => {
    const h = buildPeriodHistory(data, periodContaining("day", new Date(2026, 11, 9)), 3);
    expect(h.map((p) => [p.start.getDate(), p.income, p.expenses])).toEqual([
      [7, 0, 0],
      [8, 0, 100],
      [9, 500, 0],
    ]);
  });
});

describe("money rounding", () => {
  it("sums of many cents come out at 2 decimals, not 0.1+0.2 noise", () => {
    const txns = [
      ...Array.from({ length: 10 }, () => txn({ type: "expense", amount: 0.1, category: "food" })),
      txn({ type: "income", amount: 0.2, category: "salary" }),
      txn({ type: "income", amount: 0.1, category: "salary" }),
    ];
    const r = buildMonthReport(txns, { year: 2026, month: 11 });
    expect(r.expenses.total).toBe(1);
    expect(r.income.total).toBe(0.3);
    expect(r.savings.net).toBe(-0.7);
  });
});
