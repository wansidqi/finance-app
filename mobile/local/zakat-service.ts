import { PlatformShare, UpdateZakatTrackerRequest, ZakatTrackerDto } from "@/interface/zakat";
import { getAllAllocations } from "./asset-service";
import { getDb } from "./db";
import { round2 } from "./money";
import { shouldUseLocalReads, shouldUseLocalWrites } from "./data-source";
import * as remote from "./remote/zakat";
import { isOfflineError, noteOfflineFallback } from "./remote/offline";
import { addHijriYear, format as formatHijri } from "./hijri";
import { resolveNisab } from "./nisab-resolver";

// Ported from backend/internal/zakat (Go) — keep in sync if that changes.

const ZAKAT_RATE = 0.025;

/** How many days before the haul completes that status switches from PENDING to DUE. */
export const DUE_WINDOW_DAYS = 7;

interface ZakatTrackerRow {
  id: number;
  user_id: number | null;
  category: string;
  last_paid_date: string | null;
  haul_start_date: string | null;
  status: string;
  created_at: string;
  updated_at: string | null;
}

function parseDate(s: string | null): Date | null {
  return s ? new Date(s) : null;
}

interface CategoryTotal {
  value: number;
  platforms: Map<string, number>;
}

export interface HaulResult {
  status: "PENDING" | "DUE" | "OVERDUE";
  nextDue: Date | null;
  newHaulStart: Date | null;
}

/**
 * Derives the haul (zakat year) status from the category's current haul
 * start date and whether nisab is currently held.
 *
 * Nisab only has to be held at the start of a cycle and again at each
 * annual checkpoint (haulStart + N hijri years) — a dip in between is
 * ignored, per the "start & end only" majority position (confirmed against
 * two independent sources, see zakat-haul-nisab-question.md history). The
 * anchor date itself never moves except when the user records a payment
 * (see upsertTracker); it is not reset just because nisab was briefly
 * unmet.
 *
 * If a checkpoint is reached without nisab held, that year's zakat is
 * skipped and we roll forward to the next annual checkpoint on the same
 * anchor — we don't have historical nisab snapshots, so the checkpoint
 * closest to "now" is evaluated using the current nisabReached as a stand-in
 * for its value on that date.
 *
 * When there's no recorded haul start yet, a new cycle anchors to
 * lastPaidDate (the last time zakat was actually paid) rather than "now" —
 * "now" is only used as a last resort when zakat has never been paid for
 * this category either.
 */
export function computeHaulStatus(
  haulStart: Date | null,
  lastPaidDate: Date | null,
  nisabReached: boolean,
  now: Date,
): HaulResult {
  if (!haulStart) {
    if (!nisabReached) {
      return { status: "PENDING", nextDue: null, newHaulStart: null };
    }
    const start = lastPaidDate ?? now;
    return statusFromDue(start, addHijriYear(start), now);
  }

  let due = addHijriYear(haulStart);
  while (due.getTime() <= now.getTime() && !nisabReached) {
    due = addHijriYear(due);
  }
  return statusFromDue(haulStart, due, now);
}

function statusFromDue(start: Date, due: Date, now: Date): HaulResult {
  const hours = (due.getTime() - now.getTime()) / (1000 * 60 * 60);
  const daysUntilDue = Math.trunc(hours / 24);

  if (daysUntilDue <= 0) {
    return { status: "OVERDUE", nextDue: due, newHaulStart: start };
  }
  if (daysUntilDue <= DUE_WINDOW_DAYS) {
    return { status: "DUE", nextDue: due, newHaulStart: start };
  }
  return { status: "PENDING", nextDue: due, newHaulStart: start };
}

// Every category is tracked unconditionally — there's no opt-out, so all
// tracker rows are relevant regardless of their (now-vestigial) status column.
async function getAllTrackers(): Promise<ZakatTrackerRow[]> {
  const db = await getDb();
  return db.getAllAsync<ZakatTrackerRow>("SELECT * FROM zakat_tracker");
}

async function updateHaulStartDate(category: string, haulStart: Date | null): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    "UPDATE zakat_tracker SET haul_start_date = ?, updated_at = CURRENT_TIMESTAMP WHERE category = ?",
    haulStart ? haulStart.toISOString() : null,
    category,
  );
}

/** Creates an empty tracker row for a category if it has none, and returns it. */
async function ensureTrackerRow(category: string): Promise<ZakatTrackerRow | null> {
  const db = await getDb();
  await db.runAsync(
    `INSERT OR IGNORE INTO zakat_tracker (user_id, category, last_paid_date, haul_start_date, status, created_at, updated_at)
     VALUES (NULL, ?, NULL, NULL, 'ACTIVE', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
    category,
  );
  return db.getFirstAsync<ZakatTrackerRow>("SELECT * FROM zakat_tracker WHERE category = ?", category);
}

export async function getAllCategories(): Promise<ZakatTrackerDto[]> {
  if (!(await shouldUseLocalReads())) {
    try {
      return await remote.getAllCategories();
    } catch (err) {
      if (!isOfflineError(err)) throw err;
      noteOfflineFallback();
    }
  }
  // Zakat is aggregated from allocations: each carries its own category, and
  // only zakatable, is_mine ones count.
  const allocations = await getAllAllocations();

  const categories = new Map<string, CategoryTotal>();
  for (const al of allocations) {
    if (!al.is_zakatable || !al.is_mine) continue;

    let agg = categories.get(al.category);
    if (!agg) {
      agg = { value: 0, platforms: new Map() };
      categories.set(al.category, agg);
    }

    const platform =
      al.account_platform && al.account_platform.trim() !== ""
        ? al.account_platform
        : al.account_name || "Unspecified";
    agg.value += al.amount;
    agg.platforms.set(platform, (agg.platforms.get(platform) ?? 0) + al.amount);
  }

  const trackers = await getAllTrackers();
  const trackerMap = new Map(trackers.map((t) => [t.category, t]));

  const now = new Date();
  const { nisabRM: currentNisab, source: nisabSource } = await resolveNisab({ allowNetwork: false });
  const dtos: ZakatTrackerDto[] = [];

  for (const [category, agg] of categories) {
    const value = round2(agg.value);
    // Null (not false!) when nisab itself is unavailable — treating unknown
    // as "not reached" would be actively wrong here, since an outage in the
    // nisab source must never look like the user's holdings actually
    // dropped below nisab (see the nisabReached === null branch below).
    const nisabReached = currentNisab === null ? null : value >= currentNisab;
    const zakatDue = nisabReached ? round2(value * ZAKAT_RATE) : 0;

    const platformBreakdown: PlatformShare[] = [];
    for (const [platform, platformValue] of agg.platforms) {
      const platformDue = nisabReached && value > 0 ? round2((platformValue / value) * zakatDue) : 0;
      platformBreakdown.push({ platform, value: round2(platformValue), zakat_due: platformDue });
    }

    const dto: ZakatTrackerDto = {
      id: null,
      user_id: null,
      category,
      value,
      status: null,
      created_at: null,
      updated_at: null,
      is_tracked: true,
      haul_status: "UNKNOWN",
      nisab: currentNisab,
      nisab_source: nisabSource,
      nisab_reached: nisabReached,
      last_paid_date: null,
      last_paid_date_hijri: null,
      haul_start_date: null,
      next_due_date: null,
      next_due_date_hijri: null,
      zakat_due: zakatDue,
      platform_breakdown: platformBreakdown,
    };

    let tracker = trackerMap.get(category);
    if (!tracker && nisabReached === true) {
      // First time this category holds nisab: it has no tracker row yet, and
      // without one the haul logic below never runs, so the haul would never
      // start. Create the row (no start date yet); computeHaulStatus then sees
      // "nisab held, no haul start" and anchors the new haul to today.
      tracker = (await ensureTrackerRow(category)) ?? undefined;
    }
    if (tracker) {
      dto.id = tracker.id;
      dto.user_id = tracker.user_id;
      dto.status = tracker.status as ZakatTrackerDto["status"];
      dto.created_at = tracker.created_at;
      dto.updated_at = tracker.updated_at;

      const lastPaidDate = parseDate(tracker.last_paid_date);
      dto.last_paid_date = tracker.last_paid_date;
      if (lastPaidDate) {
        dto.last_paid_date_hijri = await formatHijri(lastPaidDate);
      }

      const haulStart = parseDate(tracker.haul_start_date);
      dto.haul_start_date = tracker.haul_start_date;

      if (nisabReached === null) {
        // Nisab is unavailable right now — never write to the tracker in
        // this branch (no reset, no haul-start update). We can't
        // responsibly assess whether nisab is still held, so the existing
        // stored cycle is left exactly as-is and only surfaced as
        // informational (next_due_date, if a cycle was already in
        // progress) rather than asserting a real PENDING/DUE/OVERDUE status.
        dto.haul_status = "UNKNOWN";
        if (haulStart) {
          const due = addHijriYear(haulStart);
          dto.next_due_date = due.toISOString();
          dto.next_due_date_hijri = await formatHijri(due);
        }
      } else {
        const { status, nextDue, newHaulStart } = computeHaulStatus(
          haulStart,
          lastPaidDate,
          nisabReached,
          now,
        );
        dto.haul_status = status;
        dto.next_due_date = nextDue ? nextDue.toISOString() : null;
        dto.haul_start_date = newHaulStart ? newHaulStart.toISOString() : null;
        if (nextDue) {
          dto.next_due_date_hijri = await formatHijri(nextDue);
        }

        if (haulStart === null && newHaulStart !== null) {
          await updateHaulStartDate(category, newHaulStart);
        }
      }
    }

    dtos.push(dto);
  }

  return dtos;
}

/**
 * Sets only the haul start date (when the user first held nisab), leaving the
 * last-paid date alone. Creates the tracker row if the category has none yet.
 */
export async function setHaulStart(category: string, isoDate: string): Promise<void> {
  if (!(await shouldUseLocalWrites())) return remote.setHaulStart(category, isoDate);
  const key = category.toUpperCase();
  await ensureTrackerRow(key);
  await updateHaulStartDate(key, new Date(isoDate));
}

export async function upsertTracker(req: UpdateZakatTrackerRequest): Promise<void> {
  if (!(await shouldUseLocalWrites())) return remote.upsertTracker(req);
  const category = req.category.toUpperCase();
  const lastPaidDate = req.last_paid_date ?? null;
  const haulStart = lastPaidDate;

  const db = await getDb();
  await db.runAsync(
    `INSERT INTO zakat_tracker (user_id, category, last_paid_date, haul_start_date, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
     ON CONFLICT(category) DO UPDATE SET
       last_paid_date = COALESCE(excluded.last_paid_date, zakat_tracker.last_paid_date),
       haul_start_date = COALESCE(excluded.haul_start_date, zakat_tracker.haul_start_date),
       status = excluded.status,
       updated_at = CURRENT_TIMESTAMP`,
    null,
    category,
    lastPaidDate,
    haulStart,
    req.status,
  );
}
