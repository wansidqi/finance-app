import {
  balanceDelta,
  TransactionCategory,
  TransactionInterface,
  TransactionType,
} from "@/interface/transaction";
import { SQLiteBindValue } from "@/local/sqlite-adapter";
import { adjustAllocationBalanceLocal, getAllocations } from "./asset-service";
import { getDb } from "./db";
import { getOrCreateDeviceId } from "./device-identity";
import * as remote from "./remote/transaction";
import { isOfflineError, noteOfflineFallback } from "./remote/offline";
import { ServerApiError } from "./server-api";
import { enqueueOp } from "./sync-outbox";
import { resettleLiabilityLocal, unsettleLiabilityLocal } from "./liability-settlement";

interface TransactionRow {
  id: number;
  type: string;
  amount: number;
  occurred_at: string;
  description: string | null;
  note: string | null;
  tax_relief_category: string | null;
  assessment_year: number | null;
  category: string | null;
  allocation_id: number | null;
  applied_delta: number | null;
  to_allocation_id: number | null;
  to_applied_delta: number | null;
  capture_source: string | null;
  capture_app: string | null;
  capture_hint: string | null;
  attention: string | null;
  origin_device_id: string | null;
  liability_id: number | null;
  recurring_id: number | null;
  created_at: string;
  updated_at: string | null;
}

function rowToDto(row: TransactionRow): TransactionInterface {
  return {
    id: row.id,
    type: row.type as TransactionType,
    amount: row.amount,
    occurred_at: row.occurred_at,
    description: row.description,
    note: row.note,
    tax_relief_category: row.tax_relief_category,
    assessment_year: row.assessment_year,
    category: (row.category ?? null) as TransactionCategory | null,
    allocation_id: row.allocation_id ?? null,
    applied_delta: row.applied_delta ?? null,
    to_allocation_id: row.to_allocation_id ?? null,
    to_applied_delta: row.to_applied_delta ?? null,
    capture_source: row.capture_source ?? null,
    capture_app: row.capture_app ?? null,
    capture_hint: row.capture_hint ?? null,
    attention: row.attention ?? null,
    liability_id: row.liability_id ?? null,
    recurring_id: row.recurring_id ?? null,
    created_at: row.created_at,
    updated_at: row.updated_at ?? undefined,
  };
}

/** Server rows, else the on-device mirror (no network). */
export async function getAllTransactionsFromMirror(): Promise<TransactionInterface[]> {
  const db = await getDb();
  // Newest day first, then the most recently added first within a day. The time of
  // day is deliberately ignored: a hand-added transaction is stored at the start of
  // its day while a captured one carries its real time, so comparing times would
  // always float captured ones above anything added by hand that day, whatever the
  // order they were added in. The day is the local one, as the list groups by it.
  const rows = await db.getAllAsync<TransactionRow>("SELECT * FROM transactions ORDER BY id DESC");
  const dayOf = (iso: string) => {
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? -Infinity : new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  };
  const days = new Map(rows.map((r) => [r.id, dayOf(r.occurred_at)]));
  // Array.sort is stable, so the id order from the query holds inside each day.
  rows.sort((a, b) => days.get(b.id)! - days.get(a.id)!);
  return rows.map(rowToDto);
}

export async function getAllTransactions(): Promise<TransactionInterface[]> {
  try {
    return await remote.getAllTransactions();
  } catch (err) {
    if (!isOfflineError(err)) throw err;
    noteOfflineFallback();
  }
  return getAllTransactionsFromMirror();
}

/** Recent transactions touching any allocation of one account, local mirror only. */
export async function getRecentTransactionsForAssetFromMirror(assetId: number, limit = 50): Promise<TransactionInterface[]> {
  const db = await getDb();
  const allocations = await db.getAllAsync<{ id: number }>(
    "SELECT id FROM asset_allocations WHERE asset_id = ?",
    assetId,
  );
  if (allocations.length === 0) return [];
  const ids = new Set(allocations.map((a) => a.id));
  const all = await getAllTransactionsFromMirror();
  return all
    .filter((t) => (t.allocation_id != null && ids.has(t.allocation_id)) || (t.to_allocation_id != null && ids.has(t.to_allocation_id)))
    .slice(0, limit);
}

async function getRecentTransactionsForAssetLegacy(assetId: number, limit: number): Promise<TransactionInterface[]> {
  // Older servers (e.g. an undeployed production) route /recent to /:id and
  // answer 400/404. Fetch the ledger + this account's allocations and filter
  // the same way as before, so the app keeps working against them.
  const [all, allocations] = await Promise.all([getAllTransactions(), getAllocations(assetId)]);
  const ids = new Set(allocations.map((a) => a.id));
  return all
    .filter((t) => (t.allocation_id != null && ids.has(t.allocation_id)) || (t.to_allocation_id != null && ids.has(t.to_allocation_id)))
    .slice(0, limit);
}

export async function getRecentTransactionsForAsset(assetId: number, limit = 50): Promise<TransactionInterface[]> {
  try {
    return await remote.getRecentTransactionsForAsset(assetId, limit);
  } catch (err) {
    if (isOfflineError(err)) {
      noteOfflineFallback();
      return getRecentTransactionsForAssetFromMirror(assetId, limit);
    }
    // Older server without the /recent endpoint: /recent can fall through to
    // /:id and fail as an invalid id (400), or a router may answer 404/405.
    if (err instanceof ServerApiError && (err.status === 400 || err.status === 404 || err.status === 405)) {
      return getRecentTransactionsForAssetLegacy(assetId, limit);
    }
    throw err;
  }
}

export async function getTransactionById(id: number): Promise<TransactionInterface | null> {
  try {
    return await remote.getTransactionById(id);
  } catch (err) {
    if (!isOfflineError(err)) throw err;
    noteOfflineFallback();
  }
  const db = await getDb();
  const row = await db.getFirstAsync<TransactionRow>("SELECT * FROM transactions WHERE id = ?", id);
  return row ? rowToDto(row) : null;
}

export type CreateTransactionInput = {
  type: TransactionType;
  amount: number;
  occurred_at?: string;
  description?: string | null;
  note?: string | null;
  tax_relief_category?: string | null;
  assessment_year?: number | null;
  category?: TransactionCategory | null;
  /** Link to an account allocation (a transfer's From line); its balance moves by this transaction. */
  allocation_id?: number | null;
  /** A transfer's To line, which goes up by the amount. Ignored for other types. */
  to_allocation_id?: number | null;
  capture_source?: string | null;
  capture_app?: string | null;
  capture_hint?: string | null;
  /** A payment of this commitment or debt (Pay now). */
  liability_id?: number | null;
  /** Recorded from this repeat. */
  recurring_id?: number | null;
  /** Offline outbox id set by the flush path; the server dedups retries on it. */
  client_uuid?: string;
  /** Origin device for the duplicate soft-flag; createTransaction fills it from device-identity when unset. */
  device_id?: string | null;
};

function validate(data: CreateTransactionInput): void {
  if (!data.amount || data.amount <= 0) throw new Error("amount must be greater than zero");
  if (data.type === "transfer" && data.allocation_id != null && data.allocation_id === toLineFor(data)) {
    throw new Error("A transfer needs two different lines.");
  }
}

/** Income and expenses carry a category; a transfer stores NULL. */
function categoryFor(data: CreateTransactionInput): TransactionCategory | null {
  return data.type === "transfer" ? null : (data.category ?? null);
}

function toLineFor(data: CreateTransactionInput): number | null {
  return data.type === "transfer" ? (data.to_allocation_id ?? null) : null;
}

/**
 * The two sides a transaction can move: "from" (its own line; down for
 * expenses and transfers, up for income) and "to" (a transfer's destination,
 * always up). Each stores exactly what it applied, so an edit or delete can
 * reverse it precisely.
 */
const SIDES = {
  from: { line: "allocation_id", applied: "applied_delta" },
  to: { line: "to_allocation_id", applied: "to_applied_delta" },
} as const;
type Side = keyof typeof SIDES;

function sideDelta(side: Side, type: CreateTransactionInput["type"], amount: number): number {
  return side === "from" ? balanceDelta(type, amount) : amount;
}

/**
 * Moves one side from what was applied before to what it should be now.
 * Same line → one adjustment by the difference (one history entry).
 */
async function settleSide(
  id: number,
  side: Side,
  before: { line: number | null; applied: number | null },
  now: { line: number | null; delta: number },
): Promise<void> {
  const oldLine = before.applied != null ? before.line : null;
  const oldDelta = before.applied ?? 0;
  let applied: number | null;
  if (oldLine != null && oldLine === now.line) {
    const diff = Math.round((now.delta - oldDelta) * 100) / 100;
    // Line deleted since: nothing is applied anywhere any more.
    const stillThere = diff === 0 || (await adjustAllocationBalanceLocal(now.line, diff));
    applied = stillThere ? now.delta : null;
  } else {
    if (oldLine != null) await adjustAllocationBalanceLocal(oldLine, -oldDelta);
    applied = now.line != null && (await adjustAllocationBalanceLocal(now.line, now.delta)) ? now.delta : null;
  }
  const db = await getDb();
  await db.runAsync(`UPDATE transactions SET ${SIDES[side].applied} = ? WHERE id = ?`, applied, id);
}

export async function createTransactionLocal(data: CreateTransactionInput): Promise<TransactionInterface> {
  validate(data);

  const db = await getDb();
  const result = await db.runAsync(
    `INSERT INTO transactions
       (type, amount, occurred_at, description, note, tax_relief_category, assessment_year, category,
        allocation_id, to_allocation_id, capture_source, capture_app, capture_hint, origin_device_id, liability_id, recurring_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    data.type,
    data.amount,
    data.occurred_at ?? new Date().toISOString(),
    data.description ?? null,
    data.note ?? null,
    data.tax_relief_category ?? null,
    data.assessment_year ?? null,
    categoryFor(data),
    data.allocation_id ?? null,
    toLineFor(data),
    data.capture_source ?? null,
    data.capture_app ?? null,
    data.capture_hint ?? null,
    data.device_id ?? null,
    data.liability_id ?? null,
    data.recurring_id ?? null,
  );
  const id = result.lastInsertRowId;
  const none = { line: null, applied: null };
  await settleSide(id, "from", none, { line: data.allocation_id ?? null, delta: sideDelta("from", data.type, data.amount) });
  await settleSide(id, "to", none, { line: toLineFor(data), delta: sideDelta("to", data.type, data.amount) });

  const created = await getTransactionById(id);
  if (!created) throw new Error("failed to load created transaction");
  return created;
}

/**
 * Server mode: try the server first. Offline, apply locally (optimistic, balances move
 * on this phone) and queue the create in the outbox for the next sync — the server
 * re-applies it with the client UUID dedup on flush. Other errors keep failing loudly.
 */
export async function createTransaction(data: CreateTransactionInput): Promise<TransactionInterface> {
  // Stamp this device once: the direct attempt and (offline) the queued
  // payload both carry it, so the server can soft-flag the same payment
  // re-entered from another device. Best-effort — null sends nothing.
  const device_id = data.device_id ?? (await getOrCreateDeviceId());
  const stamped = { ...data, device_id };
  try {
    return await remote.createTransaction(stamped);
  } catch (err) {
    if (!isOfflineError(err)) throw err;
    noteOfflineFallback();
    const created = await createTransactionLocal(stamped);
    const { client_uuid: _drop, ...payload } = stamped;
    await enqueueOp("createTransaction", { ...payload, occurred_at: created.occurred_at, localTransactionId: created.id });
    return created;
  }
}

/** Fields a user (or the account learner) can change; where it was captured from stays fixed. */
export type UpdateTransactionInput = Partial<
  Omit<CreateTransactionInput, "capture_source" | "capture_app" | "capture_hint" | "liability_id" | "recurring_id">
>;

export async function updateTransaction(
  id: number,
  data: UpdateTransactionInput,
): Promise<TransactionInterface | null> {
  return remote.updateTransaction(id, data);
}

export async function updateTransactionLocal(
  id: number,
  data: UpdateTransactionInput,
): Promise<TransactionInterface | null> {
  const existing = await getTransactionById(id);
  if (!existing) throw new Error("transaction not found");

  const pick = <K extends keyof UpdateTransactionInput>(key: K, current: UpdateTransactionInput[K]) =>
    data[key] !== undefined ? data[key] : current;
  const merged: CreateTransactionInput = {
    type: data.type ?? existing.type,
    amount: data.amount ?? existing.amount,
    occurred_at: data.occurred_at ?? existing.occurred_at,
    description: pick("description", existing.description),
    note: pick("note", existing.note),
    tax_relief_category: pick("tax_relief_category", existing.tax_relief_category),
    assessment_year: pick("assessment_year", existing.assessment_year),
    category: pick("category", existing.category),
    allocation_id: pick("allocation_id", existing.allocation_id),
    to_allocation_id: pick("to_allocation_id", existing.to_allocation_id),
  };
  validate(merged);

  const db = await getDb();
  const set: string[] = ["updated_at = CURRENT_TIMESTAMP"];
  const params: SQLiteBindValue[] = [];
  function setField(column: string, value: SQLiteBindValue) {
    set.push(`${column} = ?`);
    params.push(value);
  }
  setField("type", merged.type);
  setField("amount", merged.amount);
  setField("occurred_at", merged.occurred_at ?? new Date().toISOString());
  setField("description", merged.description ?? null);
  setField("note", merged.note ?? null);
  setField("tax_relief_category", merged.tax_relief_category ?? null);
  setField("assessment_year", merged.assessment_year ?? null);
  setField("category", categoryFor(merged));
  setField("allocation_id", merged.allocation_id ?? null);
  setField("to_allocation_id", toLineFor(merged));
  // A captured payment waiting for an account stops waiting once it is edited.
  setField("attention", null);

  await db.runAsync(`UPDATE transactions SET ${set.join(", ")} WHERE id = ?`, ...params, id);

  // Re-apply the balance effect on each side: undo what was applied, apply what it is now.
  await settleSide(
    id,
    "from",
    { line: existing.allocation_id, applied: existing.applied_delta },
    { line: merged.allocation_id ?? null, delta: sideDelta("from", merged.type, merged.amount) },
  );
  await settleSide(
    id,
    "to",
    { line: existing.to_allocation_id, applied: existing.to_applied_delta },
    { line: toLineFor(merged), delta: sideDelta("to", merged.type, merged.amount) },
  );

  // A payment counted toward a commitment follows the transaction: a new amount re-applies it, and it stops being one if it is no longer an expense.
  if (existing.liability_id != null) {
    if (merged.type !== "expense") {
      await unsettleLiabilityLocal(id);
      await db.runAsync("UPDATE transactions SET liability_id = NULL WHERE id = ?", id);
    } else if (merged.amount !== existing.amount) {
      await resettleLiabilityLocal(id, merged.amount, merged.occurred_at ?? existing.occurred_at);
    }
  }

  return getTransactionById(id);
}

export async function deleteTransaction(id: number): Promise<void> {
  return remote.deleteTransaction(id);
}

/** The user kept a possible-duplicate row as-is: clears that flag on the server. No offline form — the flag only exists server-side. */
export async function acknowledgeTransaction(id: number): Promise<TransactionInterface> {
  return remote.acknowledgeTransaction(id);
}
