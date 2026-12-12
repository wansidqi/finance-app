import type { TransactionInterface, TransactionCategory, TransactionType } from "@/interface/transaction";
import { ServerApiError, serverGet, serverPatch, serverPost } from "../server-api";
import { toTransaction } from "./transaction";

// Server-mode implementations of local/recurring-service.ts. The server records a repeat
// (including adopting an already-captured twin) and moves its due date in one database
// transaction, so recordRepeat/skipRepeat/stopRepeat are single calls.

type Frequency = "DAILY" | "WEEKLY" | "MONTHLY";

export type RemoteRepeat = {
  id: number;
  type: TransactionType;
  amount: number;
  description: string | null;
  category: TransactionCategory | null;
  allocation_id: number | null;
  to_allocation_id: number | null;
  day_of_month: number;
  frequency: Frequency;
  next_due: string;
  status?: string;
};

const numOrNull = (v: unknown): number | null => (v == null ? null : Number(v));

function toRepeat(r: any): RemoteRepeat {
  const { user_id: _user, ...rest } = r;
  return {
    ...rest,
    id: Number(r.id),
    amount: Number(r.amount),
    description: r.description ?? null,
    category: r.category ?? null,
    allocation_id: numOrNull(r.allocation_id),
    to_allocation_id: numOrNull(r.to_allocation_id),
    day_of_month: Number(r.day_of_month),
  };
}

const isNotFound = (e: unknown) => e instanceof ServerApiError && e.status === 404;

/**
 * Note: the server derives the repeat's day-of-month from the transaction's UTC date, the device
 * from its local date; they differ for a transaction stored near local midnight.
 */
export async function repeatTransaction(
  txn: Pick<TransactionInterface, "id">,
  frequency: Frequency,
  /** Offline outbox id set by the flush path; the server dedups retries on it. */
  client_uuid?: string,
): Promise<RemoteRepeat> {
  return toRepeat(
    await serverPost<any>("/api/recurring", {
      transaction_id: txn.id,
      frequency,
      ...(client_uuid ? { client_uuid } : {}),
    }),
  );
}

export async function getRepeat(id: number): Promise<RemoteRepeat | null> {
  try {
    return toRepeat(await serverGet<any>(`/api/recurring/${id}`));
  } catch (e) {
    if (isNotFound(e)) return null;
    throw e;
  }
}

export async function getRepeats(): Promise<RemoteRepeat[]> {
  return (await serverGet<any[]>("/api/recurring")).map(toRepeat);
}

export async function getDueRepeats(on: string): Promise<RemoteRepeat[]> {
  return (await serverGet<any[]>("/api/recurring/due", { headers: { "x-today": on } })).map(toRepeat);
}

/** Fields an edit may change; the server keeps anything omitted. */
export type RemoteRepeatPatch = {
  type?: TransactionType;
  amount?: number;
  description?: string | null;
  category?: TransactionCategory | null;
  allocation_id?: number | null;
  to_allocation_id?: number | null;
  frequency?: Frequency;
  next_due?: string;
};

export async function updateRepeat(id: number, patch: RemoteRepeatPatch): Promise<RemoteRepeat> {
  try {
    return toRepeat(await serverPatch<any>(`/api/recurring/${id}`, patch));
  } catch (e) {
    if (isNotFound(e)) throw new Error("repeat not found");
    throw e;
  }
}

export async function recordRepeat(id: number, client_uuid?: string, device_id?: string | null): Promise<TransactionInterface> {  try {
    return toTransaction(await serverPost<any>(`/api/recurring/${id}/record`, { ...(client_uuid ? { client_uuid } : {}), ...(device_id ? { device_id } : {}) }));
  } catch (e) {
    if (isNotFound(e)) throw new Error("repeat not found");
    throw e;
  }
}

export async function skipRepeat(id: number, all = false): Promise<void> {
  try {
    await serverPost(`/api/recurring/${id}/skip`, { all });
  } catch (e) {
    if (!isNotFound(e)) throw e;
  }
}

export async function stopRepeat(id: number): Promise<void> {
  try {
    await serverPost(`/api/recurring/${id}/stop`);
  } catch (e) {
    if (!isNotFound(e)) throw e;
  }
}
