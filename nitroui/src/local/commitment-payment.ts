import * as remote from "./remote/liabilities";
import { isOfflineError, noteOfflineFallback } from "./remote/offline";
import { enqueueOp } from "./sync-outbox";
import type { TransactionInterface } from "@/interface/transaction";
import { getLinkableAccounts, paymentLine } from "./capture-account-service";
import { getOrCreateDeviceId } from "./device-identity";
import { getLiabilityById } from "./liability-service";
import { settleLiabilityLocal } from "./liability-settlement";
import { findCapturedTwinLocal, linkTransactionLocal } from "./payment-matching";
import { createTransactionLocal, getTransactionById, updateTransactionLocal } from "./transaction-service";

/**
 * Pay now: records the payment as an expense out of the chosen account (its
 * default line), so the account's balance and Activity show it, and remembers
 * that account for next time. A debt's remaining balance goes down too, and a
 * debt paid off is closed. If the bank's alert for this payment was already
 * captured, that transaction becomes the payment instead of a second one.
 */
async function payLiabilityLocal(
  liabilityId: number,
  payment: { amount: number; assetId: number | null; paidAt?: string },
): Promise<TransactionInterface> {
  const liability = await getLiabilityById(liabilityId);
  if (!liability) throw new Error("commitment not found");
  if (!(payment.amount > 0)) throw new Error("amount must be greater than zero");

  // Stored as "commitment", "Commitment" or "COMMITMENT" depending on where it was created.
  const isDebt = String(liability.category).toLowerCase() !== "commitment";
  // Product rule: a debt payment can never exceed the balance left. Cap here
  // too (defense in depth) so offline/outbox replays and direct callers cannot
  // overpay; commitments have no balance and are never capped. The input
  // `payment` object is left unchanged.
  let amount = payment.amount;
  const balance = liability.total_balance ?? 0;
  if (isDebt && balance > 0 && amount > balance) {
    amount = Math.round(balance * 100) / 100;
  }
  if (!(amount > 0)) throw new Error("amount must be greater than zero");

  const paidAt = payment.paidAt ?? new Date().toISOString();
  const line = payment.assetId != null ? (paymentLine(await getLinkableAccounts(), payment.assetId)?.allocation_id ?? null) : null;
  const category = isDebt ? "debt" : "bills";
  const description = liability.name || (isDebt ? "Debt payment" : "Commitment");

  const twin = await findCapturedTwinLocal({ type: "expense", amount, asset: payment.assetId, around: paidAt });
  let txn: TransactionInterface | null;
  if (twin) {
    txn = await updateTransactionLocal(twin.id, { category, description, allocation_id: line ?? twin.allocation_id });
    await linkTransactionLocal(twin.id, { liability_id: liabilityId });
  } else {
    txn = await createTransactionLocal({
      type: "expense",
      amount,
      occurred_at: paidAt,
      description,
      category,
      allocation_id: line,
      liability_id: liabilityId,
    });
  }
  if (!txn) throw new Error("failed to record the payment");

  await settleLiabilityLocal(liability, amount, paidAt, txn.id, payment.assetId);

  return (await getTransactionById(txn.id)) ?? txn;
}

/**
 * Server mode: try the server first. Offline, pay locally (expense + settlement move
 * balances on this phone) and queue the whole Pay now operation for the next sync —
 * the server replays it atomically under the client UUID, so a lost ack cannot
 * double-pay. The local body calls the *Local privates of every nested
 * dispatcher (twin matching, settlement) directly.
 */
export async function payLiability(
  liabilityId: number,
  payment: { amount: number; assetId: number | null; paidAt?: string; device_id?: string | null },
): Promise<TransactionInterface> {
  // Stamp this device (direct attempt and queued payload alike) so the
  // server can soft-flag the same payment re-entered from another device.
  const device_id = payment.device_id ?? (await getOrCreateDeviceId());
  try {
    return await remote.payLiability(liabilityId, { ...payment, device_id });
  } catch (err) {
    if (!isOfflineError(err)) throw err;
    noteOfflineFallback();
    const txn = await payLiabilityLocal(liabilityId, payment);
    await enqueueOp("payLiability", {
      liabilityId,
      amount: payment.amount,
      assetId: payment.assetId,
      paidAt: txn.occurred_at,
      localTransactionId: txn.id,
      device_id,
    });
    return txn;
  }
}

export { settleLiability, unsettleLiability } from "./liability-settlement";
