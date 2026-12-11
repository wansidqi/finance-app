import * as remote from "./remote/liabilities";
import type { TransactionInterface } from "@/interface/transaction";
import { canUnsettle } from "./liability-settlement";

/**
 * Counts an expense toward a commitment or debt, by the user's choice: the
 * expense is tied to it and its balance goes down (a debt paid off closes).
 * For a payment that was entered or captured without Pay now. The category
 * and description it overwrites are kept so unlinking can restore them.
 */
export async function applyLiabilityMatch(transactionId: number, liabilityId: number): Promise<TransactionInterface> {
  return remote.applyLiabilityMatch(transactionId, liabilityId);
}

/** Whether a link can be reversed exactly: payments logged before it was tracked cannot. */
export const canUndoLiabilityMatch = canUnsettle;

/** Reverses a link: the balance comes back and the expense is as it was before. */
export async function undoLiabilityMatch(transactionId: number): Promise<TransactionInterface> {
  return remote.undoLiabilityMatch(transactionId);
}
