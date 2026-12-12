import type { Row } from "../../shared/crud";
import { isoToDb } from "../../shared/crud";
import { decryptText } from "../../shared/crypto-box";
import { query, transaction } from "../../shared/db";
import { createWithin, getById, update } from "../transactions/transactions.service";
import { getLinkableAccounts, suggestAccount } from "./capture.accounts";
import { classifyCategory, guessCategory } from "./capture.classifier";
import { logCapture, markCaptureIgnored, markCaptureRecorded } from "./capture.log";
import { findPlannedTwin, markConfirmedByAlert } from "./capture.matching";
import type { ParsedCapture } from "./capture.parser";

// Ported from mobile/local/capture-recorder.ts.

/** Money out and the same amount in this close together is money moving between own accounts. */
const TRANSFER_WINDOW_MIN = 10;
/** The same payment alerted by two apps (bank + wallet) lands this close together. */
const DUPLICATE_WINDOW_MIN = 3;
/** Marks a captured payment recorded with no account, until it gets one. */
const AWAITING_ACCOUNT = "needs_account";

function isInflow(type: string): boolean {
  return type === "income";
}

/** Captured income/expenses (not transfers) of the same amount close in time to this one, nearest first. */
async function nearbyCaptures(userId: string, parsed: ParsedCapture): Promise<Row[]> {
  const at = isoToDb(parsed.occurred_at);
  const stamp = at === null ? parsed.occurred_at : at;
  const rows = (await query(
    `SELECT id, type, capture_app, allocation_id, description, ABS(TIMESTAMPDIFF(SECOND, occurred_at, ?)) / 60 AS minutes
     FROM transactions
     WHERE user_id = ? AND capture_source IS NOT NULL AND type != 'transfer' AND ABS(amount - ?) < 0.005
       AND ABS(TIMESTAMPDIFF(SECOND, occurred_at, ?)) <= ?
     ORDER BY minutes`,
    [stamp, userId, parsed.amount, stamp, TRANSFER_WINDOW_MIN * 60],
  )) as Row[];
  // description may be sealed at rest (transactions.encryptedColumns); unseal it
  // here so the transfer naming below passes plaintext to the crud write path.
  return rows.map((r) => ({ ...r, description: typeof r.description === "string" ? decryptText(r.description) : r.description, minutes: Number(r.minutes) }));
}

/** The category the user last gave this type with this description, so their own choices win over guesses. */
async function categoryUsedBefore(userId: string, type: string, merchant: string | null): Promise<string | null> {
  if (merchant === null) return null;
  // description may be sealed at rest, so the old LOWER(description) = ? filter
  // cannot run in SQL: scan newest-first and compare after unsealing instead.
  // (Capture recording is infrequent; the decrypt scan is the price of the seal.)
  const rows = (await query(
    `SELECT category, description FROM transactions
     WHERE user_id = ? AND type = ? AND category IS NOT NULL ORDER BY COALESCE(updated_at, created_at) DESC, id DESC`,
    [userId, type],
  )) as Row[];
  const wanted = merchant.toLowerCase();
  for (const r of rows) {
    const description = typeof r.description === "string" ? decryptText(r.description) : null;
    if (description !== null && description.toLowerCase() === wanted) return r.category as string;
  }
  return null;
}

/**
 * Records a captured payment straight away, with nothing left for the user to settle: a wrong
 * guess is fixed by editing the transaction. Returns the transaction it went into, or null if it
 * added nothing (already captured, a second alert for the same payment, or not the user's).
 *
 * - Type from the alert's direction; category from its own words (loan, zakat, dividend, hibah,
 *   refund, salary), else what the user last chose for this merchant, else (expenses) a keyword guess.
 * - Account: the user's account for that bank or app; its balance moves. An Android alert from an
 *   app they keep no account for is not saved; an Apple Pay run is, with no account.
 * - Money out of one account and the same amount into another within minutes becomes one
 *   transfer, so it isn't counted as spending and income.
 * - The same payment alerted by a second app is recorded once.
 * - A payment already recorded by hand (Pay now, a recorded repeat) is recorded once: the alert
 *   confirms it.
 */
export async function recordCapture(userId: string, source: string, parsed: ParsedCapture): Promise<Row | null> {
  const logId = await logCapture(userId, source, parsed);
  if (logId < 0) return null;

  const match = await suggestAccount(userId, parsed.source_app, parsed.account_hint, parsed.source_label);
  const line: number | null = match === null ? null : match.allocation_id;
  if (line === null && source !== "ios_shortcut") {
    await markCaptureIgnored(userId, logId);
    return null;
  }

  const type = parsed.type;
  const description = parsed.merchant !== null ? parsed.merchant : parsed.source_label;
  const related = await nearbyCaptures(userId, parsed);
  const inflow = isInflow(type);

  for (const t of related) {
    if (isInflow(t.type as string) === inflow && t.capture_app !== parsed.source_app && (t.minutes as number) <= DUPLICATE_WINDOW_MIN) {
      await markCaptureRecorded(userId, logId, t.id as number);
      return null;
    }
  }

  const planned = await findPlannedTwin(userId, type, parsed.amount, line, parsed.occurred_at);
  if (planned !== null) {
    if (planned.type !== "transfer" && planned.allocation_id === null && line !== null) {
      await update(userId, planned.id as number, { allocation_id: line });
    }
    await markConfirmedByAlert(userId, planned.id as number, source, parsed.source_app, parsed.account_hint);
    await markCaptureRecorded(userId, logId, planned.id as number);
    return null;
  }

  for (const t of related) {
    if (isInflow(t.type as string) !== inflow && t.allocation_id !== null && line !== null && t.allocation_id !== line) {
      const transfer = await update(userId, t.id as number, {
        type: "transfer",
        category: null,
        allocation_id: inflow ? t.allocation_id : line,
        to_allocation_id: inflow ? line : t.allocation_id,
        // Named by where the money went, as the out alert says.
        description: inflow ? t.description : description,
      });
      if (transfer !== null) await markCaptureRecorded(userId, logId, transfer.id as number);
      return transfer;
    }
  }

  let category = classifyCategory(type, (parsed.merchant === null ? "" : parsed.merchant) + "\n" + parsed.raw_text);
  if (category === null) category = await categoryUsedBefore(userId, type, parsed.merchant);
  if (category === null && type === "expense") category = guessCategory(parsed.merchant, parsed.raw_text);

  const newId = (await transaction(async (q) =>
    createWithin(q, userId, {
      type,
      amount: parsed.amount,
      occurred_at: parsed.occurred_at,
      description,
      category,
      allocation_id: line,
    }, null, null, { capture_source: source, capture_app: parsed.source_app, capture_hint: parsed.account_hint }),
  )) as number;
  await markCaptureRecorded(userId, logId, newId);
  return getById(userId, newId);
}

/**
 * Gives an account to captured payments still waiting for one: recorded before the user had any
 * account, or under the old review flow (needs_account / possible_transfer). Any edit by the user
 * clears the wait, so their own choice of no account is kept. One whose app none of the accounts
 * belongs to stops waiting with no account. Returns how many were linked.
 */
export async function linkWaitingCaptures(userId: string): Promise<number> {
  const waiting = (await query(
    `SELECT id, capture_app, capture_hint FROM transactions
     WHERE user_id = ? AND attention IN (?, 'possible_transfer') AND allocation_id IS NULL AND type != 'transfer'
     ORDER BY occurred_at, id`,
    [userId, AWAITING_ACCOUNT],
  )) as Row[];
  if (waiting.length === 0 || (await getLinkableAccounts(userId)).length === 0) return 0;
  let linked = 0;
  for (const t of waiting) {
    const match = await suggestAccount(userId, t.capture_app as string | null, t.capture_hint as string | null, null);
    if (match !== null) {
      await update(userId, t.id as number, { allocation_id: match.allocation_id });
      linked++;
    } else {
      // None of the accounts is this app's: it stays with no account, and stops waiting.
      await query("UPDATE transactions SET attention = NULL WHERE id = ? AND user_id = ?", [t.id, userId]);
    }
  }
  return linked;
}
