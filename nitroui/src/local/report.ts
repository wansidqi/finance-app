import { inPeriod, periodContaining, shiftPeriod, type Period, type PeriodKind } from "@/components/transactions/period";
import { round2 } from "./money";
import { balanceDelta, IncomeCategory, SpendingCategory, TransactionInterface } from "@/interface/transaction";

/**
 * Reports: monthly totals and breakdowns, computed from the transaction list
 * the app already holds (no SQL of its own, so it always agrees with Activity).
 *
 * What counts where:
 * - Expenses: `expense` by category (untagged = "other"); "debt" shows as
 *   "commitments".
 * - Income: `income` by category (untagged = "other").
 * - The "investment" category on either side is money moving into or out of
 *   investments, not spending or earning, so it counts as neither.
 * - Transfers move money between the user's own lines: never counted.
 * - Savings: income minus expenses. Of that, money put into investments
 *   (bought minus sold) is "invested"; the rest is "kept".
 */

/** A calendar month in local time; `month` is 0-11. */
export type YearMonth = { year: number; month: number };

export type ExpenseSliceKey = Exclude<SpendingCategory, "debt" | "investment"> | "commitments";
export type IncomeSliceKey = Exclude<IncomeCategory, "investment">;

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

/** One bar pair of the history chart: a day, week or month. */
export type PeriodPoint = { start: Date; kind: PeriodKind; income: number; expenses: number };

/**
 * A transaction with its date and category keys resolved once, so repeated
 * report queries over the same list don't re-parse every `occurred_at`.
 */
export type PreparedTransaction = {
  transaction: TransactionInterface;
  /** Local timestamp in milliseconds, or NaN when the date is unparseable. */
  ms: number;
  /** Local calendar month, or null when the date is unparseable. */
  month: YearMonth | null;
  expenseKey: ExpenseSliceKey | null;
  incomeKey: IncomeSliceKey | null;
};

export function prepareTransactions(transactions: TransactionInterface[]): PreparedTransaction[] {
  return transactions.map((transaction) => {
    const d = new Date(transaction.occurred_at);
    const ms = d.getTime();
    return {
      transaction,
      ms,
      month: Number.isNaN(ms) ? null : toYearMonth(d),
      expenseKey: expenseKey(transaction),
      incomeKey: incomeKey(transaction),
    };
  });
}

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

function expenseKey(t: TransactionInterface): ExpenseSliceKey | null {
  if (t.type !== "expense" || t.category === "investment") return null;
  if (t.category === "debt") return "commitments";
  return (t.category as ExpenseSliceKey | null) ?? "other";
}

function incomeKey(t: TransactionInterface): IncomeSliceKey | null {
  if (t.type !== "income" || t.category === "investment") return null;
  return (t.category as IncomeSliceKey | null) ?? "other";
}

/** Sums by key into slices, largest first (ties keep first-seen order). */
function toSlices<K extends string>(amounts: Map<K, number>): { total: number; slices: Slice<K>[] } {
  const total = round2([...amounts.values()].reduce((s, n) => s + n, 0));
  const slices = [...amounts.entries()]
    .filter(([, amount]) => amount > 0)
    .map(([key, amount]) => ({ key, amount: round2(amount), share: total > 0 ? amount / total : 0 }))
    .sort((a, b) => b.amount - a.amount);
  return { total, slices };
}

function add<K>(map: Map<K, number>, key: K, amount: number) {
  map.set(key, (map.get(key) ?? 0) + amount);
}

export function buildMonthReport(transactions: TransactionInterface[], ym: YearMonth): MonthReport {
  return buildPeriodReport(transactions, periodContaining("month", new Date(ym.year, ym.month, 1)));
}

/** Totals and breakdowns for any day, week or month. */
export function buildPeriodReport(
  transactions: TransactionInterface[],
  period: Period,
  prepared?: PreparedTransaction[],
): MonthReport {
  const expenseAmounts = new Map<ExpenseSliceKey, number>();
  const incomeAmounts = new Map<IncomeSliceKey, number>();
  let bought = 0;
  let sold = 0;
  let count = 0;
  const entries = prepared ?? prepareTransactions(transactions);
  const all = period.kind === "all";
  const startMs = all ? 0 : period.start.getTime();
  const endMs = all ? 0 : period.end.getTime();

  for (const entry of entries) {
    if (!all && (Number.isNaN(entry.ms) || entry.ms < startMs || entry.ms >= endMs)) continue;
    const t = entry.transaction;
    count++;
    const ek = entry.expenseKey;
    if (ek) add(expenseAmounts, ek, t.amount);
    const ik = entry.incomeKey;
    if (ik) add(incomeAmounts, ik, t.amount);
    if (t.category === "investment" && t.type === "expense") bought += t.amount;
    if (t.category === "investment" && t.type === "income") sold += t.amount;
  }

  const expenses = toSlices(expenseAmounts);
  const income = toSlices(incomeAmounts);
  const net = round2(income.total - expenses.total);
  const invested = round2(Math.max(0, bought - sold));

  return {
    expenses,
    income,
    savings: { income: income.total, expenses: expenses.total, invested, net, kept: round2(net - invested) },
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
  return otherAmount > 0 ? [...kept, { key: otherKey, amount: round2(otherAmount), share: otherShare }] : kept;
}

/** Minimal allocation lookup needed to attribute a transaction's line to its account name. */
export type AccountRefRow = { id: number; account_name: string };

export type AccountFlow = { name: string; flow: number };

export type KeptAccountSlice = {
  key: string;
  name: string;
  /** Estimated share of `kept` allocated to this account. */
  amount: number;
  /** Net cash flow in the period used to weight the split. */
  flow: number;
  folded: boolean;
};

/**
 * Net movement of each account during `period`, from transactions linked to its
 * lines (income/expense `applied_delta` on `allocation_id`, plus a transfer's
 * `to_applied_delta` on `to_allocation_id`). Only accounts with at least one
 * transaction in the period appear — dormant accounts with large balances are
 * excluded. Sorted largest inflow first; outflows stay in the list with a
 * negative flow so the user can see why they got no share of kept savings.
 */
export function accountFlowsInPeriod(
  period: Period,
  transactions: readonly TransactionInterface[],
  allocations: readonly AccountRefRow[],
): AccountFlow[] {
  const nameById = new Map<number, string>();
  for (const a of allocations) {
    const name = a.account_name?.trim();
    if (name) nameById.set(a.id, name);
  }
  const flows = new Map<string, number>();
  const add = (allocationId: number | null | undefined, delta: number | null | undefined) => {
    if (allocationId == null) return;
    const name = nameById.get(allocationId);
    if (!name) return;
    if (!Number.isFinite(delta ?? NaN)) return;
    flows.set(name, (flows.get(name) ?? 0) + (delta as number));
  };
  for (const t of transactions) {
    if (!inPeriod(period, t.occurred_at)) continue;
    add(t.allocation_id, t.applied_delta ?? balanceDelta(t.type, t.amount));
    add(t.to_allocation_id, t.to_applied_delta ?? t.amount);
  }
  return [...flows.entries()]
    .map(([name, flow]) => ({ name, flow: round2(flow) }))
    .filter((x) => x.flow !== 0)
    .sort((a, b) => b.flow - a.flow);
}

/**
 * Split a positive `kept` amount across accounts in proportion to their net
 * inflow during the period (only accounts with positive flow get a share).
 * At most `maxAccounts` slices are returned; the smallest are folded into
 * "Other accounts". Returns [] when there is nothing to split, so callers can
 * fall back to one "Kept as cash" slice.
 */
export function splitKeptByAccountFlow(
  kept: number,
  flows: readonly AccountFlow[],
  maxAccounts: number,
): KeptAccountSlice[] {
  if (!Number.isFinite(kept) || kept <= 0 || maxAccounts <= 0) return [];
  const positive = flows.filter((f) => f.flow > 0).sort((a, b) => b.flow - a.flow);
  if (positive.length === 0) return [];

  const totalFlow = positive.reduce((sum, f) => sum + f.flow, 0);
  let buckets: { name: string; flow: number; folded: boolean }[];
  if (positive.length <= maxAccounts) {
    buckets = positive.map((f) => ({ name: f.name, flow: f.flow, folded: false }));
  } else {
    const namedCount = Math.max(0, maxAccounts - 1);
    const rest = positive.slice(namedCount).reduce((sum, f) => sum + f.flow, 0);
    buckets = [
      ...positive.slice(0, namedCount).map((f) => ({ name: f.name, flow: f.flow, folded: false })),
      { name: "Other accounts", flow: rest, folded: true },
    ];
  }

  let allocated = 0;
  return buckets
    .map((b, i) => {
      // Put any rounding remainder on the last slice so the split sums to `kept`.
      const amount =
        i === buckets.length - 1
          ? round2(Math.max(0, kept - allocated))
          : round2((b.flow / totalFlow) * kept);
      allocated += amount;
      return {
        key: b.folded ? "other-accounts" : `account:${b.name}`,
        name: b.name,
        amount,
        flow: round2(b.flow),
        folded: b.folded,
      };
    })
    .filter((s) => s.amount > 0);
}

/** Income and expenses for `count` months ending at (and including) `end`, oldest first. */
export function buildHistory(
  transactions: TransactionInterface[],
  end: YearMonth,
  count: number,
  prepared?: PreparedTransaction[],
): HistoryPoint[] {
  const points: HistoryPoint[] = [];
  for (let i = count - 1; i >= 0; i--) points.push({ ...shiftMonth(end, -i), income: 0, expenses: 0 });
  const index = new Map(points.map((p, i) => [p.year * 12 + p.month, i]));

  for (const entry of prepared ?? prepareTransactions(transactions)) {
    const m = entry.month;
    if (!m) continue;
    const i = index.get(m.year * 12 + m.month);
    if (i == null) continue;
    const t = entry.transaction;
    if (entry.incomeKey) points[i].income += t.amount;
    if (entry.expenseKey) points[i].expenses += t.amount;
  }
  return points.map((p) => ({ ...p, income: round2(p.income), expenses: round2(p.expenses) }));
}

/** Zakat recorded as paid (expenses in the zakat category) in a calendar year. */
export function zakatPaidInYear(
  transactions: TransactionInterface[],
  year: number,
  prepared?: PreparedTransaction[],
): number {
  let sum = 0;
  for (const entry of prepared ?? prepareTransactions(transactions)) {
    const t = entry.transaction;
    if (t.type !== "expense" || t.category !== "zakat") continue;
    if (entry.month?.year === year) sum += t.amount;
  }
  return round2(sum);
}

/** How many expenses in the month have no spending category yet. */
export function uncategorisedCount(
  transactions: TransactionInterface[],
  ym: YearMonth,
  prepared?: PreparedTransaction[],
): number {
  let count = 0;
  for (const entry of prepared ?? prepareTransactions(transactions)) {
    const t = entry.transaction;
    if (t.type !== "expense" || t.category || !entry.month) continue;
    if (entry.month.year === ym.year && entry.month.month === ym.month) count++;
  }
  return count;
}

/** How many expenses in the period have no spending category yet. */
export function uncategorisedInPeriod(
  transactions: TransactionInterface[],
  period: Period,
  prepared?: PreparedTransaction[],
): number {
  const entries = prepared ?? prepareTransactions(transactions);
  const all = period.kind === "all";
  const startMs = all ? 0 : period.start.getTime();
  const endMs = all ? 0 : period.end.getTime();
  let count = 0;
  for (const entry of entries) {
    const t = entry.transaction;
    if (t.type !== "expense" || t.category) continue;
    if (!all && (Number.isNaN(entry.ms) || entry.ms < startMs || entry.ms >= endMs)) continue;
    count++;
  }
  return count;
}

/**
 * Income and expenses for `count` periods of the same kind ending at (and
 * including) `end`, oldest first: the last days, weeks or months.
 */
export function buildPeriodHistory(
  transactions: TransactionInterface[],
  end: Period,
  count: number,
  prepared?: PreparedTransaction[],
): PeriodPoint[] {
  const periods: Period[] = [];
  for (let i = count - 1; i >= 0; i--) periods.push(shiftPeriod(end, -i));
  const points: PeriodPoint[] = periods.map((p) => ({ start: p.start, kind: p.kind, income: 0, expenses: 0 }));
  const starts = periods.map((p) => p.start.getTime());
  const ends = periods.map((p) => p.end.getTime());
  const first = starts[0];
  const last = ends[ends.length - 1];
  const all = end.kind === "all";

  for (const entry of prepared ?? prepareTransactions(transactions)) {
    const ms = entry.ms;
    if (Number.isNaN(ms) || ms < first || ms >= last) continue;
    let i: number;
    if (all) {
      // shiftPeriod("all") returns the same period repeated; findIndex picks the first.
      i = 0;
    } else {
      i = -1;
      let lo = 0;
      let hi = periods.length - 1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (ms < starts[mid]) hi = mid - 1;
        else if (ms >= ends[mid]) lo = mid + 1;
        else {
          i = mid;
          break;
        }
      }
      if (i < 0) continue;
    }
    const t = entry.transaction;
    if (entry.incomeKey) points[i].income += t.amount;
    if (entry.expenseKey) points[i].expenses += t.amount;
  }
  return points.map((p) => ({ ...p, income: round2(p.income), expenses: round2(p.expenses) }));
}
