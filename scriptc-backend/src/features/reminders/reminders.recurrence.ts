// Ported from mobile/local/reminder-recurrence.ts. All calendar maths is UTC, done on epoch
// milliseconds (scriptc has no Date setters).

export const RECURRENCES = ["one_time", "daily", "weekly", "monthly", "quarterly", "yearly", "custom"];

const DAY_MS = 86400000;

/**
 * Adds `months` calendar months, clamping to the last valid day of the target month
 * (31 Jan + 1 month = 28/29 Feb), so bills keep their day instead of drifting.
 */
export function addMonthsClamped(ms: number, months: number): number {
  const d = new Date(ms);
  const lastDay = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + months + 1, 0)).getUTCDate();
  const day = Math.min(d.getUTCDate(), lastDay);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + months, day, d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds(), d.getUTCMilliseconds());
}

/** One cycle after `current`; -1 for a one-time reminder (it just stays overdue). */
export function computeNextDueMs(current: number, recurrence: string, intervalDays: number | null): number {
  if (recurrence === "daily") return current + DAY_MS;
  if (recurrence === "weekly") return current + 7 * DAY_MS;
  if (recurrence === "monthly") return addMonthsClamped(current, 1);
  if (recurrence === "quarterly") return addMonthsClamped(current, 3);
  if (recurrence === "yearly") return addMonthsClamped(current, 12);
  if (recurrence === "custom") {
    // A non-positive interval (bad data) would loop forever in the catch-up loop.
    return current + (intervalDays !== null && intervalDays > 0 ? intervalDays : 30) * DAY_MS;
  }
  return -1;
}

/** Whole UTC calendar days from `now` to `due` (negative when overdue). */
export function daysUntilDue(dueMs: number, nowMs: number): number {
  const due = new Date(dueMs);
  const now = new Date(nowMs);
  const dueMidnight = Date.UTC(due.getUTCFullYear(), due.getUTCMonth(), due.getUTCDate());
  const nowMidnight = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return Math.round((dueMidnight - nowMidnight) / DAY_MS);
}
