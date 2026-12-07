import type { TransactionCategory, TransactionInterface, TransactionType } from "@/interface/transaction";
import { getLinkableAccounts } from "./capture-account-service";
import { getDb } from "./db";
import { findCapturedTwin, linkTransaction } from "./payment-matching";
import { createTransaction, getTransactionById, updateTransaction } from "./transaction-service";

/** A transaction that repeats every month on the same day. */
export type Repeat = {
  id: number;
  type: TransactionType;
  amount: number;
  description: string | null;
  category: TransactionCategory | null;
  allocation_id: number | null;
  to_allocation_id: number | null;
  day_of_month: number;
  /** The next date it is due, YYYY-MM-DD. */
  next_due: string;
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

/** Midday on that date, local time, as stored in transactions. */
function dueInstant(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(y, m - 1, d, 12).toISOString();
}

/**
 * Makes a transaction repeat monthly from its own date: the next one is due
 * a month later, on the same day of the month.
 */
export async function repeatMonthly(txn: TransactionInterface): Promise<Repeat> {
  const at = new Date(txn.occurred_at);
  const day = at.getDate();
  const first = today(at);
  const db = await getDb();
  const res = await db.runAsync(
    `INSERT INTO recurring_transactions
       (type, amount, description, category, allocation_id, to_allocation_id, day_of_month, next_due)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    txn.type,
    txn.amount,
    txn.description,
    txn.category,
    txn.allocation_id,
    txn.to_allocation_id,
    day,
    nextMonthly(first, day),
  );
  await linkTransaction(txn.id, { recurring_id: res.lastInsertRowId });
  return (await getRepeat(res.lastInsertRowId))!;
}

export async function getRepeat(id: number): Promise<Repeat | null> {
  const db = await getDb();
  return db.getFirstAsync<Repeat>("SELECT * FROM recurring_transactions WHERE id = ?", id);
}

/** Every repeat still running, soonest due first. */
export async function getRepeats(): Promise<Repeat[]> {
  const db = await getDb();
  return db.getAllAsync<Repeat>(
    "SELECT * FROM recurring_transactions WHERE status = 'ACTIVE' ORDER BY next_due, id",
  );
}

/** Repeats due today or earlier, waiting to be recorded or skipped. */
export async function getDueRepeats(on = today()): Promise<Repeat[]> {
  return (await getRepeats()).filter((r) => r.next_due <= on);
}

/**
 * Records a due repeat on its due date, then moves it to next month. If the
 * bank's alert for it was already captured, that transaction is used instead
 * of adding a second one.
 */
export async function recordRepeat(id: number): Promise<TransactionInterface> {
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

/** Skips this month's one: nothing is recorded, and it is next due a month later. */
export async function skipRepeat(id: number): Promise<void> {
  const r = await getRepeat(id);
  if (r) await advance(r);
}

/** Stops it repeating. Transactions already recorded from it stay. */
export async function stopRepeat(id: number): Promise<void> {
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
    nextMonthly(r.next_due, r.day_of_month),
    r.id,
  );
}
