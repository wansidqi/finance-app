import type { ParsedCapture } from "./capture-parser";
import { getDb } from "./db";
import { isServerMode } from "./data-source";
import * as remote from "./remote/capture";

/**
 * The capture log. Every payment read from an alert or the Apple Pay shortcut
 * gets a row here before it is recorded as a transaction, so the same payment
 * (a re-posted alert, a shortcut run twice) is never recorded twice: the
 * fingerprint is unique. The table keeps its original name
 * (pending_transactions) from when captures waited for review.
 *
 * Server mode: the server keeps this log (its recordCapture writes it) and the
 * read/prune functions below dispatch to it. logCapture/mark* have no server
 * endpoints — they are internal to the device-mode recorder only.
 */
export interface CaptureLogEntry {
  id: number;
  source: string;
  source_label: string | null;
  type: "income" | "expense";
  amount: number;
  merchant: string | null;
  occurred_at: string;
  raw_text: string | null;
  source_app: string | null;
  account_hint: string | null;
  /** 'pending' until recorded, then 'accepted'. */
  status: string;
  transaction_id: number | null;
  created_at: string;
}

/** Logs a parsed capture. Returns its id, or null when this payment was already captured. */
export async function logCapture(source: string, parsed: ParsedCapture): Promise<number | null> {
  const db = await getDb();
  const result = await db.runAsync(
    `INSERT OR IGNORE INTO pending_transactions
       (source, source_label, type, amount, merchant, occurred_at, raw_text, source_app, account_hint, fingerprint)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    source,
    parsed.source_label,
    parsed.type,
    parsed.amount,
    parsed.merchant,
    parsed.occurred_at,
    parsed.raw_text,
    parsed.source_app,
    parsed.account_hint,
    parsed.fingerprint,
  );
  return result.changes > 0 ? result.lastInsertRowId : null;
}

export async function markCaptureRecorded(id: number, transactionId: number): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    "UPDATE pending_transactions SET status = 'accepted', transaction_id = ? WHERE id = ?",
    transactionId,
    id,
  );
}

/** A capture that was read but not turned into a transaction (no account of the user's). Kept only to block duplicates. */
export async function markCaptureIgnored(id: number): Promise<void> {
  const db = await getDb();
  await db.runAsync("UPDATE pending_transactions SET status = 'ignored' WHERE id = ?", id);
}

/** Captures logged after the given id (dev capture test). */
export async function getCapturesAfter(id: number): Promise<CaptureLogEntry[]> {
  if (isServerMode()) return remote.getCapturesAfter(id);
  const db = await getDb();
  return db.getAllAsync<CaptureLogEntry>("SELECT * FROM pending_transactions WHERE id > ? ORDER BY id", id);
}

export async function getLastCaptureId(): Promise<number> {
  if (isServerMode()) return remote.getLastCaptureId();
  const db = await getDb();
  const row = await db.getFirstAsync<{ id: number | null }>("SELECT MAX(id) AS id FROM pending_transactions");
  return row?.id ?? 0;
}

/**
 * Log rows only exist to block duplicates; after 90 days the alert that
 * produced them is long gone, so they can go. Unrecorded ones are kept so a
 * failed recording can be retried.
 */
export async function pruneCaptureLog(): Promise<void> {
  if (isServerMode()) return remote.pruneCaptureLog();
  const db = await getDb();
  await db.runAsync(
    `DELETE FROM pending_transactions
     WHERE status != 'pending' AND created_at < strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-90 days')`,
  );
}
