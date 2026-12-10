import * as crud from "../../shared/crud";
import type { Row } from "../../shared/crud";
import { query, transaction } from "../../shared/db";
import { HttpError } from "../../shared/errors";
import { linkTransaction } from "../capture/capture.matching";
import { transactionsTable } from "../transactions/transactions.model";
import { getById, updateWithin } from "../transactions/transactions.service";
import { loadLiability } from "./liabilities.core";
import { paymentFor, settleLiability, unsettleLiability } from "./liabilities.settlement";

// Ported from mobile/local/liability-matching.ts. Counts an expense toward a commitment or debt
// by the user's choice (one entered or captured without Pay now); undo reverses it exactly.

/** Ties the expense to the commitment and pays its balance down (a debt paid off closes). */
export async function applyLiabilityMatch(userId: string, transactionId: number, liabilityId: number): Promise<Row | null> {
  await transaction(async (q) => {
    const txn = await crud.getById(transactionsTable, userId, transactionId, q, true);
    if (txn === null) throw new HttpError(404, "transaction not found");
    const liability = await loadLiability(q, userId, liabilityId);
    if (liability === null) throw new HttpError(404, "commitment not found");
    if (txn.type !== "expense") throw new HttpError(400, "only an expense can pay a commitment");
    if (txn.liability_id !== null) throw new HttpError(409, "already counted toward a commitment");
    const isDebt = String(liability.category).toLowerCase() !== "commitment";
    const name = liability.name as string;
    // What the link overwrites is kept so unlinking can restore it.
    const previous = JSON.stringify({ category: txn.category, description: txn.description });
    await updateWithin(q, userId, transactionId, { category: isDebt ? "debt" : "bills", description: name !== "" ? name : txn.description });
    await linkTransaction(q, userId, transactionId, { liability_id: liabilityId, recurring_id: null });
    await settleLiability(q, userId, liability, txn.amount as number, txn.occurred_at as string, transactionId, undefined, previous);
  });
  return getById(userId, transactionId);
}

/** Whether a link can be reversed exactly: payments logged before it was tracked cannot. */
export async function canUndoLiabilityMatch(userId: string, transactionId: number): Promise<boolean> {
  return (await paymentFor(query, userId, transactionId)) !== null;
}

/** can_undo plus the category and description the link overwrote (null when it cannot be undone). */
export async function liabilityMatchState(userId: string, transactionId: number): Promise<Row> {
  const row = await paymentFor(query, userId, transactionId);
  const kept = row === null ? null : row.previous_fields;
  return { can_undo: row !== null, previous_fields: typeof kept === "string" && kept !== "" ? kept : null };
}

/** Reverses a link: the balance comes back and the expense is as it was before. */
export async function undoLiabilityMatch(userId: string, transactionId: number): Promise<Row | null> {
  await transaction(async (q) => {
    // The transaction is the lock: a second undo waits, then finds the payment already taken back.
    await crud.getById(transactionsTable, userId, transactionId, q, true);
    const row = await paymentFor(q, userId, transactionId);
    if (row === null) throw new HttpError(409, "this payment was logged before it could be undone");
    const kept = row.previous_fields;
    await unsettleLiability(q, userId, transactionId);
    await q("UPDATE transactions SET liability_id = NULL WHERE id = ? AND user_id = ?", [transactionId, userId]);
    if (typeof kept === "string" && kept !== "") {
      const previous = JSON.parse(kept) as Row;
      await updateWithin(q, userId, transactionId, { category: previous.category, description: previous.description });
    }
  });
  return getById(userId, transactionId);
}
