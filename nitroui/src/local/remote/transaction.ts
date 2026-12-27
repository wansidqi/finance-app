import type { TransactionCategory, TransactionInterface, TransactionType } from "@/interface/transaction";
import { ServerApiError, serverDelete, serverGet, serverPatch, serverPost } from "../server-api";

// Server-mode implementations of local/transaction-service.ts. The server applies and reverses
// the balance effect (applied_delta) atomically, settles commitments and deletes receipts.

const numOrNull = (v: unknown): number | null => (v == null ? null : Number(v));
const strOrNull = (v: unknown): string | null => (v == null ? null : String(v));

export function toTransaction(r: any): TransactionInterface {
  return {
    id: Number(r.id),
    type: r.type as TransactionType,
    amount: Number(r.amount),
    occurred_at: r.occurred_at,
    description: strOrNull(r.description),
    note: strOrNull(r.note),
    tax_relief_category: strOrNull(r.tax_relief_category),
    assessment_year: numOrNull(r.assessment_year),
    category: (r.category ?? null) as TransactionCategory | null,
    allocation_id: numOrNull(r.allocation_id),
    applied_delta: numOrNull(r.applied_delta),
    to_allocation_id: numOrNull(r.to_allocation_id),
    to_applied_delta: numOrNull(r.to_applied_delta),
    capture_source: strOrNull(r.capture_source),
    capture_app: strOrNull(r.capture_app),
    capture_hint: strOrNull(r.capture_hint),
    attention: strOrNull(r.attention),
    liability_id: numOrNull(r.liability_id),
    recurring_id: numOrNull(r.recurring_id),
    created_at: r.created_at,
    updated_at: r.updated_at ?? undefined,
  };
}

function sortByLocalDay(rows: TransactionInterface[]): TransactionInterface[] {
  // The server groups by the UTC day; the app groups by the phone's local day, so re-sort the
  // same way the device does (id DESC, then a stable sort by local day, newest first).
  const dayOf = (iso: string) => {
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? -Infinity : new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  };
  rows.sort((a, b) => b.id - a.id);
  const days = new Map(rows.map((r) => [r.id, dayOf(r.occurred_at)]));
  rows.sort((a, b) => days.get(b.id)! - days.get(a.id)!);
  return rows;
}

export async function getAllTransactions(): Promise<TransactionInterface[]> {
  const rows = (await serverGet<any[]>("/api/transactions")).map(toTransaction);
  return sortByLocalDay(rows);
}

/** Recent transactions touching any allocation of one account (Home activity). */
export async function getRecentTransactionsForAsset(assetId: number, limit = 50): Promise<TransactionInterface[]> {
  const rows = (
    await serverGet<any[]>(`/api/transactions/recent?asset_id=${encodeURIComponent(String(assetId))}&limit=${encodeURIComponent(String(limit))}`)
  ).map(toTransaction);
  return sortByLocalDay(rows).slice(0, limit);
}

export async function getTransactionById(id: number): Promise<TransactionInterface | null> {
  try {
    return toTransaction(await serverGet<any>(`/api/transactions/${id}`));
  } catch (e) {
    if (e instanceof ServerApiError && e.status === 404) return null;
    throw e;
  }
}

export async function createTransaction(data: Record<string, any>): Promise<TransactionInterface> {
  const body: Record<string, unknown> = {
    type: data.type,
    amount: data.amount,
    occurred_at: data.occurred_at ?? new Date().toISOString(),
    description: data.description ?? null,
    note: data.note ?? null,
    tax_relief_category: data.tax_relief_category ?? null,
    assessment_year: data.assessment_year ?? null,
    category: data.category ?? null,
    allocation_id: data.allocation_id ?? null,
    to_allocation_id: data.to_allocation_id ?? null,
  };
  // Ties are sent only when set; the server checks each belongs to this user.
  // client_uuid is the offline outbox id: the server dedups retries on it.
  // device_id (when the caller set it) stamps the origin device; the server
  // soft-flags a near-duplicate recorded from a different device.
  for (const k of ["liability_id", "recurring_id", "capture_source", "capture_app", "capture_hint", "client_uuid", "device_id"]) {
    if (data[k] != null) body[k] = data[k];
  }
  return toTransaction(await serverPost<any>("/api/transactions", body));
}

export async function updateTransaction(id: number, data: Record<string, any>): Promise<TransactionInterface | null> {
  const body: Record<string, unknown> = {};
  for (const k of [
    "type",
    "amount",
    "occurred_at",
    "description",
    "note",
    "tax_relief_category",
    "assessment_year",
    "category",
    "allocation_id",
    "to_allocation_id",
  ]) {
    if (data[k] !== undefined) body[k] = data[k];
  }
  return toTransaction(await serverPatch<any>(`/api/transactions/${id}`, body));
}

export async function deleteTransaction(id: number): Promise<void> {
  await serverDelete(`/api/transactions/${id}`);
}

/** POST /api/transactions/:id/acknowledge: the user kept the row, clearing its possible-duplicate flag. */
export async function acknowledgeTransaction(id: number): Promise<TransactionInterface> {
  return toTransaction(await serverPost<any>(`/api/transactions/${id}/acknowledge`, {}));
}
