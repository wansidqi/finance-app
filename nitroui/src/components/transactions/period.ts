/**
 * Calendar periods for the transaction list and Reports: a day, a week (Monday to Sunday), a
 * month, a year, or everything. All boundaries are local days, as the list
 * groups transactions by their local day.
 */
export type PeriodKind = "day" | "week" | "month" | "year" | "all";

export type Period = {
  kind: PeriodKind;
  /** First instant of the period (inclusive). Unused for "all". */
  start: Date;
  /** First instant after the period (exclusive). Unused for "all". */
  end: Date;
};

export const PERIOD_KINDS: { key: PeriodKind; label: string }[] = [
  { key: "week", label: "Week" },
  { key: "month", label: "Month" },
  { key: "year", label: "Year" },
  { key: "all", label: "All" },
];

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/** The period of the given kind that contains `at`. */
export function periodContaining(kind: PeriodKind, at: Date): Period {
  const y = at.getFullYear();
  const m = at.getMonth();
  switch (kind) {
    case "day":
      return { kind, start: new Date(y, m, at.getDate()), end: new Date(y, m, at.getDate() + 1) };
    case "week": {
      // getDay(): Sunday 0 … Saturday 6; the week starts on Monday.
      const back = (at.getDay() + 6) % 7;
      const start = new Date(y, m, at.getDate() - back);
      return { kind, start, end: new Date(y, m, at.getDate() - back + 7) };
    }
    case "month":
      return { kind, start: new Date(y, m, 1), end: new Date(y, m + 1, 1) };
    case "year":
      return { kind, start: new Date(y, 0, 1), end: new Date(y + 1, 0, 1) };
    case "all":
      return { kind, start: new Date(-8.64e15), end: new Date(8.64e15) };
  }
}

/** The period `delta` steps before (negative) or after (positive) this one. */
export function shiftPeriod(p: Period, delta: number): Period {
  const s = p.start;
  switch (p.kind) {
    case "day":
      return periodContaining("day", new Date(s.getFullYear(), s.getMonth(), s.getDate() + delta));
    case "week":
      return periodContaining("week", new Date(s.getFullYear(), s.getMonth(), s.getDate() + delta * 7));
    case "month":
      return periodContaining("month", new Date(s.getFullYear(), s.getMonth() + delta, 1));
    case "year":
      return periodContaining("year", new Date(s.getFullYear() + delta, 0, 1));
    case "all":
      return p;
  }
}

export function inPeriod(p: Period, iso: string): boolean {
  return inPeriodMs(p, new Date(iso).getTime());
}

/** `inPeriod` for a timestamp already parsed (NaN for an invalid date). */
export function inPeriodMs(p: Period, ms: number): boolean {
  if (p.kind === "all") return true;
  return !Number.isNaN(ms) && ms >= p.start.getTime() && ms < p.end.getTime();
}

/** "Wed, 9 Dec 2026", "December 2026", "2026", "8 – 14 Dec 2026", "29 Dec 2025 – 4 Jan 2026". */
export function periodLabel(p: Period): string {
  switch (p.kind) {
    case "month":
      return `${MONTHS[p.start.getMonth()]} ${p.start.getFullYear()}`;
    case "year":
      return String(p.start.getFullYear());
    case "all":
      return "All time";
    case "day":
      return `${DAYS[p.start.getDay()].slice(0, 3)}, ${p.start.getDate()} ${MONTHS[p.start.getMonth()].slice(0, 3)} ${p.start.getFullYear()}`;
    case "week": {
      const a = p.start;
      const b = new Date(p.end.getFullYear(), p.end.getMonth(), p.end.getDate() - 1);
      const mon = (d: Date) => MONTHS[d.getMonth()].slice(0, 3);
      if (a.getFullYear() !== b.getFullYear()) {
        return `${a.getDate()} ${mon(a)} ${a.getFullYear()} – ${b.getDate()} ${mon(b)} ${b.getFullYear()}`;
      }
      if (a.getMonth() !== b.getMonth()) {
        return `${a.getDate()} ${mon(a)} – ${b.getDate()} ${mon(b)} ${b.getFullYear()}`;
      }
      return `${a.getDate()} – ${b.getDate()} ${mon(b)} ${b.getFullYear()}`;
    }
  }
}

/** "This week", "Last month", "This year"; null when the period is further away. */
export function periodNearName(p: Period, now: Date): string | null {
  if (p.kind === "all") return null;
  const unit = p.kind;
  const current = periodContaining(p.kind, now);
  if (current.start.getTime() === p.start.getTime()) return unit === "day" ? "Today" : `This ${unit}`;
  if (shiftPeriod(current, -1).start.getTime() === p.start.getTime()) return unit === "day" ? "Yesterday" : `Last ${unit}`;
  return null;
}

/** "December 2026" for a month heading inside a longer period. */
export function monthHeading(d: Date): string {
  return `${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

/**
 * Whether stepping is useful: back while something was recorded before this
 * period, forward while this period ends before now or before the latest record.
 */
export function stepBounds(p: Period, occurredAt: string[], now: Date): { canBack: boolean; canForward: boolean } {
  return stepBoundsMs(
    p,
    occurredAt.map((iso) => new Date(iso).getTime()),
    now.getTime(),
  );
}

/** `stepBounds` for timestamps already parsed (NaN entries are ignored). */
export function stepBoundsMs(p: Period, occurredMs: number[], nowMs: number): { canBack: boolean; canForward: boolean } {
  if (p.kind === "all") return { canBack: false, canForward: false };
  let earliest = Infinity;
  let latest = -Infinity;
  for (const t of occurredMs) {
    if (Number.isNaN(t)) continue;
    if (t < earliest) earliest = t;
    if (t > latest) latest = t;
  }
  const end = p.end.getTime();
  return {
    canBack: earliest < p.start.getTime(),
    canForward: end <= nowMs || end <= latest,
  };
}
