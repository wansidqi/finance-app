import type { LiabilityInterface } from "@/interface/liability";
import type { TransactionInterface } from "@/interface/transaction";
import { getLinkableAccounts, paymentLine } from "./capture-account-service";
import { getDb } from "./db";
import { getLiabilityById, updateLiability } from "./liability-service";
import { findCapturedTwin, linkTransaction } from "./payment-matching";
import { updateReminder } from "./reminder-service";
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

  await settleLiability(liability, payment.amount, paidAt, txn.id, payment.assetId);

  return (await getTransactionById(txn.id)) ?? txn;
}

/**
 * What a payment does to the commitment itself: logs it and pays a debt's
 * balance down (closing it at zero). Rent and bills have no balance, so only
 * the log changes. What it did is stored with the log so it can be undone.
 */
export async function settleLiability(
  liability: LiabilityInterface,
  amount: number,
  paidAt: string,
  transactionId: number,
  assetId?: number | null,
): Promise<void> {
  const balance = liability.total_balance ?? 0;
  const left = Math.max(0, balance - amount);
  const applied = balance > 0 ? balance - left : 0;
  const closed = balance > 0 && left === 0;

  const db = await getDb();
  await db.runAsync(
    "INSERT INTO liability_payments (liability_id, amount, paid_date, transaction_id, balance_applied, closed) VALUES (?, ?, ?, ?, ?, ?)",
    liability.id,
    amount,
    paidAt,
    transactionId,
    applied,
    closed ? 1 : 0,
  );
  await updateLiability(liability.id, {
    ...(assetId !== undefined ? { pay_from_asset_id: assetId } : {}),
    // Only something with a balance left is paid down (and closed at zero); rent and bills have none.
    ...(balance > 0 ? { total_balance: left, ...(closed ? { status: "INACTIVE" as const } : {}) } : {}),
  });
}

/** Takes back what settleLiability did for this transaction. Returns the liability it was, or null if none. */
export async function unsettleLiability(transactionId: number): Promise<number | null> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ id: number; liability_id: number; balance_applied: number | null; closed: number | null }>(
    "SELECT id, liability_id, balance_applied, closed FROM liability_payments WHERE transaction_id = ? ORDER BY id DESC LIMIT 1",
    transactionId,
  );
  if (!row) return null;
  const liability = await getLiabilityById(row.liability_id);
  if (liability) {
    const applied = row.balance_applied ?? 0;
    await updateLiability(liability.id, {
      ...(applied > 0 ? { total_balance: (liability.total_balance ?? 0) + applied } : {}),
      ...(row.closed ? { status: "ACTIVE" as const } : {}),
    });
    if (row.closed && liability.reminder_id) await updateReminder(liability.reminder_id, { status: "ACTIVE" });
  }
  await db.runAsync("DELETE FROM liability_payments WHERE id = ?", row.id);
  return row.liability_id;
}
