import { isServerMode } from "./data-source";
import * as remote from "./remote/liabilities";
import type { TransactionInterface } from "@/interface/transaction";
import { getLinkableAccounts, paymentLine } from "./capture-account-service";
import { getLiabilityById } from "./liability-service";
import { settleLiability } from "./liability-settlement";
import { findCapturedTwin, linkTransaction } from "./payment-matching";
import { createTransaction, getTransactionById, updateTransaction } from "./transaction-service";

/**
 * Pay now: records the payment as an expense out of the chosen account (its
 * default line), so the account's balance and Activity show it, and remembers
 * that account for next time. A debt's remaining balance goes down too, and a
 * debt paid off is closed. If the bank's alert for this payment was already
 * captured, that transaction becomes the payment instead of a second one.
 */
export async function payLiability(
  liabilityId: number,
  payment: { amount: number; assetId: number | null; paidAt?: string },
): Promise<TransactionInterface> {
  if (isServerMode()) return remote.payLiability(liabilityId, payment);
  const liability = await getLiabilityById(liabilityId);
  if (!liability) throw new Error("commitment not found");
  if (!(payment.amount > 0)) throw new Error("amount must be greater than zero");

  const paidAt = payment.paidAt ?? new Date().toISOString();
  const line = payment.assetId != null ? (paymentLine(await getLinkableAccounts(), payment.assetId)?.allocation_id ?? null) : null;
  // Stored as "commitment", "Commitment" or "COMMITMENT" depending on where it was created.
  const isDebt = String(liability.category).toLowerCase() !== "commitment";
  const category = isDebt ? "debt" : "bills";
  const description = liability.name || (isDebt ? "Debt payment" : "Commitment");

  const twin = await findCapturedTwin({ type: "expense", amount: payment.amount, asset: payment.assetId, around: paidAt });
  let txn: TransactionInterface | null;
  if (twin) {
    txn = await updateTransaction(twin.id, { category, description, allocation_id: line ?? twin.allocation_id });
    await linkTransaction(twin.id, { liability_id: liabilityId });
  } else {
    txn = await createTransaction({
      type: "expense",
      amount: payment.amount,
      occurred_at: paidAt,
      description,
      category,
      allocation_id: line,
      liability_id: liabilityId,
    });
  }
  if (!txn) throw new Error("failed to record the payment");

  await settleLiability(liability, payment.amount, paidAt, txn.id, payment.assetId);

  return (await getTransactionById(txn.id)) ?? txn;
}

export { settleLiability, unsettleLiability } from "./liability-settlement";
