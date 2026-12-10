// Ported from mobile/local/report.ts + components/transactions/period.ts. Pure: no database.
//
// The device groups by the phone's local calendar. The server has no timezone, so every
// function works in "local space": epoch ms already shifted by the client's UTC offset
// (X-Tz-Offset, minutes east of UTC) and read with the UTC getters. scriptc has no Date
// setters, so all calendar maths is Date.UTC on numbers.
//
// What counts where (unchanged from the device):
// - Expenses: `expense` by category (untagged = "other"); "debt" shows as "commitments".
// - Income: `income` by category (untagged = "other").
// - The "investment" category on either side is money moving into or out of investments,
//   not spending or earning: it counts as neither.
// - Transfers are never counted. Savings = income - expenses; of that, investments bought
//   minus sold is "invested", the rest is "kept".

import { round2 } from "../../shared/validate";

const DAY_MS = 86400000;

export interface TxnLite {
  type: string;
  amount: number;
  category: string | null;
  /** Epoch ms in local space (UTC instant + offset). NaN when unparseable. */
  at: number;
}

export interface Period {
  kind: string; // day | week | month | year | all
  start: number; // local-space ms, inclusive
  end: number; // local-space ms, exclusive
}

export interface Slice {
  key: string;
  amount: number;
  share: number;
}

export interface Totals {
  total: number;
  slices: Slice[];
}

export interface PeriodReport {
  expenses: Totals;
  income: Totals;
  savings: { income: number; expenses: number; invested: number; net: number; kept: number };
  transactionCount: number;
}

export interface PeriodPoint {
  start: number;
  kind: string;
  income: number;
  expenses: number;
}

export const PERIOD_KINDS = ["day", "week", "month", "year", "all"];

/** Convert an ISO instant to local-space ms. */
export function toLocal(iso: string, offsetMinutes: number): number {
  return Date.parse(iso) + offsetMinutes * 60000;
}

export function periodContaining(kind: string, at: number): Period {
  const d = new Date(at);
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth();
  const day = d.getUTCDate();
  if (kind === "day") return { kind, start: Date.UTC(y, m, day), end: Date.UTC(y, m, day + 1) };
  if (kind === "week") {
    // getUTCDay(): Sunday 0 .. Saturday 6; weeks run Monday to Sunday.
    const back = (d.getUTCDay() + 6) % 7;
    return { kind, start: Date.UTC(y, m, day - back), end: Date.UTC(y, m, day - back + 7) };
  }
  if (kind === "month") return { kind, start: Date.UTC(y, m, 1), end: Date.UTC(y, m + 1, 1) };
  if (kind === "year") return { kind, start: Date.UTC(y, 0, 1), end: Date.UTC(y + 1, 0, 1) };
  return { kind: "all", start: -8.64e15, end: 8.64e15 };
}

/** The period `delta` steps before (negative) or after (positive) this one. */
export function shiftPeriod(p: Period, delta: number): Period {
  const s = new Date(p.start);
  const y = s.getUTCFullYear();
  const m = s.getUTCMonth();
  const day = s.getUTCDate();
  if (p.kind === "day") return periodContaining("day", Date.UTC(y, m, day + delta));
  if (p.kind === "week") return periodContaining("week", Date.UTC(y, m, day + delta * 7));
  if (p.kind === "month") return periodContaining("month", Date.UTC(y, m + delta, 1));
  if (p.kind === "year") return periodContaining("year", Date.UTC(y + delta, 0, 1));
  return p;
}

export function inPeriod(p: Period, at: number): boolean {
  if (p.kind === "all") return true;
  return !Number.isNaN(at) && at >= p.start && at < p.end;
}

function expenseKey(t: TxnLite): string | null {
  if (t.type !== "expense" || t.category === "investment") return null;
  if (t.category === "debt") return "commitments";
  return t.category === null ? "other" : t.category;
}

function incomeKey(t: TxnLite): string | null {
  if (t.type !== "income" || t.category === "investment") return null;
  return t.category === null ? "other" : t.category;
}

function add(map: Map<string, number>, key: string, amount: number): void {
  map.set(key, (map.get(key) ?? 0) + amount);
}

/** Sums by key into slices, largest first (ties keep first-seen order; sort is stable). */
function toSlices(amounts: Map<string, number>): Totals {
  let rawTotal = 0;
  for (const v of amounts.values()) rawTotal += v;
  const total = round2(rawTotal);
  const slices: Slice[] = [];
  for (const [key, amount] of amounts) {
    if (amount > 0) slices.push({ key, amount: round2(amount), share: total > 0 ? amount / total : 0 });
  }
  slices.sort((a, b) => b.amount - a.amount);
  return { total, slices };
}

export function buildPeriodReport(txns: TxnLite[], period: Period): PeriodReport {
  const expenseAmounts = new Map<string, number>();
  const incomeAmounts = new Map<string, number>();
  let bought = 0;
  let sold = 0;
  let count = 0;
  for (const t of txns) {
    if (!inPeriod(period, t.at)) continue;
    count++;
    const ek = expenseKey(t);
    if (ek !== null) add(expenseAmounts, ek, t.amount);
    const ik = incomeKey(t);
    if (ik !== null) add(incomeAmounts, ik, t.amount);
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
 * At most `max` slices for a chart: the largest `max - 1` named ones, then everything else
 * (plus any existing `otherKey` slice) folded into one `otherKey` slice, always last.
 */
export function foldSlices(slices: Slice[], max: number, otherKey: string): Slice[] {
  const named = slices.filter((s) => s.key !== otherKey);
  const existing = slices.find((s) => s.key === otherKey);
  const fits = named.length + (existing === undefined ? 0 : 1) <= max;
  const kept = fits ? named : named.slice(0, max - 1);
  const rest = fits ? [] : named.slice(max - 1);
  let amount = existing === undefined ? 0 : existing.amount;
  let share = existing === undefined ? 0 : existing.share;
  for (const r of rest) {
    amount += r.amount;
    share += r.share;
  }
  return amount > 0 ? kept.concat([{ key: otherKey, amount: round2(amount), share }]) : kept;
}

/** Income and expenses for `count` periods of one kind ending at (and including) `end`, oldest first. */
export function buildPeriodHistory(txns: TxnLite[], end: Period, count: number): PeriodPoint[] {
  const periods: Period[] = [];
  for (let i = count - 1; i >= 0; i--) periods.push(shiftPeriod(end, -i));
  const points: PeriodPoint[] = periods.map((p) => ({ start: p.start, kind: p.kind, income: 0, expenses: 0 }));
  if (periods.length === 0) return points;
  const first = periods[0].start;
  const last = periods[periods.length - 1].end;
  for (const t of txns) {
    if (Number.isNaN(t.at) || t.at < first || t.at >= last) continue;
    const i = periods.findIndex((p) => t.at >= p.start && t.at < p.end);
    if (i < 0) continue;
    if (incomeKey(t) !== null) points[i].income += t.amount;
    if (expenseKey(t) !== null) points[i].expenses += t.amount;
  }
  for (const p of points) {
    p.income = round2(p.income);
    p.expenses = round2(p.expenses);
  }
  return points;
}

/** Zakat recorded as paid (expenses in the zakat category) in a calendar year. */
export function zakatPaidInYear(txns: TxnLite[], year: number): number {
  let sum = 0;
  for (const t of txns) {
    if (t.type !== "expense" || t.category !== "zakat" || Number.isNaN(t.at)) continue;
    if (new Date(t.at).getUTCFullYear() === year) sum += t.amount;
  }
  return round2(sum);
}

/** How many expenses in the period have no spending category yet. */
export function uncategorisedInPeriod(txns: TxnLite[], period: Period): number {
  let n = 0;
  for (const t of txns) if (t.type === "expense" && t.category === null && inPeriod(period, t.at)) n++;
  return n;
}

export { DAY_MS };
