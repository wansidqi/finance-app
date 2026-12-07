import { INFLOW_TRANSACTION_TYPES, TransactionAttention, TransactionInterface } from "@/interface/transaction";
import { suggestAccount } from "./capture-account-service";
import { classifyCategory, guessCategory } from "./capture-classifier";
import type { ParsedCapture } from "./capture-parser";
import { getDb } from "./db";
import { logCapture, markCaptureRecorded } from "./pending-transaction-service";
import { createTransaction, updateTransaction } from "./transaction-service";

/** An opposite payment of the same amount this close is probably money moving between own accounts. */
const TRANSFER_WINDOW_MIN = 10;
/** The same payment alerted by two apps (bank + wallet) lands this close together. */
const DUPLICATE_WINDOW_MIN = 3;

const CREDIT_CARD = /\b(credit card|kad kredit)\b/i;

/**
 * Records a captured payment straight away as a transaction. Returns it, or
 * null if this payment was already captured.
 *
 * - Type: income or expense, from the alert's direction.
 * - Category: loans, zakat, dividends, hibah, refunds and salary by the
 *   alert's own words (capture-classifier.ts); otherwise what the user last
 *   chose for this merchant, else (expenses) a keyword guess.
 * - Account: linked, and its balance moved, only on a confident match
 *   (capture-account-service.ts). Otherwise it is recorded without one and
 *   flagged needs_account; no balance changes on a guess.
 * - Flags a probable transfer between own accounts or a duplicate alert, so
 *   reports don't count the same money twice without the user seeing it.
 */
export async function recordCapture(source: string, parsed: ParsedCapture): Promise<TransactionInterface | null> {
  const logId = await logCapture(source, parsed);
  if (logId == null) return null;

  const text = parsed.raw_text;
  const type = parsed.type;
  const category =
    classifyCategory(type, `${parsed.merchant ?? ""}\n${text}`) ??
    (await categoryUsedBefore(type, parsed.merchant)) ??
    (type === "expense" ? guessCategory(parsed.merchant, text) : null);

  const match = await suggestAccount(parsed.source_app, parsed.account_hint, parsed.source_label, {
    // A card name or a credit-card alert could be a credit card, which must not
    // come out of a savings account: only a rule the user taught links those.
    allowNameGuess: source !== "ios_shortcut" && !CREDIT_CARD.test(text),
  });

  const related = await nearbyCaptures(parsed);
  const isInflow = INFLOW_TRANSACTION_TYPES.includes(type);
  const transferPartner = related.find(
    (t) => INFLOW_TRANSACTION_TYPES.includes(t.type) !== isInflow && t.minutes <= TRANSFER_WINDOW_MIN,
  );
  const duplicateOf = related.find(
    (t) =>
      INFLOW_TRANSACTION_TYPES.includes(t.type) === isInflow &&
      t.capture_app !== parsed.source_app &&
      t.minutes <= DUPLICATE_WINDOW_MIN,
  );
  const attention: TransactionAttention | null = transferPartner
    ? "possible_transfer"
    : duplicateOf
      ? "possible_duplicate"
      : match
        ? null
        : "needs_account";

  const created = await createTransaction({
    type,
    amount: parsed.amount,
    occurred_at: parsed.occurred_at,
    description: parsed.merchant ?? parsed.source_label,
    category,
    allocation_id: match?.allocation_id ?? null,
    capture_source: source,
    capture_app: parsed.source_app,
    capture_hint: parsed.account_hint,
    attention,
  });
  if (transferPartner && transferPartner.attention !== "possible_transfer") {
    await updateTransaction(transferPartner.id, { attention: "possible_transfer" });
  }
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

/** Other captured transactions of the same amount close in time to this one. */
async function nearbyCaptures(parsed: ParsedCapture) {
  const db = await getDb();
  return db.getAllAsync<Pick<TransactionInterface, "id" | "type" | "capture_app" | "attention"> & { minutes: number }>(
    `SELECT id, type, capture_app, attention,
            ABS(julianday(occurred_at) - julianday(?)) * 1440 AS minutes
     FROM transactions
     WHERE capture_source IS NOT NULL AND ABS(amount - ?) < 0.005
       AND ABS(julianday(occurred_at) - julianday(?)) * 1440 <= ?
     ORDER BY minutes`,
    parsed.occurred_at,
    parsed.amount,
    parsed.occurred_at,
    TRANSFER_WINDOW_MIN,
  );
}
