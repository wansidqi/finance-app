import { SpendingCategory, TransactionInterface } from "@/interface/transaction";

/**
 * Reports: monthly totals and breakdowns, computed from the transaction list
 * the app already holds (no SQL of its own, so it always agrees with Activity).
 *
 * What counts where:
 * - Expenses: `expense` (by spending category, untagged = "other"),
 *   `debt_payment` ("commitments") and `zakat_payment` ("zakat").
 * - Income: `income`, `dividend`, `interest`. Selling an investment is moving
 *   money between assets, not earning it, so `investment_sale` is not income.
 * - Savings: income minus expenses. Of that, money put into investments
 *   (purchases minus sales) is "invested"; the rest is "kept".
 */

/** A calendar month in local time; `month` is 0-11. */
export type YearMonth = { year: number; month: number };

export type ExpenseSliceKey = SpendingCategory | "commitments" | "zakat";
export type IncomeSliceKey = "income" | "dividend" | "interest";

export type Slice<K extends string = string> = { key: K; amount: number; share: number };

export type MonthReport = {
  expenses: { total: number; slices: Slice<ExpenseSliceKey>[] };
  income: { total: number; slices: Slice<IncomeSliceKey>[] };
  savings: {
    income: number;
    expenses: number;
    /** Investment purchases minus sales; never below zero. */
    invested: number;
    /** Income minus expenses; negative when the month overspent. */
    net: number;
    /** Net minus invested: what stayed as cash. Can be negative. */
    kept: number;
  };
  transactionCount: number;
};

export type HistoryPoint = YearMonth & { income: number; expenses: number };

export function toYearMonth(date: Date): YearMonth {
  return { year: date.getFullYear(), month: date.getMonth() };
}

export function shiftMonth({ year, month }: YearMonth, delta: number): YearMonth {
  const index = year * 12 + month + delta;
  return { year: Math.floor(index / 12), month: ((index % 12) + 12) % 12 };
}

export function sameMonth(a: YearMonth, b: YearMonth): boolean {
  return a.year === b.year && a.month === b.month;
}

/** The local-time month a transaction falls in, or null for an unparseable date. */
export function monthOf(isoDate: string): YearMonth | null {
  const d = new Date(isoDate);
  return Number.isNaN(d.getTime()) ? null : toYearMonth(d);
}

function inMonth(t: TransactionInterface, ym: YearMonth): boolean {
  const m = monthOf(t.occurred_at);
  return !!m && sameMonth(m, ym);
}

function expenseKey(t: TransactionInterface): ExpenseSliceKey | null {
  switch (t.type) {
    case "expense":
      return t.category ?? "other";
    case "debt_payment":
      return "commitments";
    case "zakat_payment":
      return "zakat";
    default:
      return null;
  }
}

function incomeKey(t: TransactionInterface): IncomeSliceKey | null {
  return t.type === "income" || t.type === "dividend" || t.type === "interest" ? t.type : null;
}

/** Sums by key into slices, largest first (ties keep first-seen order). */
function toSlices<K extends string>(amounts: Map<K, number>): { total: number; slices: Slice<K>[] } {
  const total = [...amounts.values()].reduce((s, n) => s + n, 0);
  const slices = [...amounts.entries()]
    .filter(([, amount]) => amount > 0)
    .map(([key, amount]) => ({ key, amount, share: total > 0 ? amount / total : 0 }))
    .sort((a, b) => b.amount - a.amount);
  return { total, slices };
}

function add<K>(map: Map<K, number>, key: K, amount: number) {
  map.set(key, (map.get(key) ?? 0) + amount);
}

export function buildMonthReport(transactions: TransactionInterface[], ym: YearMonth): MonthReport {
  const expenseAmounts = new Map<ExpenseSliceKey, number>();
  const incomeAmounts = new Map<IncomeSliceKey, number>();
  let bought = 0;
  let sold = 0;
  let count = 0;

  for (const t of transactions) {
    if (!inMonth(t, ym)) continue;
    count++;
    const ek = expenseKey(t);
    if (ek) add(expenseAmounts, ek, t.amount);
    const ik = incomeKey(t);
    if (ik) add(incomeAmounts, ik, t.amount);
    if (t.type === "investment_purchase") bought += t.amount;
    if (t.type === "investment_sale") sold += t.amount;
  }

  const expenses = toSlices(expenseAmounts);
  const income = toSlices(incomeAmounts);
  const net = income.total - expenses.total;
  const invested = Math.max(0, bought - sold);

  return {
    expenses,
    income,
    savings: { income: income.total, expenses: expenses.total, invested, net, kept: net - invested },
    transactionCount: count,
  };
}

/**
 * At most `max` slices for a chart: the largest `max - 1` named ones, then
 * everything else (plus any existing `otherKey` slice) folded into one
 * `otherKey` slice, which is always last.
 */
export function foldSlices<K extends string>(slices: Slice<K>[], max: number, otherKey: K): Slice<K>[] {
  const named = slices.filter((s) => s.key !== otherKey);
  const existingOther = slices.find((s) => s.key === otherKey);
  const fits = named.length + (existingOther ? 1 : 0) <= max;
  const kept = fits ? named : named.slice(0, max - 1);
  const rest = fits ? [] : named.slice(max - 1);
  const otherAmount = (existingOther?.amount ?? 0) + rest.reduce((s, x) => s + x.amount, 0);
  const otherShare = (existingOther?.share ?? 0) + rest.reduce((s, x) => s + x.share, 0);
  return otherAmount > 0 ? [...kept, { key: otherKey, amount: otherAmount, share: otherShare }] : kept;
}

/** Income and expenses for `count` months ending at (and including) `end`, oldest first. */
export function buildHistory(transactions: TransactionInterface[], end: YearMonth, count: number): HistoryPoint[] {
  const points: HistoryPoint[] = [];
  for (let i = count - 1; i >= 0; i--) points.push({ ...shiftMonth(end, -i), income: 0, expenses: 0 });
  const index = new Map(points.map((p, i) => [p.year * 12 + p.month, i]));

  for (const t of transactions) {
    const m = monthOf(t.occurred_at);
    if (!m) continue;
    const i = index.get(m.year * 12 + m.month);
    if (i == null) continue;
    if (incomeKey(t)) points[i].income += t.amount;
    if (expenseKey(t)) points[i].expenses += t.amount;
  }
  return points;
}

/** Zakat recorded as paid (zakat_payment transactions) in a calendar year. */
export function zakatPaidInYear(transactions: TransactionInterface[], year: number): number {
  return transactions.reduce((sum, t) => {
    if (t.type !== "zakat_payment") return sum;
    return monthOf(t.occurred_at)?.year === year ? sum + t.amount : sum;
  }, 0);
}

/** How many expenses in the month have no spending category yet. */
export function uncategorisedCount(transactions: TransactionInterface[], ym: YearMonth): number {
  return transactions.filter((t) => t.type === "expense" && !t.category && inMonth(t, ym)).length;
}
