import { shouldUseLocalReads, shouldUseLocalWrites } from "./data-source";
import * as remote from "./remote/liabilities";
import { isOfflineError, noteOfflineFallback } from "./remote/offline";
import type { LiabilityInterface } from "@/interface/liability";
import type { TransactionCategory } from "@/interface/transaction";
import { getDb } from "./db";
import { getLiabilityById, updateLiabilityLocal } from "./liability-service";
import { updateReminderLocal } from "./reminder-service";

/** What linking a transaction overwrote, kept so unlinking can put it back. */
export type PreviousFields = { category: TransactionCategory | null; description: string | null };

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
  previous?: PreviousFields,
): Promise<void> {
  if (await shouldUseLocalWrites()) return settleLiabilityLocal(liability, amount, paidAt, transactionId, assetId, previous);
  return remote.settleLiability(liability, amount, paidAt, transactionId, assetId, previous);
}

export async function settleLiabilityLocal(
  liability: LiabilityInterface,
  amount: number,
  paidAt: string,
  transactionId: number,
  assetId?: number | null,
  previous?: PreviousFields,
): Promise<void> {
  const balance = liability.total_balance ?? 0;
  const left = Math.max(0, balance - amount);
  const applied = balance > 0 ? balance - left : 0;
  const closed = balance > 0 && left === 0;

  const db = await getDb();
  await db.runAsync(
    "INSERT INTO liability_payments (liability_id, amount, paid_date, transaction_id, balance_applied, closed, previous_fields) VALUES (?, ?, ?, ?, ?, ?, ?)",
    liability.id,
    amount,
    paidAt,
    transactionId,
    applied,
    closed ? 1 : 0,
    previous ? JSON.stringify(previous) : null,
  );
  await updateLiabilityLocal(liability.id, {
    ...(assetId !== undefined ? { pay_from_asset_id: assetId } : {}),
    // Only something with a balance left is paid down (and closed at zero); rent and bills have none.
    ...(balance > 0 ? { total_balance: left, ...(closed ? { status: "INACTIVE" as const } : {}) } : {}),
  });
}

type PaymentRow = {
  id: number;
  liability_id: number;
  balance_applied: number | null;
  closed: number | null;
  previous_fields: string | null;
  paid_date: string | null;
};

async function paymentFor(transactionId: number): Promise<PaymentRow | null> {
  const db = await getDb();
  return db.getFirstAsync<PaymentRow>(
    "SELECT id, liability_id, balance_applied, closed, previous_fields, paid_date FROM liability_payments WHERE transaction_id = ? ORDER BY id DESC LIMIT 1",
    transactionId,
  );
}

/** Whether a transaction's payment was logged in a way that can be taken back (older ones were not). */
export async function canUnsettle(transactionId: number): Promise<boolean> {
  if (!(await shouldUseLocalReads())) {
    try {
      return await remote.canUnsettle(transactionId);
    } catch (err) {
      if (!isOfflineError(err)) throw err;
      noteOfflineFallback();
    }
  }
  return (await paymentFor(transactionId)) != null;
}

/** What linking this transaction overwrote, or null if nothing was kept. */
export async function previousFieldsOf(transactionId: number): Promise<PreviousFields | null> {
  if (!(await shouldUseLocalReads())) {
    try {
      return await remote.previousFieldsOf(transactionId);
    } catch (err) {
      if (!isOfflineError(err)) throw err;
      noteOfflineFallback();
    }
  }
  const row = await paymentFor(transactionId);
  return row?.previous_fields ? (JSON.parse(row.previous_fields) as PreviousFields) : null;
}

/** Takes back what settleLiability did for this transaction. Returns the liability it was, or null if none. */
export async function unsettleLiability(transactionId: number): Promise<number | null> {
  if (await shouldUseLocalWrites()) return unsettleLiabilityLocal(transactionId);
  return remote.unsettleLiability(transactionId);
}

export async function unsettleLiabilityLocal(transactionId: number): Promise<number | null> {
  const row = await paymentFor(transactionId);
  if (!row) return null;
  const liability = await getLiabilityById(row.liability_id);
  if (liability) {
    const applied = row.balance_applied ?? 0;
    await updateLiabilityLocal(liability.id, {
      ...(applied > 0 ? { total_balance: (liability.total_balance ?? 0) + applied } : {}),
      ...(row.closed ? { status: "ACTIVE" as const } : {}),
    });
    if (row.closed && liability.reminder_id) await updateReminderLocal(liability.reminder_id, { status: "ACTIVE" });
  }
  const db = await getDb();
  await db.runAsync("DELETE FROM liability_payments WHERE id = ?", row.id);
  return row.liability_id;
}

/** A linked expense's amount changed: give back the old payment and apply the new one. */
export async function resettleLiability(transactionId: number, amount: number, paidAt: string): Promise<void> {
  if (await shouldUseLocalWrites()) return resettleLiabilityLocal(transactionId, amount, paidAt);
  return remote.resettleLiability(transactionId, amount, paidAt);
}

export async function resettleLiabilityLocal(transactionId: number, amount: number, paidAt: string): Promise<void> {
  const row = await paymentFor(transactionId);
  if (!row) return;
  const previous = row.previous_fields ? (JSON.parse(row.previous_fields) as PreviousFields) : undefined;
  await unsettleLiabilityLocal(transactionId);
  const liability = await getLiabilityById(row.liability_id);
  if (liability) await settleLiabilityLocal(liability, amount, paidAt, transactionId, undefined, previous);
}
