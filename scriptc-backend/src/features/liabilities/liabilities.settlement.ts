import * as crud from "../../shared/crud";
import type { Row } from "../../shared/crud";
import type { Q } from "../../shared/db";
import { round2 } from "../../shared/validate";
import { updateWithin } from "../reminders/reminders.service";
import { loadLiability, patchLiability } from "./liabilities.core";
import { liabilityPaymentsTable } from "./liabilities.model";

// Ported from mobile/local/liability-settlement.ts. A payment is logged with what it did
// to the commitment (balance_applied, closed) so it can be taken back exactly. Everything
// runs inside the caller's transaction.

/**
 * Logs the payment and pays a debt's balance down (closing it at zero). Rent and bills have
 * no balance, so only the log changes. assetId undefined leaves pay_from_asset_id alone.
 */
export async function settleLiability(
  q: Q,
  userId: string,
  liability: Row,
  amount: number,
  paidAt: string,
  transactionId: number,
  assetId: number | null | undefined,
  previousFields: string | null,
): Promise<void> {
  // The balance is read under a lock: the one passed in may be older than a payment another phone just made.
  const locked = await loadLiability(q, userId, liability.id as number, true);
  const current = locked === null ? liability : locked;
  const balance = current.total_balance === null ? 0 : (current.total_balance as number);
  const left = Math.max(0, round2(balance - amount));
  const applied = balance > 0 ? round2(balance - left) : 0;
  const closed = balance > 0 && left === 0;

  await crud.create(liabilityPaymentsTable, userId, {
    liability_id: liability.id,
    amount,
    paid_date: paidAt,
    transaction_id: transactionId,
    balance_applied: applied,
    closed: closed,
    previous_fields: previousFields,
  }, q);

  const patch: Record<string, unknown> = {};
  if (assetId !== undefined) patch.pay_from_asset_id = assetId;
  if (balance > 0) {
    patch.total_balance = left;
    if (closed) patch.status = "INACTIVE";
  }
  await patchLiability(q, userId, liability.id as number, patch);
}

export async function paymentFor(q: Q, userId: string, transactionId: number): Promise<Row | null> {
  const rows = (await q(
    "SELECT id, liability_id, balance_applied, closed, previous_fields FROM liability_payments WHERE transaction_id = ? AND user_id = ? ORDER BY id DESC LIMIT 1",
    [transactionId, userId],
  )) as Row[];
  return rows.length > 0 ? rows[0] : null;
}

/** Takes back what settleLiability did for this transaction. Returns the liability id, or null if there was no payment. */
export async function unsettleLiability(q: Q, userId: string, transactionId: number): Promise<number | null> {
  const row = await paymentFor(q, userId, transactionId);
  if (row === null) return null;
  const liability = await loadLiability(q, userId, row.liability_id as number, true);
  if (liability !== null) {
    const applied = row.balance_applied === null ? 0 : (row.balance_applied as number);
    const closed = row.closed === 1;
    const patch: Record<string, unknown> = {};
    if (applied > 0) patch.total_balance = round2((liability.total_balance === null ? 0 : (liability.total_balance as number)) + applied);
    if (closed) patch.status = "ACTIVE";
    await patchLiability(q, userId, liability.id as number, patch);
    if (closed && liability.reminder_id !== null) await updateWithin(q, userId, liability.reminder_id as number, { status: "ACTIVE" });
  }
  await q("DELETE FROM liability_payments WHERE id = ? AND user_id = ?", [row.id, userId]);
  return row.liability_id as number;
}

/** A linked expense's amount changed: give back the old payment and apply the new one. */
export async function resettleLiability(q: Q, userId: string, transactionId: number, amount: number, paidAt: string): Promise<void> {
  const row = await paymentFor(q, userId, transactionId);
  if (row === null) return;
  const previous = row.previous_fields as string | null;
  await unsettleLiability(q, userId, transactionId);
  const liability = await loadLiability(q, userId, row.liability_id as number);
  if (liability !== null) await settleLiability(q, userId, liability, amount, paidAt, transactionId, undefined, previous);
}
