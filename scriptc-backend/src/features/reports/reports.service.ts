import * as crud from "../../shared/crud";
import type { Row } from "../../shared/crud";
import { query } from "../../shared/db";
import { HttpError } from "../../shared/errors";
import { transactionsTable } from "../transactions/transactions.model";
import { PERIOD_KINDS, buildPeriodHistory, buildPeriodReport, periodContaining, toLocal, uncategorisedInPeriod, zakatPaidInYear } from "./reports.calc";
import type { Period, TxnLite } from "./reports.calc";

// Ported from mobile/local/report.ts. Reports are read-only and derived on every call from the
// user's transactions, so they always agree with the transaction list. The calendar is the
// client's: `offsetMinutes` is the X-Tz-Offset header (minutes east of UTC, e.g. 480 for
// Malaysia, default 0) and the anchor date is a YYYY-MM-DD in that calendar, or "today".

const MAX_HISTORY = 60;

export function parseOffset(header: string | undefined): number {
  if (header === undefined || header.trim() === "") return 0;
  const n = Number(header);
  if (!Number.isInteger(n) || n < -840 || n > 840) throw new HttpError(400, "X-Tz-Offset must be whole minutes east of UTC (-840..840)");
  return n;
}

/** Header wins; when absent, the offset last stored for this user (0 if never seen). */
export async function resolveOffset(header: string | undefined, userId: string): Promise<number> {
  if (header !== undefined && header.trim() !== "") return parseOffset(header);
  const rows = (await query("SELECT tz_offset_minutes FROM ui_settings WHERE user_id = ? LIMIT 1", [userId])) as Row[];
  const saved = rows.length > 0 ? rows[0].tz_offset_minutes : null;
  return typeof saved === "number" && Number.isInteger(saved) && saved >= -840 && saved <= 840 ? saved : 0;
}

function pad(n: number): string {
  return n < 10 ? "0" + String(n) : String(n);
}

function isoOfLocal(local: number, offsetMinutes: number): string {
  return new Date(local - offsetMinutes * 60000).toISOString();
}

function anchorOf(date: string, offsetMinutes: number): number {
  if (date === "today") return Date.now() + offsetMinutes * 60000;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new HttpError(400, "date must be YYYY-MM-DD or today");
  const y = Number(date.slice(0, 4));
  const m = Number(date.slice(5, 7));
  const d = Number(date.slice(8, 10));
  const t = Date.UTC(y, m - 1, d);
  const back = new Date(t);
  if (back.getUTCFullYear() !== y || back.getUTCMonth() !== m - 1 || back.getUTCDate() !== d) throw new HttpError(400, "date is not a real calendar day");
  return t;
}

function readKind(kind: string): string {
  if (!PERIOD_KINDS.includes(kind)) throw new HttpError(400, "kind must be one of " + PERIOD_KINDS.join(", "));
  return kind;
}

async function loadTransactions(userId: string, offsetMinutes: number): Promise<TxnLite[]> {
  const out: TxnLite[] = [];
  for (const r of await crud.list(transactionsTable, userId, "occurred_at")) {
    // The device treats an empty category like no category at all.
    const c = r.category;
    out.push({
      type: r.type as string,
      amount: r.amount as number,
      category: typeof c === "string" && c !== "" ? c : null,
      at: toLocal(r.occurred_at as string, offsetMinutes),
    });
  }
  return out;
}

function describe(p: Period, offsetMinutes: number): Record<string, unknown> {
  if (p.kind === "all") return { kind: "all", start: null, end: null };
  const s = new Date(p.start);
  return {
    kind: p.kind,
    start: isoOfLocal(p.start, offsetMinutes),
    end: isoOfLocal(p.end, offsetMinutes),
    local_start: s.getUTCFullYear() + "-" + pad(s.getUTCMonth() + 1) + "-" + pad(s.getUTCDate()),
  };
}

/** Totals, breakdowns and the count of uncategorised expenses for one day/week/month/year/all. */
export async function periodReport(userId: string, kind: string, date: string, offsetMinutes: number): Promise<Record<string, unknown>> {
  const period = periodContaining(readKind(kind), anchorOf(date, offsetMinutes));
  const txns = await loadTransactions(userId, offsetMinutes);
  return { period: describe(period, offsetMinutes), ...buildPeriodReport(txns, period), uncategorised: uncategorisedInPeriod(txns, period) };
}

/** Income and expenses for the last `count` periods of one kind ending with the one holding `date`. */
export async function history(userId: string, kind: string, date: string, count: number, offsetMinutes: number): Promise<Record<string, unknown>[]> {
  const k = readKind(kind);
  if (k === "all") throw new HttpError(400, "history needs day, week, month or year");
  if (!Number.isInteger(count) || count < 1 || count > MAX_HISTORY) throw new HttpError(400, "count must be 1.." + String(MAX_HISTORY));
  const end = periodContaining(k, anchorOf(date, offsetMinutes));
  const txns = await loadTransactions(userId, offsetMinutes);
  return buildPeriodHistory(txns, end, count).map((p) => ({
    start: isoOfLocal(p.start, offsetMinutes),
    kind: p.kind,
    income: p.income,
    expenses: p.expenses,
  }));
}

export async function zakatPaid(userId: string, year: number, offsetMinutes: number): Promise<Record<string, unknown>> {
  if (!Number.isInteger(year) || year < 1900 || year > 3000) throw new HttpError(400, "year must be a four-digit year");
  return { year, paid: zakatPaidInYear(await loadTransactions(userId, offsetMinutes), year) };
}
