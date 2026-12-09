import * as crud from "../../shared/crud";
import type { Row } from "../../shared/crud";
import { isoToDb } from "../../shared/crud";
import { query } from "../../shared/db";
import type { Q } from "../../shared/db";
import { transactionsTable } from "../transactions/transactions.model";
import { getLinkableAccounts } from "./capture.accounts";

// Ported from mobile/local/payment-matching.ts. One payment can reach the ledger twice: from its
// bank's alert, and by hand (Pay now on a commitment, or recording a due repeat). Each side
// looks for the other within MATCH_WINDOW_DAYS, so the payment is kept once.

export const MATCH_WINDOW_DAYS = 3;

async function assetsByLine(q: Q, userId: string): Promise<Map<number, number>> {
  const map = new Map<number, number>();
  for (const l of await getLinkableAccounts(userId, q)) map.set(l.allocation_id, l.asset_id);
  return map;
}

function assetOf(lines: Map<number, number>, line: number | null): number | null {
  if (line === null) return null;
  const a = lines.get(line);
  return a === undefined ? null : a;
}

async function nearby(q: Q, userId: string, amount: number, around: string, where: string): Promise<Row[]> {
  const at = isoToDb(around);
  const stamp = at === null ? around : at;
  return (await q(
    `SELECT id, type, allocation_id, to_allocation_id, capture_source, liability_id, recurring_id
     FROM transactions
     WHERE user_id = ? AND ABS(amount - ?) < 0.005 AND ABS(TIMESTAMPDIFF(SECOND, occurred_at, ?)) <= ? AND (${where})
     ORDER BY ABS(TIMESTAMPDIFF(SECOND, occurred_at, ?)), id`,
    [userId, amount, stamp, MATCH_WINDOW_DAYS * 86400, stamp],
  )) as Row[];
}

export interface PlannedPayment {
  type: string;
  amount: number;
  /** The account money leaves (expense, transfer) or arrives in (income). */
  asset: number | null;
  /** A transfer's To account. */
  toAsset: number | null;
  around: string;
}

/**
 * A payment captured from an alert that is this one being recorded by hand: same amount, within
 * a few days, money moving the same way through the same account (or an alert that found no
 * account). For a transfer, either of its two alerts counts. Ones already tied to a commitment
 * or repeat are left alone.
 */
export async function findCapturedTwin(q: Q, userId: string, planned: PlannedPayment): Promise<Row | null> {
  const lines = await assetsByLine(q, userId);
  const same = (line: number | null, asset: number | null) => line === null || asset === null || assetOf(lines, line) === asset;
  const rows = await nearby(q, userId, planned.amount, planned.around, "capture_source IS NOT NULL AND liability_id IS NULL AND recurring_id IS NULL");
  for (const t of rows) {
    const line = t.allocation_id as number | null;
    let ok: boolean;
    if (planned.type !== "transfer") ok = t.type === planned.type && same(line, planned.asset);
    else if (t.type === "transfer") ok = assetOf(lines, line) === planned.asset && assetOf(lines, t.to_allocation_id as number | null) === planned.toAsset;
    else if (t.type === "expense") ok = line !== null && assetOf(lines, line) === planned.asset;
    else ok = line !== null && assetOf(lines, line) === planned.toAsset;
    if (ok) return crud.getById(transactionsTable, userId, t.id as number, q);
  }
  return null;
}

/**
 * The other way round: a payment already recorded by hand (Pay now, a recorded repeat) that this
 * captured alert is about. Each hand-recorded income or expense takes one alert; a transfer takes
 * its out and in alerts.
 */
export async function findPlannedTwin(userId: string, type: string, amount: number, line: number | null, occurredAt: string): Promise<Row | null> {
  const lines = await assetsByLine(query, userId);
  const asset = assetOf(lines, line);
  const rows = await nearby(query, userId, amount, occurredAt, "(liability_id IS NOT NULL OR recurring_id IS NOT NULL) AND (type = 'transfer' OR capture_source IS NULL)");
  for (const t of rows) {
    let ok: boolean;
    if (t.type === "transfer") {
      if (asset === null) ok = false;
      else if (type === "expense") ok = assetOf(lines, t.allocation_id as number | null) === asset;
      else ok = assetOf(lines, t.to_allocation_id as number | null) === asset;
    } else if (t.type !== type) {
      ok = false;
    } else {
      ok = t.allocation_id === null || asset === null || assetOf(lines, t.allocation_id as number) === asset;
    }
    if (ok) return crud.getById(transactionsTable, userId, t.id as number);
  }
  return null;
}

/** Ties a transaction to the commitment or repeat it pays. */
export async function linkTransaction(q: Q, userId: string, id: number, link: { liability_id: number | null; recurring_id: number | null }): Promise<void> {
  if (link.liability_id !== null) await q("UPDATE transactions SET liability_id = ? WHERE id = ? AND user_id = ?", [link.liability_id, id, userId]);
  if (link.recurring_id !== null) await q("UPDATE transactions SET recurring_id = ? WHERE id = ? AND user_id = ?", [link.recurring_id, id, userId]);
}

/** Notes that an alert confirmed this hand-recorded payment, so it shows as captured and takes no second alert. */
export async function markConfirmedByAlert(userId: string, id: number, source: string, app: string | null, hint: string | null): Promise<void> {
  await query(
    `UPDATE transactions SET capture_source = COALESCE(capture_source, ?), capture_app = COALESCE(capture_app, ?),
            capture_hint = COALESCE(capture_hint, ?) WHERE id = ? AND user_id = ?`,
    [source, app, hint, id, userId],
  );
}
