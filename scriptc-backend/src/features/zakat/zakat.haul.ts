import { addHijriYear } from "./zakat.hijri";

// Ported from computeHaulStatus in mobile/local/zakat-service.ts. Pure, on epoch-ms numbers;
// -1 means "no date".
//
// Nisab only has to be held at the start of a cycle and at each annual checkpoint
// (haulStart + N hijri years); a dip in between is ignored. A checkpoint reached without nisab
// skips that year and rolls to the next one. With no haul start yet, a new cycle anchors to the
// last payment, else to now.

export const ZAKAT_RATE = 0.025;
/** Days before the haul completes at which status switches from PENDING to DUE. */
export const DUE_WINDOW_DAYS = 7;

export interface HaulResult {
  status: string; // PENDING | DUE | OVERDUE
  nextDueMs: number; // -1 when none
  newHaulStartMs: number; // -1 when none
}

function statusFromDue(startMs: number, dueMs: number, nowMs: number): HaulResult {
  const days = Math.trunc((dueMs - nowMs) / (1000 * 60 * 60) / 24);
  if (days <= 0) return { status: "OVERDUE", nextDueMs: dueMs, newHaulStartMs: startMs };
  if (days <= DUE_WINDOW_DAYS) return { status: "DUE", nextDueMs: dueMs, newHaulStartMs: startMs };
  return { status: "PENDING", nextDueMs: dueMs, newHaulStartMs: startMs };
}

export function computeHaulStatus(haulStartMs: number, lastPaidMs: number, nisabReached: boolean, nowMs: number): HaulResult {
  if (haulStartMs < 0) {
    if (!nisabReached) return { status: "PENDING", nextDueMs: -1, newHaulStartMs: -1 };
    const start = lastPaidMs >= 0 ? lastPaidMs : nowMs;
    return statusFromDue(start, addHijriYear(start), nowMs);
  }
  let due = addHijriYear(haulStartMs);
  while (due <= nowMs && !nisabReached) due = addHijriYear(due);
  return statusFromDue(haulStartMs, due, nowMs);
}
