import type { TransactionCategory, TransactionInterface, TransactionType } from "@/interface/transaction";
import { getLinkableAccounts } from "./capture-account-service";
import { getDb } from "./db";
import { isServerMode, shouldUseLocalReads, withLocalExecution } from "./data-source";
import { findCapturedTwin, linkTransaction } from "./payment-matching";
import * as remote from "./remote/recurring";
import { isOfflineError, noteOfflineFallback } from "./remote/offline";
import { createTransaction, getTransactionById, updateTransaction } from "./transaction-service";
import { enqueueOp } from "./sync-outbox";

export type Frequency = "DAILY" | "WEEKLY" | "MONTHLY";
export const FREQUENCIES: Frequency[] = ["DAILY", "WEEKLY", "MONTHLY"];

/** Words for each frequency: its chip ("Weekly"), what it repeats as ("week") and the skip button's period. */
export const FREQUENCY_WORDS: Record<Frequency, { label: string; unit: string }> = {
  DAILY: { label: "Daily", unit: "day" },
  WEEKLY: { label: "Weekly", unit: "week" },
  MONTHLY: { label: "Monthly", unit: "month" },
};

/** A transaction that repeats every day, every week (same weekday) or every month (same day). */
export type Repeat = {
  id: number;
  type: TransactionType;
  amount: number;
  description: string | null;
  category: TransactionCategory | null;
  allocation_id: number | null;
  to_allocation_id: number | null;
  day_of_month: number;
  frequency: Frequency;
  /** The next date it is due, YYYY-MM-DD. */
  next_due: string;
  status?: string;
};

/** Today's date where the user is, YYYY-MM-DD. */
export function today(now = new Date()): string {
  return ymd(now.getFullYear(), now.getMonth() + 1, now.getDate());
}

function ymd(y: number, m: number, d: number) {
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** The same day next month; a 31st falls on the month's last day when it is shorter. */
export function nextMonthly(date: string, day: number): string {
  const [y, m] = date.split("-").map(Number);
  const ny = m === 12 ? y + 1 : y;
  const nm = m === 12 ? 1 : m + 1;
  const last = new Date(ny, nm, 0).getDate();
  return ymd(ny, nm, Math.min(day, last));
}

/** "Mon, 15 Dec" for a YYYY-MM-DD date. */
export function formatDue(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-MY", { weekday: "short", day: "numeric", month: "short" });
}

/** The date a day or a week later. */
function addDays(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number);
  const next = new Date(y, m - 1, d + days);
  return ymd(next.getFullYear(), next.getMonth() + 1, next.getDate());
}

/** The date after this one for a repeat of this frequency (day: the day of month a monthly one keeps). */
export function nextDue(date: string, frequency: Frequency, day: number): string {
  if (frequency === "DAILY") return addDays(date, 1);
  if (frequency === "WEEKLY") return addDays(date, 7);
  return nextMonthly(date, day);
}

/** How many of a repeat's dates have come (today or earlier) and are still waiting, counting its next due one. */
export function missedCount(r: Pick<Repeat, "next_due" | "frequency" | "day_of_month">, on = today()): number {
  let n = 0;
  let d = r.next_due;
  while (d <= on && n < 1000) {
    n++;
    d = nextDue(d, r.frequency, r.day_of_month);
  }
  return n;
}

/** Midday on that date, local time, as stored in transactions. */
function dueInstant(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(y, m - 1, d, 12).toISOString();
}

/**
 * Makes a transaction repeat from its own date: the next one is due a day, a
 * week or a month later (a month keeps the same day of the month).
 * Server mode offline: the repeat is made locally and queued; the server
 * create copies the transaction's lines and links it to the repeat itself,
 * so the payload only carries the transaction id (remapped if that
 * transaction was created offline too) and the frequency.
 */
export async function repeatTransaction(txn: TransactionInterface, frequency: Frequency): Promise<Repeat> {
  if (isServerMode()) {
    try {
      return await remote.repeatTransaction(txn, frequency);
    } catch (err) {
      if (!isOfflineError(err)) throw err;
      noteOfflineFallback();
      return withLocalExecution(async () => {
        const created = await repeatTransactionLocal(txn, frequency);
        await enqueueOp("createRecurring", { transactionId: txn.id, frequency, localRecurringId: created.id });
        return created;
      });
    }
  }
  return repeatTransactionLocal(txn, frequency);
}

async function repeatTransactionLocal(txn: TransactionInterface, frequency: Frequency): Promise<Repeat> {
  const at = new Date(txn.occurred_at);
  const day = at.getDate();
  const first = today(at);
  const db = await getDb();
  const res = await db.runAsync(
    `INSERT INTO recurring_transactions
       (type, amount, description, category, allocation_id, to_allocation_id, day_of_month, frequency, next_due)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    txn.type,
    txn.amount,
    txn.description,
    txn.category,
    txn.allocation_id,
    txn.to_allocation_id,
    day,
    frequency,
    nextDue(first, frequency, day),
  );
  await linkTransaction(txn.id, { recurring_id: res.lastInsertRowId });
  return (await getRepeat(res.lastInsertRowId))!;
}

export const repeatMonthly = (txn: TransactionInterface) => repeatTransaction(txn, "MONTHLY");

export async function getRepeat(id: number): Promise<Repeat | null> {
  if (!(await shouldUseLocalReads())) {
    try {
      return await remote.getRepeat(id);
    } catch (err) {
      if (!isOfflineError(err)) throw err;
      noteOfflineFallback();
    }
  }
  const db = await getDb();
  return db.getFirstAsync<Repeat>("SELECT * FROM recurring_transactions WHERE id = ?", id);
}

/** Every repeat still running, soonest due first. */
export async function getRepeats(): Promise<Repeat[]> {
  if (!(await shouldUseLocalReads())) {
    try {
      return await remote.getRepeats();
    } catch (err) {
      if (!isOfflineError(err)) throw err;
      noteOfflineFallback();
    }
  }
  const db = await getDb();
  return db.getAllAsync<Repeat>(
    "SELECT * FROM recurring_transactions WHERE status = 'ACTIVE' ORDER BY next_due, id",
  );
}

/** Repeats due today or earlier, waiting to be recorded or skipped. */
export async function getDueRepeats(on = today()): Promise<Repeat[]> {
  if (!(await shouldUseLocalReads())) {
    try {
      return await remote.getDueRepeats(on);
    } catch (err) {
      if (!isOfflineError(err)) throw err;
      noteOfflineFallback();
    }
  }
  return (await getRepeats()).filter((r) => r.next_due <= on);
}

/**
 * Server mode: try the server first. Offline, record locally (the transaction
 * is made and the repeat advanced on this phone) and queue the recording for
 * the next sync — the server replays it under the client UUID, so a lost ack
 * cannot record the same date twice. The local execution is forced through
 * the local branches of every nested dispatcher via withLocalExecution.
 */
export async function recordRepeat(id: number): Promise<TransactionInterface> {
  if (isServerMode()) {
    try {
      return await remote.recordRepeat(id);
    } catch (err) {
      if (!isOfflineError(err)) throw err;
      noteOfflineFallback();
      return withLocalExecution(async () => {
        const txn = await recordRepeatLocal(id);
        await enqueueOp("recordRepeat", { repeatId: id, localTransactionId: txn.id });
        return txn;
      });
    }
  }
  return recordRepeatLocal(id);
}

/**
 * Records a due repeat on its due date, then moves it to the next one. If the
 * bank's alert for it was already captured, that transaction is used instead
 * of adding a second one.
 */
async function recordRepeatLocal(id: number): Promise<TransactionInterface> {
  const r = await getRepeat(id);
  if (!r) throw new Error("repeat not found");
  const at = dueInstant(r.next_due);

  const assetOf = new Map((await getLinkableAccounts()).map((l) => [l.allocation_id, l.asset_id]));
  const asset = r.allocation_id != null ? (assetOf.get(r.allocation_id) ?? null) : null;
  const toAsset = r.to_allocation_id != null ? (assetOf.get(r.to_allocation_id) ?? null) : null;
  const twin = await findCapturedTwin({ type: r.type, amount: r.amount, asset, toAsset, around: at });

  const fields = {
    type: r.type,
    amount: r.amount,
    description: r.description,
    category: r.type === "transfer" ? null : r.category,
    allocation_id: r.allocation_id,
    to_allocation_id: r.type === "transfer" ? r.to_allocation_id : null,
  };
  let txn: TransactionInterface | null;
  if (twin) {
    txn = await updateTransaction(twin.id, {
      ...fields,
      // Keep the account the alert found if the repeat has none.
      allocation_id: r.allocation_id ?? twin.allocation_id,
      occurred_at: twin.occurred_at,
    });
    await linkTransaction(twin.id, { recurring_id: id });
  } else {
    txn = await createTransaction({ ...fields, occurred_at: at, recurring_id: id });
  }
  if (!txn) throw new Error("failed to record the repeat");
  await advance(r);
  return (await getTransactionById(txn.id)) ?? txn;
}

/**
 * Skips the due one: nothing is recorded, and it moves on to the next. With
 * `all`, every one that has come and is still waiting is skipped.
 */
export async function skipRepeat(id: number, all = false): Promise<void> {
  if (isServerMode()) return remote.skipRepeat(id, all);
  const r = await getRepeat(id);
  if (!r) return;
  const count = all ? missedCount(r) : 1;
  for (let i = 0; i < Math.max(1, count); i++) await advance((await getRepeat(id))!);
}

/** Fields an edit may change. Omitted fields keep their current value. */
export type RepeatPatch = {
  type?: TransactionType;
  amount?: number;
  description?: string | null;
  category?: TransactionCategory | null;
  allocation_id?: number | null;
  to_allocation_id?: number | null;
  frequency?: Frequency;
  /** The next date it is due, YYYY-MM-DD. A monthly repeat's day follows it. */
  next_due?: string;
};

/**
 * Edits a running repeat. The day of the month follows `next_due`, so changing
 * the date also changes which day a monthly repeat lands on.
 */
export async function updateRepeat(id: number, patch: RepeatPatch): Promise<Repeat> {
  if (isServerMode()) return remote.updateRepeat(id, patch);
  const current = await getRepeat(id);
  if (!current) throw new Error("repeat not found");

  const type = patch.type ?? current.type;
  if (!["income", "expense", "transfer"].includes(type)) throw new Error("invalid transaction type");
  const amount = patch.amount ?? current.amount;
  if (!Number.isFinite(amount) || amount <= 0) throw new Error("amount must be greater than zero");
  const frequency = patch.frequency ?? current.frequency;
  if (!FREQUENCIES.includes(frequency)) throw new Error("invalid frequency");
  const nextDueDate = patch.next_due ?? current.next_due;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(nextDueDate)) throw new Error("next_due must be YYYY-MM-DD");

  const allocationId = patch.allocation_id !== undefined ? patch.allocation_id : current.allocation_id;
  const toAllocationId =
    type === "transfer"
      ? patch.to_allocation_id !== undefined
        ? patch.to_allocation_id
        : current.to_allocation_id
      : null;
  if (type === "transfer" && allocationId != null && allocationId === toAllocationId) {
    throw new Error("A transfer needs two different lines.");
  }
  const category = type === "transfer" ? null : patch.category !== undefined ? patch.category : current.category;
  const description =
    patch.description !== undefined ? patch.description?.trim() || null : current.description;

  const db = await getDb();
  await db.runAsync(
    `UPDATE recurring_transactions
       SET type = ?, amount = ?, description = ?, category = ?, allocation_id = ?, to_allocation_id = ?,
           day_of_month = ?, frequency = ?, next_due = ?, updated_at = CURRENT_TIMESTAMP
     WHERE id = ?`,
    type,
    amount,
    description,
    category,
    allocationId,
    toAllocationId,
    Number(nextDueDate.slice(8, 10)),
    frequency,
    nextDueDate,
    id,
  );
  return (await getRepeat(id))!;
}

/** Stops it repeating. Transactions already recorded from it stay. */
export async function stopRepeat(id: number): Promise<void> {
  if (isServerMode()) return remote.stopRepeat(id);
  const db = await getDb();
  await db.runAsync(
    "UPDATE recurring_transactions SET status = 'STOPPED', updated_at = CURRENT_TIMESTAMP WHERE id = ?",
    id,
  );
}

async function advance(r: Repeat) {
  const db = await getDb();
  await db.runAsync(
    "UPDATE recurring_transactions SET next_due = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
    nextDue(r.next_due, r.frequency, r.day_of_month),
    r.id,
  );
}
