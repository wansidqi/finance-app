import type { LiabilityInterface } from "@/interface/liability";
import type { TransactionInterface } from "@/interface/transaction";
import { ServerApiError, serverDelete, serverGet, serverPatch, serverPost } from "../server-api";

// Server-mode implementations of local/liability-service.ts, liability-settlement.ts,
// liability-matching.ts and the Pay now flow (local/commitment-payment.ts payLiability).

/** What linking a transaction overwrote (same shape as liability-settlement.ts). */
export type PreviousFields = { category: TransactionInterface["category"]; description: string | null };

const numOrNull = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));

export function mapLiability(row: any): LiabilityInterface {
  return {
    id: Number(row.id),
    user_id: undefined,
    category: row.category,
    name: row.name ?? "",
    total_balance: numOrNull(row.total_balance),
    monthly_payment: Number(row.monthly_payment),
    remaining_month: Number(row.remaining_month ?? 0),
    status: row.status,
    reminder_id: numOrNull(row.reminder_id),
    pay_from_asset_id: numOrNull(row.pay_from_asset_id),
    reminder_due_date: row.reminder_due_date ?? null,
    reminder_status: row.reminder_status ?? null,
    created_at: row.created_at,
    updated_at: row.updated_at ?? undefined,
  };
}

/** Server transaction row -> device TransactionInterface (kept local so this file stands alone). */
export function mapTransaction(row: any): TransactionInterface {
  return {
    id: Number(row.id),
    type: row.type,
    amount: Number(row.amount),
    occurred_at: row.occurred_at,
    description: row.description ?? null,
    note: row.note ?? null,
    tax_relief_category: row.tax_relief_category ?? null,
    assessment_year: numOrNull(row.assessment_year),
    category: row.category ?? null,
    allocation_id: numOrNull(row.allocation_id),
    applied_delta: numOrNull(row.applied_delta),
    to_allocation_id: numOrNull(row.to_allocation_id),
    to_applied_delta: numOrNull(row.to_applied_delta),
    capture_source: row.capture_source ?? null,
    capture_app: row.capture_app ?? null,
    capture_hint: row.capture_hint ?? null,
    attention: row.attention ?? null,
    liability_id: numOrNull(row.liability_id),
    recurring_id: numOrNull(row.recurring_id),
    created_at: row.created_at,
    updated_at: row.updated_at ?? undefined,
  };
}

// ------------------------------------------------------------------ liabilities

export async function getAllLiabilities(): Promise<LiabilityInterface[]> {
  const rows = await serverGet<any[]>("/api/liabilities");
  return rows.map(mapLiability);
}

export async function getLiabilityById(id: number): Promise<LiabilityInterface | null> {
  try {
    return mapLiability(await serverGet(`/api/liabilities/${id}`));
  } catch (err) {
    if (err instanceof ServerApiError && err.status === 404) return null;
    throw err;
  }
}

export async function createLiability(
  data: Partial<LiabilityInterface> & {
    /** Offline outbox id set by the flush path; the server dedups retries on it. */
    client_uuid?: string;
  },
): Promise<LiabilityInterface> {
  const body: Record<string, unknown> = {
    name: data.name ?? null,
    category: data.category ?? "",
    total_balance: data.total_balance ?? 0,
    monthly_payment: data.monthly_payment ?? 0,
  };
  if (data.pay_from_asset_id !== undefined) body.pay_from_asset_id = data.pay_from_asset_id;
  if (data.reminder_due_date) body.reminder_due_date = data.reminder_due_date;
  if (data.client_uuid) body.client_uuid = data.client_uuid;
  return mapLiability(await serverPost("/api/liabilities", body));
}

export async function updateLiability(id: number, data: Partial<LiabilityInterface>): Promise<LiabilityInterface | null> {
  // The server applies a paid-off status to the linked reminder (pause) and reminder_due_date
  // (create / move / drop) in one transaction, as the device did client-side.
  const body: Record<string, unknown> = {};
  if (data.category !== undefined) body.category = data.category;
  if (data.monthly_payment !== undefined) body.monthly_payment = data.monthly_payment;
  if (data.name !== undefined) body.name = data.name;
  if (data.status !== undefined) body.status = data.status;
  if (data.total_balance !== undefined) body.total_balance = data.total_balance;
  if (data.pay_from_asset_id !== undefined) body.pay_from_asset_id = data.pay_from_asset_id;
  if (data.reminder_due_date !== undefined) body.reminder_due_date = data.reminder_due_date;
  try {
    return mapLiability(await serverPatch(`/api/liabilities/${id}`, body));
  } catch (err) {
    if (err instanceof ServerApiError && err.status === 404) throw new Error("liability not found");
    throw err;
  }
}

export async function deleteLiability(id: number): Promise<void> {
  await serverDelete(`/api/liabilities/${id}`);
}

// --------------------------------------------------------------------- Pay now

/** POST /api/liabilities/:id/pay: expense on the account's payment line + payment log + balance, atomically. */
export async function payLiability(
  liabilityId: number,
  payment: { amount: number; assetId: number | null; paidAt?: string; client_uuid?: string; device_id?: string | null },
): Promise<TransactionInterface> {
  if (!(payment.amount > 0)) throw new Error("amount must be greater than zero");
  const body: Record<string, unknown> = { amount: payment.amount, asset_id: payment.assetId };
  if (payment.paidAt) body.paid_at = payment.paidAt;
  if (payment.client_uuid) body.client_uuid = payment.client_uuid;
  if (payment.device_id) body.device_id = payment.device_id;
  try {
    return mapTransaction(await serverPost(`/api/liabilities/${liabilityId}/pay`, body));
  } catch (err) {
    if (err instanceof ServerApiError && err.status === 404) throw new Error("commitment not found");
    throw err;
  }
}

// ------------------------------------------------------------------ settlement
// The server logs/undoes/re-applies a payment inside the same transaction that creates, edits
// or deletes the expense (Pay now, matches, and transaction PATCH/DELETE), so the client-side
// steps are intentionally no-ops here. Doing them again would apply a payment twice.

export async function settleLiability(
  _liability: LiabilityInterface,
  _amount: number,
  _paidAt: string,
  _transactionId: number,
  _assetId?: number | null,
  _previous?: PreviousFields,
): Promise<void> {}

export async function unsettleLiability(_transactionId: number): Promise<number | null> {
  return null;
}

export async function resettleLiability(_transactionId: number, _amount: number, _paidAt: string): Promise<void> {}

/** GET /api/liabilities/matches/:id */
export async function canUnsettle(transactionId: number): Promise<boolean> {
  const r = await serverGet<{ can_undo: boolean }>(`/api/liabilities/matches/${transactionId}`);
  return !!r.can_undo;
}

/** What a match overwrote (category and description), from the match state; null when there is nothing to restore. */
export async function previousFieldsOf(transactionId: number): Promise<PreviousFields | null> {
  const r = await serverGet<{ previous_fields: string | null }>(`/api/liabilities/matches/${transactionId}`);
  return r.previous_fields ? (JSON.parse(r.previous_fields) as PreviousFields) : null;
}

// -------------------------------------------------------------------- matching

export async function applyLiabilityMatch(transactionId: number, liabilityId: number): Promise<TransactionInterface> {
  return mapTransaction(await serverPost("/api/liabilities/matches", { transaction_id: transactionId, liability_id: liabilityId }));
}

export async function undoLiabilityMatch(transactionId: number): Promise<TransactionInterface> {
  return mapTransaction(await serverDelete(`/api/liabilities/matches/${transactionId}`));
}
