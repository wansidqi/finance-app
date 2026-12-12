import * as crud from "../../shared/crud";
import type { Row } from "../../shared/crud";
import { query, transaction } from "../../shared/db";
import { HttpError } from "../../shared/errors";
import { readInt, readNumber, readString } from "../../shared/validate";
import type { Body } from "../../shared/validate";
import { advanceOverdueRecurringReminders, createWithin, isValidDate, removeWithin } from "../reminders/reminders.service";
import { findCapturedTwin, linkTransaction } from "../capture/capture.matching";
import { createWithin as createTransactionWithin, getById as getTransaction, readDeviceId, updateWithin as updateTransactionWithin } from "../transactions/transactions.service";
import { liabilitiesTable, liabilityPaymentsTable } from "./liabilities.model";
import { loadLiabilities, loadLiability, patchLiability } from "./liabilities.core";
import { settleLiability } from "./liabilities.settlement";

// Ported from mobile/local/liability-service.ts and commitment-payment.ts.
// All queries are scoped by userId. Payments are written only by Pay now (and undone by
// editing/deleting the transaction), never directly, so balances cannot drift.

export function listLiabilityPayments(userId: string): Promise<Row[]> {
  return crud.list(liabilityPaymentsTable, userId, "id DESC");
}

export function getByIdLiabilityPayments(userId: string, id: number): Promise<Row | null> {
  return crud.getById(liabilityPaymentsTable, userId, id);
}

/** Active commitments only; overdue recurring reminders roll forward first. */
export async function list(userId: string): Promise<Row[]> {
  await advanceOverdueRecurringReminders(userId);
  return loadLiabilities(query, userId, true);
}

export async function getById(userId: string, id: number): Promise<Row | null> {
  await advanceOverdueRecurringReminders(userId);
  return loadLiability(query, userId, id);
}

export async function create(userId: string, data: Body): Promise<Row | null> {
  // The device allows a liability with no category (stored as ""), so the server does too.
  const rawCategory = readString(data, "category");
  const category = rawCategory === undefined || rawCategory === null ? "" : rawCategory;
  const name = readString(data, "name");
  const total = readNumber(data, "total_balance");
  const monthly = readNumber(data, "monthly_payment");
  const asset = readInt(data, "pay_from_asset_id");
  const due = readString(data, "reminder_due_date");
  if (due !== undefined && due !== null && !isValidDate(due)) throw new HttpError(400, "reminder_due_date must be a date");
  // Offline outbox retry: a client_uuid already applied returns the existing row
  // (sync_dedup, written in this same transaction), so a lost ack never creates a duplicate.
  const uuidRead = readString(data, "client_uuid");
  const clientUuid = typeof uuidRead === "string" && uuidRead.trim() !== "" ? uuidRead : null;
  if (clientUuid !== null && clientUuid.length > 64) throw new HttpError(400, "client_uuid is too long (max 64)");
  const id = (await transaction(async (q) => {
    if (clientUuid !== null) {
      const seen = (await q("SELECT entity_id FROM sync_dedup WHERE user_id = ? AND client_uuid = ? LIMIT 1", [userId, clientUuid])) as Row[];
      if (seen.length > 0) return seen[0].entity_id as number;
    }
    const row = await crud.create(liabilitiesTable, userId, {
      category,
      name: name === undefined ? null : name,
      total_balance: total === undefined || total === null ? 0 : total,
      monthly_payment: monthly === undefined || monthly === null ? 0 : monthly,
      pay_from_asset_id: asset === undefined ? null : asset,
      status: "ACTIVE",
    }, q);
    const newId = row === null ? 0 : (row.id as number);
    if (due !== undefined && due !== null && due !== "") {
      const label = name === undefined || name === null ? "Liability" : name;
      const reminder = await createWithin(q, userId, {
        name: label + " Payment",
        recurrence: "monthly",
        next_due_date: due,
        note: "Liability payment reminder",
      });
      await q("UPDATE liabilities SET reminder_id = ? WHERE id = ? AND user_id = ?", [reminder === null ? null : reminder.id, newId, userId]);
    }
    if (clientUuid !== null) {
      await q("INSERT INTO sync_dedup (user_id, client_uuid, entity, entity_id) VALUES (?, ?, 'liability', ?)", [userId, clientUuid, newId]);
    }
    return newId;
  })) as number;
  return getById(userId, id);
}

export async function update(userId: string, id: number, data: Body): Promise<Row | null> {
  const found = (await transaction(async (q) => patchLiability(q, userId, id, data))) as boolean;
  return found ? getById(userId, id) : null;
}

export async function remove(userId: string, id: number): Promise<void> {
  await transaction(async (q) => {
    const existing = await loadLiability(q, userId, id);
    if (existing === null) return;
    if (existing.reminder_id !== null) await removeWithin(q, userId, existing.reminder_id as number);
    await q("DELETE FROM liabilities WHERE id = ? AND user_id = ?", [id, userId]);
  });
}

/** The account's payment line: its default cash line that can move, else its first cash line. */
async function paymentLine(q: typeof query, userId: string, assetId: number): Promise<number | null> {
  const rows = (await q(
    "SELECT a.id FROM asset_allocations a JOIN assets s ON s.id = a.asset_id AND s.user_id = a.user_id WHERE a.user_id = ? AND a.asset_id = ? AND s.status = 'ACTIVE' AND COALESCE(a.category, 'CASH') = 'CASH' AND a.use_live_gold_price = 0 ORDER BY a.is_default DESC, a.created_at, a.id LIMIT 1",
    [userId, assetId],
  )) as Row[];
  return rows.length > 0 ? (rows[0].id as number) : null;
}

/**
 * Pay now: records the payment as an expense out of the chosen account's payment line (so
 * the balance and activity show it), pays a debt's balance down and closes it at zero.
 * Returns the transaction, or null when the commitment does not exist.
 */
export async function pay(userId: string, id: number, data: Body): Promise<Row | null> {
  const liability = await loadLiability(query, userId, id);
  if (liability === null) return null;
  const amount = readNumber(data, "amount");
  if (amount === undefined || amount === null || !(amount > 0)) throw new HttpError(400, "amount must be greater than zero");
  const assetRead = readInt(data, "asset_id");
  const assetId = assetRead === undefined ? null : assetRead;
  const paidRead = readString(data, "paid_at");
  const paidAt = paidRead === undefined || paidRead === null ? new Date().toISOString() : paidRead;
  // Offline outbox retry: a client_uuid already applied returns its transaction as-is.
  const uuidRead = readString(data, "client_uuid");
  const clientUuid = typeof uuidRead === "string" && uuidRead.trim() !== "" ? uuidRead : null;
  if (clientUuid !== null && clientUuid.length > 64) throw new HttpError(400, "client_uuid is too long (max 64)");
  const deviceId = readDeviceId(data); // duplicate soft-flag origin, stamped by createWithin
  // Stored as "commitment", "Commitment" or "COMMITMENT" depending on where it was created.
  const isDebt = String(liability.category).toLowerCase() !== "commitment";
  const name = liability.name as string;
  const txnId = (await transaction(async (q) => {
    if (clientUuid !== null) {
      const seen = (await q("SELECT entity_id FROM sync_dedup WHERE user_id = ? AND client_uuid = ? LIMIT 1", [userId, clientUuid])) as Row[];
      if (seen.length > 0) return seen[0].entity_id as number;
    }
    const line = assetId === null ? null : await paymentLine(q, userId, assetId);
    const description = name !== "" ? name : isDebt ? "Debt payment" : "Commitment";
    const category = isDebt ? "debt" : "bills";
    // The bank's alert for this payment may already be captured: it becomes the payment.
    const twin = await findCapturedTwin(q, userId, { type: "expense", amount, asset: assetId, toAsset: null, around: paidAt });
    let newId: number;
    if (twin !== null) {
      newId = twin.id as number;
      await updateTransactionWithin(q, userId, newId, { category, description, allocation_id: line !== null ? line : twin.allocation_id });
      await linkTransaction(q, userId, newId, { liability_id: id, recurring_id: null });
    } else {
      newId = await createTransactionWithin(q, userId, { type: "expense", amount, occurred_at: paidAt, description, category, allocation_id: line, device_id: deviceId }, id, null);
    }
    await settleLiability(q, userId, liability, amount, paidAt, newId, assetId, null);
    if (clientUuid !== null) {
      await q("INSERT INTO sync_dedup (user_id, client_uuid, entity, entity_id) VALUES (?, ?, 'pay', ?)", [userId, clientUuid, newId]);
    }
    return newId;
  })) as number;
  return getTransaction(userId, txnId);
}

export { applyLiabilityMatch as applyMatch, canUndoLiabilityMatch as canUndoMatch, liabilityMatchState as matchState, undoLiabilityMatch as undoMatch } from "./liabilities.match";
