import * as crud from "../../shared/crud";
import type { Row } from "../../shared/crud";
import { query } from "../../shared/db";
import { HttpError } from "../../shared/errors";
import { readString, round2 } from "../../shared/validate";
import type { Body } from "../../shared/validate";
import { listAllocations } from "../assets/assets.service";
import { getAllStatesWithFallback } from "../nisab/nisab.service";
import { ZAKAT_RATE, computeHaulStatus } from "./zakat.haul";
import { addHijriYear, formatHijri } from "./zakat.hijri";
import { zakatTrackerTable } from "./zakat.model";

// Ported from mobile/local/zakat-service.ts. Zakat is derived: every zakatable, owned allocation
// is grouped by category and weighed against nisab; the haul (zakat year) is tracked per
// category in zakat_tracker. All queries are scoped by userId.

const PPZ_STATE = "wp_kl_putrajaya_labuan";

/** The nisab to use, and where it came from (the device's NisabSource shape). */
export interface ResolvedNisab {
  nisabRM: number | null;
  source: Row;
}

/**
 * The user's own state's figure when there is one, else PPZ-MAIWP's, else "unavailable" - never
 * a computed number. The server has no GPS, so the client names its state in `X-State`.
 */
export async function resolveNisab(state: string | undefined): Promise<ResolvedNisab> {
  const rates = await getAllStatesWithFallback();
  if (state !== undefined) {
    for (const r of rates) {
      if (r.state !== state) continue;
      const source: Row = r.isScraped
        ? { kind: "state", state: r.state, sourceUrl: r.sourceUrl, asOf: r.asOf }
        : { kind: "ai_fallback", state: r.state, asOf: r.asOf };
      return { nisabRM: r.nisabRM, source };
    }
  }
  for (const r of rates) {
    if (r.state === PPZ_STATE) return { nisabRM: r.nisabRM, source: { kind: "ppz_fallback", sourceUrl: r.sourceUrl, asOf: r.asOf } };
  }
  return { nisabRM: null, source: { kind: "unavailable" } };
}

/** A stored date string as epoch ms, or -1 when absent or unreadable. */
function toMs(v: unknown): number {
  if (typeof v !== "string") return -1;
  const ms = new Date(v).getTime();
  return Number.isNaN(ms) ? -1 : ms;
}

function iso(ms: number): string {
  return new Date(ms).toISOString();
}

async function trackers(userId: string): Promise<Row[]> {
  return crud.list(zakatTrackerTable, userId);
}

async function setHaulStartMs(userId: string, category: string, ms: number): Promise<void> {
  await query("UPDATE zakat_tracker SET haul_start_date = ? WHERE user_id = ? AND category = ?", [iso(ms), userId, category]);
}

/** Creates an empty tracker row for a category if it has none, and returns it. */
async function ensureTracker(userId: string, category: string): Promise<Row> {
  await query("INSERT IGNORE INTO zakat_tracker (user_id, category, last_paid_date, haul_start_date, status) VALUES (?, ?, NULL, NULL, 'ACTIVE')", [userId, category]);
  for (const t of await trackers(userId)) if (t.category === category) return t;
  throw new HttpError(500, "tracker row missing");
}

interface CategoryTotal {
  value: number;
  platforms: Map<string, number>;
}

/**
 * One entry per zakatable category: what is held, whether nisab is reached, zakat due, a
 * per-platform split, and the haul status. Reading may start a haul (the first time a category
 * holds nisab its start date is stored); it never writes when nisab itself is unavailable.
 */
export async function getAllCategories(userId: string, state: string | undefined, nowMs: number): Promise<Row[]> {
  const categories = new Map<string, CategoryTotal>();
  for (const al of await listAllocations(userId)) {
    if (al.is_zakatable !== 1 || al.is_mine !== 1) continue;
    const category = al.category === null ? "CASH" : (al.category as string);
    let agg = categories.get(category);
    if (agg === undefined) {
      agg = { value: 0, platforms: new Map<string, number>() };
      categories.set(category, agg);
    }
    const platformRaw = al.account_platform;
    const platform = typeof platformRaw === "string" && platformRaw.trim() !== "" ? platformRaw : typeof al.account_name === "string" && al.account_name !== "" ? al.account_name : "Unspecified";
    const amount = al.amount as number;
    agg.value += amount;
    agg.platforms.set(platform, (agg.platforms.get(platform) ?? 0) + amount);
  }

  const stored = await trackers(userId);
  // No X-State header: fall back to the state stored per user (ui_settings.state_key,
  // synced from the phone's GPS detection), then PPZ inside resolveNisab.
  let effectiveState = state;
  if (effectiveState === undefined || effectiveState === "") {
    const rows = (await query("SELECT state_key FROM ui_settings WHERE user_id = ? LIMIT 1", [userId])) as Row[];
    const saved = rows.length > 0 ? rows[0].state_key : null;
    effectiveState = typeof saved === "string" && saved !== "" ? saved : undefined;
  }
  const resolved = await resolveNisab(effectiveState);
  const nisab = resolved.nisabRM;
  const out: Row[] = [];

  for (const [category, agg] of categories) {
    const value = round2(agg.value);
    // null (not false) when nisab is unavailable: an outage must never look like holdings dropped.
    const reached: boolean | null = nisab === null ? null : value >= nisab;
    const zakatDue = reached === true ? round2(value * ZAKAT_RATE) : 0;

    const breakdown: Row[] = [];
    for (const [platform, pv] of agg.platforms) {
      breakdown.push({ platform, value: round2(pv), zakat_due: reached === true && value > 0 ? round2((pv / value) * zakatDue) : 0 });
    }

    const dto: Row = {
      id: null, user_id: null, category, value, status: null, created_at: null, updated_at: null,
      is_tracked: true, haul_status: "UNKNOWN", nisab, nisab_source: resolved.source, nisab_reached: reached,
      last_paid_date: null, last_paid_date_hijri: null, haul_start_date: null,
      next_due_date: null, next_due_date_hijri: null, zakat_due: zakatDue, platform_breakdown: breakdown,
    };

    let tracker: Row | null = null;
    for (const t of stored) if (t.category === category) tracker = t;
    if (tracker === null && reached === true) tracker = await ensureTracker(userId, category);

    if (tracker !== null) {
      dto.id = tracker.id;
      dto.user_id = tracker.user_id;
      dto.status = tracker.status;
      dto.created_at = tracker.created_at;
      dto.updated_at = tracker.updated_at;

      const lastPaid = toMs(tracker.last_paid_date);
      dto.last_paid_date = tracker.last_paid_date;
      if (lastPaid >= 0) dto.last_paid_date_hijri = formatHijri(lastPaid);

      const haulStart = toMs(tracker.haul_start_date);
      dto.haul_start_date = tracker.haul_start_date;

      if (reached === null) {
        // Nisab unavailable: leave the stored cycle alone, only surface next_due as information.
        if (haulStart >= 0) {
          const due = addHijriYear(haulStart);
          dto.next_due_date = iso(due);
          dto.next_due_date_hijri = formatHijri(due);
        }
      } else {
        const r = computeHaulStatus(haulStart, lastPaid, reached, nowMs);
        dto.haul_status = r.status;
        dto.next_due_date = r.nextDueMs >= 0 ? iso(r.nextDueMs) : null;
        dto.haul_start_date = r.newHaulStartMs >= 0 ? iso(r.newHaulStartMs) : null;
        if (r.nextDueMs >= 0) dto.next_due_date_hijri = formatHijri(r.nextDueMs);
        if (haulStart < 0 && r.newHaulStartMs >= 0) await setHaulStartMs(userId, category, r.newHaulStartMs);
      }
    }
    out.push(dto);
  }
  return out;
}

/** Sets only a category's haul start (when the user first held nisab); creates its tracker if needed. */
export async function setHaulStart(userId: string, data: Body): Promise<Row> {
  const category = readString(data, "category");
  const date = readString(data, "date");
  if (category === undefined || category === null || category.trim() === "") throw new HttpError(400, "category is required");
  if (date === undefined || date === null) throw new HttpError(400, "date is required");
  const ms = toMs(date);
  if (ms < 0) throw new HttpError(400, "date must be a date");
  const key = category.toUpperCase();
  await ensureTracker(userId, key);
  await setHaulStartMs(userId, key, ms);
  return ensureTracker(userId, key);
}

/**
 * Records a payment for a category. The last-paid date also restarts the haul from that date
 * (a null date leaves both as they were).
 */
export async function upsertTracker(userId: string, data: Body): Promise<Row> {
  const category = readString(data, "category");
  if (category === undefined || category === null || category.trim() === "") throw new HttpError(400, "category is required");
  const status = readString(data, "status");
  if (status !== undefined && status !== null && status !== "ACTIVE" && status !== "INACTIVE") throw new HttpError(400, "status must be ACTIVE or INACTIVE");
  const paid = readString(data, "last_paid_date");
  if (paid !== undefined && paid !== null && toMs(paid) < 0) throw new HttpError(400, "last_paid_date must be a date");
  const key = category.toUpperCase();
  const paidValue: string | null = paid === undefined ? null : paid;
  await query(
    `INSERT INTO zakat_tracker (user_id, category, last_paid_date, haul_start_date, status) VALUES (?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE last_paid_date = COALESCE(VALUES(last_paid_date), last_paid_date),
       haul_start_date = COALESCE(VALUES(haul_start_date), haul_start_date), status = VALUES(status)`,
    [userId, key, paidValue, paidValue, status === undefined || status === null ? "ACTIVE" : status],
  );
  return ensureTracker(userId, key);
}
