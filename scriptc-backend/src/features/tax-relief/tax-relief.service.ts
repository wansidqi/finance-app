import * as crud from "../../shared/crud";
import type { Row } from "../../shared/crud";
import { query } from "../../shared/db";
import { HttpError } from "../../shared/errors";
import { readNumber, round2 } from "../../shared/validate";
import type { Body } from "../../shared/validate";
import { transactionsTable } from "../transactions/transactions.model";
import { DEFAULT_CAPS, TAX_RELIEF_CATEGORIES, TAX_RELIEF_LABELS, categoryIndex } from "./tax-relief.categories";
import { parseReliefAmounts } from "./tax-relief.parser";

// Ported from mobile/local/tax-relief-service.ts and lhdn-relief-sync-service.ts.
// All queries are scoped by userId. The year comes in the URL (the router has no query string).

export const LHDN_RELIEF_PAGE_URL = "https://www.hasil.gov.my/en/individu/pelepasan-cukai/";
/** LHDN revises reliefs about once a Budget; a quarterly check that finds nothing is normal. */
export const SYNC_CHECK_INTERVAL_DAYS = 90;
const FETCH_TIMEOUT_MS = 8000;

export function parseYear(v: string): number {
  const n = Number(v);
  if (!Number.isInteger(n) || n < 2000 || n > 2100) throw new HttpError(400, "year must be a 4-digit assessment year");
  return n;
}

function checkKey(key: string): void {
  if (categoryIndex(key) < 0) throw new HttpError(400, "unknown relief category: " + key);
}

/** Every category has a cap row for `year`: defaults are seeded once, after which an edited cap is never overwritten. */
async function seedDefaultCaps(userId: string, year: number): Promise<void> {
  for (let i = 0; i < TAX_RELIEF_CATEGORIES.length; i++) {
    await query("INSERT IGNORE INTO tax_relief_caps (user_id, assessment_year, category_key, cap_amount) VALUES (?, ?, ?, ?)", [userId, year, TAX_RELIEF_CATEGORIES[i], DEFAULT_CAPS[i]]);
  }
}

export async function getCapsForYear(userId: string, year: number): Promise<Row[]> {
  await seedDefaultCaps(userId, year);
  const rows = (await query("SELECT category_key, cap_amount FROM tax_relief_caps WHERE user_id = ? AND assessment_year = ?", [userId, year])) as Row[];
  const out: Row[] = [];
  for (const key of TAX_RELIEF_CATEGORIES) {
    for (const r of rows) if (r.category_key === key) out.push({ assessment_year: year, category_key: key, cap_amount: Number(r.cap_amount) });
  }
  return out;
}

async function setCap(userId: string, year: number, key: string, cap: number): Promise<void> {
  await query(
    "INSERT INTO tax_relief_caps (user_id, assessment_year, category_key, cap_amount) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE cap_amount = VALUES(cap_amount)",
    [userId, year, key, cap],
  );
}

export async function updateCap(userId: string, year: number, key: string, data: Body): Promise<Row[]> {
  checkKey(key);
  const cap = readNumber(data, "cap_amount");
  if (cap === undefined || cap === null) throw new HttpError(400, "cap_amount is required");
  if (cap < 0) throw new HttpError(400, "cap_amount can't be negative");
  await setCap(userId, year, key, cap);
  return getCapsForYear(userId, year);
}

/** Per category: claimed (sum of tagged transactions), cap, remaining and whether it is over the cap. */
export async function getReliefSummary(userId: string, year: number): Promise<Row[]> {
  const caps = await getCapsForYear(userId, year);
  const claimedRows = (await query(
    "SELECT tax_relief_category AS k, SUM(amount) AS claimed FROM transactions WHERE user_id = ? AND assessment_year = ? AND tax_relief_category IS NOT NULL GROUP BY tax_relief_category",
    [userId, year],
  )) as Row[];
  const out: Row[] = [];
  for (let i = 0; i < TAX_RELIEF_CATEGORIES.length; i++) {
    const key = TAX_RELIEF_CATEGORIES[i];
    let claimed = 0;
    for (const r of claimedRows) if (r.k === key) claimed = round2(Number(r.claimed));
    let cap = DEFAULT_CAPS[i];
    for (const c of caps) if (c.category_key === key) cap = c.cap_amount as number;
    out.push({ category_key: key, label: TAX_RELIEF_LABELS[i], claimed, cap, remaining: Math.max(cap - claimed, 0), over_cap: claimed > cap });
  }
  return out;
}

/** Relief-tagged transactions for the year (evidence export), grouped by category, newest first within each. */
export async function getReliefTransactions(userId: string, year: number): Promise<Row[]> {
  const rows = (await query(
    `SELECT t.id, t.occurred_at, t.description, t.note, t.amount, t.tax_relief_category,
       (SELECT COUNT(*) FROM receipt_attachments r WHERE r.user_id = t.user_id AND r.transaction_id = t.id) AS receipt_count
     FROM transactions t WHERE t.user_id = ? AND t.assessment_year = ? AND t.tax_relief_category IS NOT NULL
     ORDER BY t.tax_relief_category, t.occurred_at DESC`,
    [userId, year],
  )) as Row[];
  return rows.map((r) => {
    crud.shape(transactionsTable, r);
    const key = r.tax_relief_category as string;
    const i = categoryIndex(key);
    return {
      id: r.id, occurred_at: r.occurred_at, description: r.description, note: r.note, amount: Number(r.amount),
      category_key: key, category_label: i >= 0 ? TAX_RELIEF_LABELS[i] : key, receipt_count: Number(r.receipt_count),
    };
  });
}

// ------------------------------------------------------------------- LHDN sync

function readJsonList(v: unknown): Row[] {
  if (typeof v !== "string" || v === "") return [];
  return JSON.parse(v) as Row[];
}

function readKeyList(v: unknown): string[] {
  if (typeof v !== "string" || v === "") return [];
  return JSON.parse(v) as string[];
}

/** What the last check found. A failed check leaves diffs / unmatched alone so a blip never looks like "all matched". */
export async function getSyncState(userId: string): Promise<Row> {
  const rows = (await query("SELECT last_checked_at, pending_diffs, last_unmatched, last_error FROM lhdn_sync_state WHERE user_id = ?", [userId])) as Row[];
  const row: Row = rows.length > 0 ? rows[0] : {};
  const last = typeof row.last_checked_at === "string" ? row.last_checked_at : null;
  let due = true;
  if (last !== null) {
    const ms = new Date(last).getTime();
    due = Number.isNaN(ms) || (Date.now() - ms) / 86400000 >= SYNC_CHECK_INTERVAL_DAYS;
  }
  return {
    last_checked_at: last,
    pending_diffs: readJsonList(row.pending_diffs),
    unmatched: readKeyList(row.last_unmatched),
    last_error: typeof row.last_error === "string" ? row.last_error : null,
    due,
  };
}

/** Diffs a parsed page against this year's stored caps. Never writes caps. */
export async function diffAgainstCaps(userId: string, year: number, html: string): Promise<{ diffs: Row[]; unmatched: string[] }> {
  const scraped = parseReliefAmounts(html);
  const caps = await getCapsForYear(userId, year);
  const diffs: Row[] = [];
  const unmatched: string[] = [];
  for (let i = 0; i < TAX_RELIEF_CATEGORIES.length; i++) {
    const key = TAX_RELIEF_CATEGORIES[i];
    if (scraped[i] < 0) {
      unmatched.push(key);
      continue;
    }
    let current = 0;
    for (const c of caps) if (c.category_key === key) current = c.cap_amount as number;
    if (scraped[i] !== current) diffs.push({ category_key: key, current_cap: current, scraped_amount: scraped[i] });
  }
  return { diffs, unmatched };
}

async function fetchReliefPage(): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const resp = await fetch(LHDN_RELIEF_PAGE_URL, { signal: controller.signal });
    if (!resp.ok) throw new Error("LHDN relief page request failed with status " + resp.status);
    return await resp.text();
  } finally {
    clearTimeout(timer);
  }
}

/** Records a check's outcome from page HTML (split out so it can be tested without the network). */
export async function recordCheck(userId: string, year: number, html: string): Promise<Row> {
  const { diffs, unmatched } = await diffAgainstCaps(userId, year, html);
  const checkedAt = new Date().toISOString();
  await query(
    `INSERT INTO lhdn_sync_state (user_id, last_checked_at, pending_diffs, last_unmatched, last_error) VALUES (?, ?, ?, ?, NULL)
     ON DUPLICATE KEY UPDATE last_checked_at = VALUES(last_checked_at), pending_diffs = VALUES(pending_diffs), last_unmatched = VALUES(last_unmatched), last_error = NULL`,
    [userId, checkedAt, JSON.stringify(diffs), JSON.stringify(unmatched)],
  );
  return { checked_at: checkedAt, diffs, unmatched };
}

/** Live check against hasil.gov.my. A failure is recorded (not thrown) and leaves earlier results untouched. */
export async function runAndRecordSyncCheck(userId: string, year: number): Promise<Row> {
  await seedDefaultCaps(userId, year);
  let html: string;
  try {
    html = await fetchReliefPage();
  } catch (err: unknown) {
    const checkedAt = new Date().toISOString();
    const message = err instanceof Error ? err.message : "Unknown error";
    await query(
      `INSERT INTO lhdn_sync_state (user_id, last_checked_at, last_error) VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE last_checked_at = VALUES(last_checked_at), last_error = VALUES(last_error)`,
      [userId, checkedAt, message],
    );
    return { checked_at: checkedAt, diffs: [], unmatched: [] };
  }
  return recordCheck(userId, year, html);
}

/** Like a check, but keeps nothing: no state row written. A failed fetch is a 502. */
export async function previewSyncCheck(userId: string, year: number): Promise<Row> {
  let html: string;
  try {
    html = await fetchReliefPage();
  } catch (err: unknown) {
    throw new HttpError(502, err instanceof Error ? err.message : "Could not fetch the LHDN relief page");
  }
  const { diffs, unmatched } = await diffAgainstCaps(userId, year, html);
  return { checked_at: new Date().toISOString(), diffs, unmatched };
}

/** Applies a chosen subset of the pending diffs as the new caps, then drops them from the pending list. */
export async function applySyncDiffs(userId: string, year: number, data: Body): Promise<Row> {
  const raw = data.category_keys;
  if (!Array.isArray(raw)) throw new HttpError(400, "category_keys must be a list");
  const chosen: string[] = [];
  for (const k of raw) {
    if (typeof k !== "string") throw new HttpError(400, "category_keys must be strings");
    checkKey(k);
    chosen.push(k);
  }
  const pending = (await getSyncState(userId)).pending_diffs as Row[];
  const remaining: Row[] = [];
  for (const d of pending) {
    if (chosen.includes(d.category_key as string)) await setCap(userId, year, d.category_key as string, d.scraped_amount as number);
    else remaining.push(d);
  }
  await query("UPDATE lhdn_sync_state SET pending_diffs = ? WHERE user_id = ?", [JSON.stringify(remaining), userId]);
  return getSyncState(userId);
}

export async function dismissPendingDiffs(userId: string): Promise<Row> {
  await query("UPDATE lhdn_sync_state SET pending_diffs = ? WHERE user_id = ?", ["[]", userId]);
  return getSyncState(userId);
}

