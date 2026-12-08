import type { TransactionInterface } from "@/interface/transaction";
import { settleLiability, unsettleLiability } from "./commitment-payment";
import { getDb } from "./db";
import { getLiabilityById } from "./liability-service";
import { linkTransaction } from "./payment-matching";
import { getTransactionById, updateTransaction } from "./transaction-service";

/**
 * Counts an expense toward a commitment or debt, by the user's choice: the
 * expense is tied to it and its balance goes down (a debt paid off closes).
 * For a payment that was entered or captured without Pay now.
 */
export async function applyLiabilityMatch(transactionId: number, liabilityId: number): Promise<TransactionInterface> {
  const txn = await getTransactionById(transactionId);
  const liability = await getLiabilityById(liabilityId);
  if (!txn) throw new Error("transaction not found");
  if (!liability) throw new Error("commitment not found");
  if (txn.type !== "expense") throw new Error("only an expense can pay a commitment");
  if (txn.liability_id != null) throw new Error("already counted toward a commitment");

  const isDebt = String(liability.category).toLowerCase() !== "commitment";
  await updateTransaction(txn.id, { category: isDebt ? "debt" : "bills", description: liability.name || txn.description });
  await linkTransaction(txn.id, { liability_id: liabilityId });
  await settleLiability(liability, txn.amount, txn.occurred_at, txn.id);
  return (await getTransactionById(txn.id))!;
}

/** Reverses a link: the balance comes back and the expense is a plain one again. */
export async function undoLiabilityMatch(transactionId: number): Promise<TransactionInterface> {
  await unsettleLiability(transactionId);
  await (await getDb()).runAsync("UPDATE transactions SET liability_id = NULL WHERE id = ?", transactionId);
  const txn = await getTransactionById(transactionId);
  if (!txn) throw new Error("transaction not found");
  return txn;
}
