import { shouldUseLocalWrites } from "./data-source";
import * as remote from "./remote/liabilities";
import type { TransactionInterface } from "@/interface/transaction";
import { getDb } from "./db";
import { getLiabilityById } from "./liability-service";
import { canUnsettle, previousFieldsOf, settleLiability, unsettleLiability } from "./liability-settlement";
import { linkTransaction } from "./payment-matching";
import { getTransactionById, updateTransaction } from "./transaction-service";

/**
 * Counts an expense toward a commitment or debt, by the user's choice: the
 * expense is tied to it and its balance goes down (a debt paid off closes).
 * For a payment that was entered or captured without Pay now. The category
 * and description it overwrites are kept so unlinking can restore them.
 */
export async function applyLiabilityMatch(transactionId: number, liabilityId: number): Promise<TransactionInterface> {
  if (!(await shouldUseLocalWrites())) return remote.applyLiabilityMatch(transactionId, liabilityId);
  const txn = await getTransactionById(transactionId);
  const liability = await getLiabilityById(liabilityId);
  if (!txn) throw new Error("transaction not found");
  if (!liability) throw new Error("commitment not found");
  if (txn.type !== "expense") throw new Error("only an expense can pay a commitment");
  if (txn.liability_id != null) throw new Error("already counted toward a commitment");

  const isDebt = String(liability.category).toLowerCase() !== "commitment";
  await updateTransaction(txn.id, { category: isDebt ? "debt" : "bills", description: liability.name || txn.description });
  await linkTransaction(txn.id, { liability_id: liabilityId });
  await settleLiability(liability, txn.amount, txn.occurred_at, txn.id, undefined, {
    category: txn.category ?? null,
    description: txn.description ?? null,
  });
  return (await getTransactionById(txn.id))!;
}

/** Whether a link can be reversed exactly: payments logged before it was tracked cannot. */
export const canUndoLiabilityMatch = canUnsettle;

/** Reverses a link: the balance comes back and the expense is as it was before. */
export async function undoLiabilityMatch(transactionId: number): Promise<TransactionInterface> {
  if (!(await shouldUseLocalWrites())) return remote.undoLiabilityMatch(transactionId);
  if (!(await canUnsettle(transactionId))) throw new Error("this payment was logged before it could be undone");
  const previous = await previousFieldsOf(transactionId);
  await unsettleLiability(transactionId);
  await (await getDb()).runAsync("UPDATE transactions SET liability_id = NULL WHERE id = ?", transactionId);
  if (previous) await updateTransaction(transactionId, { category: previous.category, description: previous.description });
  const txn = await getTransactionById(transactionId);
  if (!txn) throw new Error("transaction not found");
  return txn;
}
