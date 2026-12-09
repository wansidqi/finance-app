import * as crud from "../../shared/crud";
import type { Row } from "../../shared/crud";
import { query } from "../../shared/db";
import { isoToDb } from "../../shared/crud";
import type { ParsedCapture } from "./capture.parser";
import { pendingTransactionsTable } from "./capture.model";

// Ported from mobile/local/pending-transaction-service.ts. Every payment read from an alert gets a
// row here before it is recorded, so the same payment (a re-posted alert, a shortcut run twice)
// is never recorded twice: the fingerprint is unique per user.

/** Logs a parsed capture. Returns its id, or -1 when this payment was already captured. */
export async function logCapture(userId: string, source: string, parsed: ParsedCapture): Promise<number> {
  const occurred = isoToDb(parsed.occurred_at);
  const result = (await query(
    `INSERT IGNORE INTO pending_transactions
       (user_id, source, source_label, type, amount, merchant, occurred_at, raw_text, source_app, account_hint, fingerprint)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [userId, source, parsed.source_label, parsed.type, parsed.amount, parsed.merchant, occurred, parsed.raw_text, parsed.source_app, parsed.account_hint, parsed.fingerprint],
  )) as { affectedRows: number; insertId: number };
  return result.affectedRows > 0 ? result.insertId : -1;
}

export async function markCaptureRecorded(userId: string, id: number, transactionId: number): Promise<void> {
  await query("UPDATE pending_transactions SET status = 'accepted', transaction_id = ? WHERE id = ? AND user_id = ?", [transactionId, id, userId]);
}

/** Read but not turned into a transaction (no account of the user's). Kept only to block duplicates. */
export async function markCaptureIgnored(userId: string, id: number): Promise<void> {
  await query("UPDATE pending_transactions SET status = 'ignored' WHERE id = ? AND user_id = ?", [id, userId]);
}

/** Captures logged after the given id. */
export async function getCapturesAfter(userId: string, id: number): Promise<Row[]> {
  const rows = (await query("SELECT * FROM pending_transactions WHERE user_id = ? AND id > ? ORDER BY id", [userId, id])) as Row[];
  return rows.map((r) => crud.shape(pendingTransactionsTable, r));
}

export async function getLastCaptureId(userId: string): Promise<number> {
  const rows = (await query("SELECT MAX(id) AS id FROM pending_transactions WHERE user_id = ?", [userId])) as Row[];
  return rows.length > 0 && rows[0].id !== null ? Number(rows[0].id) : 0;
}

/**
 * Log rows only exist to block duplicates; after 90 days the alert that produced them is long
 * gone. Unrecorded ones are kept so a failed recording can be retried. Returns how many went.
 */
export async function pruneCaptureLog(userId: string): Promise<number> {
  const r = (await query("DELETE FROM pending_transactions WHERE user_id = ? AND status != 'pending' AND created_at < (CURRENT_TIMESTAMP(3) - INTERVAL 90 DAY)", [userId])) as { affectedRows: number };
  return r.affectedRows;
}
