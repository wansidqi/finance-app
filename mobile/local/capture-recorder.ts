import { INFLOW_TRANSACTION_TYPES, TransactionInterface } from "@/interface/transaction";
import { getLinkableAccounts, suggestAccount } from "./capture-account-service";
import { classifyCategory, guessCategory } from "./capture-classifier";
import type { ParsedCapture } from "./capture-parser";
import { getDb } from "./db";
import { isServerMode } from "./data-source";
import * as remote from "./remote/capture";
import { findPlannedTwin, markConfirmedByAlert } from "./payment-matching";
import { logCapture, markCaptureIgnored, markCaptureRecorded } from "./pending-transaction-service";
import { createTransaction, updateTransaction } from "./transaction-service";

/** Money out and the same amount in this close together is money moving between own accounts. */
const TRANSFER_WINDOW_MIN = 10;
/** The same payment alerted by two apps (bank + wallet) lands this close together. */
const DUPLICATE_WINDOW_MIN = 3;
/** Marks a captured payment recorded with no account (there was none to put it in), until it gets one. */
const AWAITING_ACCOUNT = "needs_account";

/**
 * Records a captured payment straight away, with nothing left for the user to
 * settle: a wrong guess is fixed by editing the transaction. Returns the
 * transaction it went into, or null if it added nothing (already captured, or
 * a second alert for the same payment).
 *
 * - Type: income or expense, from the alert's direction.
 * - Category: loans, zakat, dividends, hibah, refunds and salary by the
 *   alert's own words (capture-classifier.ts); otherwise what the user last
 *   chose for this merchant, else (expenses) a keyword guess.
 * - Account: the user's account for that bank or app (capture-account-service.ts),
 *   and its balance moves. An Android alert from an app they keep no
 *   account for (Grab, say) is not saved; an Apple Pay run is, with no account.
 * - Money out of one account and the same amount into another within minutes
 *   becomes one transfer between them, so it isn't counted as spending and
 *   income.
 * - The same payment alerted by a second app (bank + wallet) is recorded once.
 * - A payment already recorded by hand within a few days (Pay now on a
 *   commitment, a recorded repeat) is recorded once: the alert confirms it.
 *
 * Device-mode implementation. In Server mode the raw alert goes to
 * POST /api/capture/events instead (services/transaction-capture.ts) and the
 * server runs the same rules; this recorder is never called there.
 */
export async function recordCapture(source: string, parsed: ParsedCapture): Promise<TransactionInterface | null> {
  const logId = await logCapture(source, parsed);
  if (logId == null) return null;

  const line = (await suggestAccount(parsed.source_app, parsed.account_hint, parsed.source_label))?.allocation_id ?? null;
  // An Android alert is read and logged, but only becomes a transaction when it belongs to one of the
  // user's accounts: one from an app they keep no account for (or that merely mentions an amount) is
  // not saved. Apple Pay runs are the user's own taps, so they are kept even with no account.
  if (line == null && source !== "ios_shortcut") {
    await markCaptureIgnored(logId);
    return null;
  }

  const type = parsed.type;
  const description = parsed.merchant ?? parsed.source_label;

  const related = await nearbyCaptures(parsed);
  const isInflow = INFLOW_TRANSACTION_TYPES.includes(type);

  const duplicateOf = related.find(
    (t) =>
      INFLOW_TRANSACTION_TYPES.includes(t.type) === isInflow &&
      t.capture_app !== parsed.source_app &&
      t.minutes <= DUPLICATE_WINDOW_MIN,
  );
  if (duplicateOf) {
    await markCaptureRecorded(logId, duplicateOf.id);
    return null;
  }

  // Already recorded by hand (Pay now, a recorded repeat): the alert confirms it.
  const planned = await findPlannedTwin(type, parsed.amount, line, parsed.occurred_at);
  if (planned) {
    if (planned.type !== "transfer" && planned.allocation_id == null && line != null) {
      await updateTransaction(planned.id, { allocation_id: line });
    }
    await markConfirmedByAlert(planned.id, source, parsed.source_app, parsed.account_hint);
    await markCaptureRecorded(logId, planned.id);
    return null;
  }

  const otherSide = related.find(
    (t) =>
      INFLOW_TRANSACTION_TYPES.includes(t.type) !== isInflow &&
      t.allocation_id != null &&
      line != null &&
      t.allocation_id !== line,
  );
  if (otherSide) {
    const transfer = await updateTransaction(otherSide.id, {
      type: "transfer",
      category: null,
      allocation_id: isInflow ? otherSide.allocation_id : line,
      to_allocation_id: isInflow ? line : otherSide.allocation_id,
      // Named by where the money went ("Touch 'n Go eWallet"), as the out alert says.
      description: isInflow ? otherSide.description : description,
    });
    if (transfer) await markCaptureRecorded(logId, transfer.id);
    return transfer;
  }

  const category =
    classifyCategory(type, `${parsed.merchant ?? ""}\n${parsed.raw_text}`) ??
    (await categoryUsedBefore(type, parsed.merchant)) ??
    (type === "expense" ? guessCategory(parsed.merchant, parsed.raw_text) : null);

  const created = await createTransaction({
    type,
    amount: parsed.amount,
    occurred_at: parsed.occurred_at,
    description,
    category,
    allocation_id: line,
    capture_source: source,
    capture_app: parsed.source_app,
    capture_hint: parsed.account_hint,
  });
  await markCaptureRecorded(logId, created.id);
  return created;
}

/** The category the user last gave this type with this description, so their own choices win over guesses. */
async function categoryUsedBefore(type: "income" | "expense", merchant: string | null) {
  if (!merchant) return null;
  const db = await getDb();
  const row = await db.getFirstAsync<{ category: string }>(
    `SELECT category FROM transactions
     WHERE type = ? AND category IS NOT NULL AND LOWER(description) = LOWER(?)
     ORDER BY COALESCE(updated_at, created_at) DESC, id DESC LIMIT 1`,
    type,
    merchant,
  );
  return (row?.category ?? null) as TransactionInterface["category"];
}

/** Captured income/expenses (not transfers) of the same amount close in time to this one, nearest first. */
async function nearbyCaptures(parsed: ParsedCapture) {
  const db = await getDb();
  return db.getAllAsync<
    Pick<TransactionInterface, "id" | "type" | "capture_app" | "allocation_id" | "description"> & { minutes: number }
  >(
    `SELECT id, type, capture_app, allocation_id, description,
            ABS(julianday(occurred_at) - julianday(?)) * 1440 AS minutes
     FROM transactions
     WHERE capture_source IS NOT NULL AND type != 'transfer' AND ABS(amount - ?) < 0.005
       AND ABS(julianday(occurred_at) - julianday(?)) * 1440 <= ?
     ORDER BY minutes`,
    parsed.occurred_at,
    parsed.amount,
    parsed.occurred_at,
    TRANSFER_WINDOW_MIN,
  );
}

/**
 * Gives an account to captured payments still waiting for one: those recorded
 * before the user had any account, or under the old review flow (flagged
 * needs_account or possible_transfer, both saved with no account). Any edit by
 * the user clears the wait, so their own choice of no account is kept. One
 * whose app none of the accounts belongs to stops waiting with no account.
 * Returns how many were linked.
 */
export async function linkWaitingCaptures(): Promise<number> {
  if (isServerMode()) return remote.linkWaitingCaptures();
  const db = await getDb();
  const waiting = await db.getAllAsync<Pick<TransactionInterface, "id" | "capture_app" | "capture_hint">>(
    `SELECT id, capture_app, capture_hint FROM transactions
     WHERE attention IN (?, 'possible_transfer') AND allocation_id IS NULL AND type != 'transfer'
     ORDER BY occurred_at, id`,
    AWAITING_ACCOUNT,
  );
  if (waiting.length === 0 || (await getLinkableAccounts()).length === 0) return 0;
  let linked = 0;
  for (const t of waiting) {
    const match = await suggestAccount(t.capture_app, t.capture_hint, null);
    if (match) {
      await updateTransaction(t.id, { allocation_id: match.allocation_id });
      linked++;
    } else {
      // None of the accounts is this app's: it stays with no account, and stops waiting.
      await db.runAsync("UPDATE transactions SET attention = NULL WHERE id = ?", t.id);
    }
  }
  return linked;
}
