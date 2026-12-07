import type { TransactionInterface } from "@/interface/transaction";
import { getLinkableAccounts, paymentLine } from "./capture-account-service";
import { getDb } from "./db";
import { getLiabilityById, updateLiability } from "./liability-service";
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

  const db = await getDb();
  await db.runAsync(
    "INSERT INTO liability_payments (liability_id, amount, paid_date) VALUES (?, ?, ?)",
    liabilityId,
    payment.amount,
    paidAt,
  );

  const balance = liability.total_balance ?? 0;
  const left = Math.max(0, balance - payment.amount);
  await updateLiability(liabilityId, {
    pay_from_asset_id: payment.assetId,
    // Only something with a balance left is paid down (and closed at zero); rent and bills have none.
    ...(balance > 0 ? { total_balance: left, ...(left === 0 ? { status: "INACTIVE" as const } : {}) } : {}),
  });

  return (await getTransactionById(txn.id)) ?? txn;
}
