import * as crud from "../../shared/crud";
import type { Row } from "../../shared/crud";
import { query, transaction } from "../../shared/db";
import type { Q } from "../../shared/db";
import { HttpError } from "../../shared/errors";
import { readBool, readInt, readNumber, readString } from "../../shared/validate";
import type { Body } from "../../shared/validate";
import { getLinkableAccounts } from "../capture/capture.accounts";
import { findCapturedTwin, linkTransaction } from "../capture/capture.matching";
import { createWithin as createTransactionWithin, getById as getTransaction, readDeviceId, updateWithin as updateTransactionWithin } from "../transactions/transactions.service";
import { recurringTransactionsTable } from "./recurring.model";

// Ported from mobile/local/recurring-service.ts. A repeat is a transaction that comes back
// every day, week (same weekday) or month (same day, clamped to short months). Dates are
// plain YYYY-MM-DD strings. The server has no user timezone: "today" is the client's
// X-Today header (YYYY-MM-DD), else the UTC date; a repeat is recorded at midday UTC.

const FREQUENCIES = ["DAILY", "WEEKLY", "MONTHLY"];
const DAY_MS = 86400000;
const MAX_MISSED = 1000;

function pad(n: number): string {
  return n < 10 ? "0" + String(n) : String(n);
}

function ymd(y: number, m: number, d: number): string {
  return String(y) + "-" + pad(m) + "-" + pad(d);
}

function validDate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const t = Date.UTC(Number(s.slice(0, 4)), Number(s.slice(5, 7)) - 1, Number(s.slice(8, 10)));
  const back = new Date(t);
  return ymd(back.getUTCFullYear(), back.getUTCMonth() + 1, back.getUTCDate()) === s;
}

export function todayUtc(): string {
  const n = new Date();
  return ymd(n.getUTCFullYear(), n.getUTCMonth() + 1, n.getUTCDate());
}

/** The same day next month; a 31st falls on the month's last day when it is shorter. */
export function nextMonthly(date: string, day: number): string {
  const y = Number(date.slice(0, 4));
  const m = Number(date.slice(5, 7));
  const ny = m === 12 ? y + 1 : y;
  const nm = m === 12 ? 1 : m + 1;
  const last = new Date(Date.UTC(ny, nm, 0)).getUTCDate();
  return ymd(ny, nm, Math.min(day, last));
}

function addDays(date: string, days: number): string {
  const t = Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10))) + days * DAY_MS;
  const d = new Date(t);
  return ymd(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

export function nextDue(date: string, frequency: string, day: number): string {
  if (frequency === "DAILY") return addDays(date, 1);
  if (frequency === "WEEKLY") return addDays(date, 7);
  return nextMonthly(date, day);
}

/** How many of a repeat's dates have come (on or before `on`) and are still waiting. */
export function missedCount(next: string, frequency: string, day: number, on: string): number {
  let n = 0;
  let d = next;
  while (d <= on && n < MAX_MISSED) {
    n++;
    d = nextDue(d, frequency, day);
  }
  return n;
}

function today(on: string | undefined): string {
  if (on === undefined) return todayUtc();
  if (!validDate(on)) throw new HttpError(400, "X-Today must be YYYY-MM-DD");
  return on;
}

/** Every repeat still running, soonest due first. */
export async function list(userId: string): Promise<Row[]> {
  return (await query("SELECT * FROM recurring_transactions WHERE user_id = ? AND status = 'ACTIVE' ORDER BY next_due, id", [userId]).then((r) => (r as Row[]).map((x) => crud.shape(recurringTransactionsTable, x))));
}

/** Repeats due today or earlier, waiting to be recorded or skipped. */
export async function due(userId: string, on: string | undefined): Promise<Row[]> {
  const day = today(on);
  return (await list(userId)).filter((r) => (r.next_due as string) <= day);
}

export function getById(userId: string, id: number, q: Q = query): Promise<Row | null> {
  return crud.getById(recurringTransactionsTable, userId, id, q);
}

/**
 * Makes an existing transaction repeat from its own date: the next one is due a day, a week
 * or a month later (a month keeps the same day of the month).
 */
export async function create(userId: string, data: Body, offsetMinutes: number = 0): Promise<Row | null> {
  const txnId = readInt(data, "transaction_id");
  if (txnId === undefined || txnId === null) throw new HttpError(400, "transaction_id is required");
  const freq = readString(data, "frequency");
  const frequency = freq === undefined || freq === null ? "MONTHLY" : freq;
  if (!FREQUENCIES.includes(frequency)) throw new HttpError(400, "frequency must be DAILY, WEEKLY or MONTHLY");
  // Offline outbox retry: a client_uuid already applied returns the existing row
  // (sync_dedup, written in this same transaction), so a lost ack never creates a duplicate.
  const uuidRead = readString(data, "client_uuid");
  const clientUuid = typeof uuidRead === "string" && uuidRead.trim() !== "" ? uuidRead : null;
  if (clientUuid !== null && clientUuid.length > 64) throw new HttpError(400, "client_uuid is too long (max 64)");
  const txn = await getTransaction(userId, txnId);
  if (txn === null) throw new HttpError(404, "transaction not found");
  const at = txn.occurred_at as string;
  // The repeat's day follows the phone's calendar, not UTC: shift the stored instant by the offset first.
  const shifted = Date.UTC(Number(at.slice(0, 4)), Number(at.slice(5, 7)) - 1, Number(at.slice(8, 10)), Number(at.slice(11, 13)), Number(at.slice(14, 16))) + offsetMinutes * 60000;
  const sd = new Date(shifted);
  const first = ymd(sd.getUTCFullYear(), sd.getUTCMonth() + 1, sd.getUTCDate());
  const day = Number(first.slice(8, 10));
  const id = (await transaction(async (q) => {
    if (clientUuid !== null) {
      const seen = (await q("SELECT entity_id FROM sync_dedup WHERE user_id = ? AND client_uuid = ? LIMIT 1", [userId, clientUuid])) as Row[];
      if (seen.length > 0) return seen[0].entity_id as number;
    }
    const row = await crud.create(recurringTransactionsTable, userId, {
      type: txn.type,
      amount: txn.amount,
      description: txn.description,
      category: txn.category,
      allocation_id: txn.allocation_id,
      to_allocation_id: txn.to_allocation_id,
      day_of_month: day,
      frequency,
      next_due: nextDue(first, frequency, day),
      status: "ACTIVE",
    }, q);
    const newId = row === null ? 0 : (row.id as number);
    await q("UPDATE transactions SET recurring_id = ? WHERE id = ? AND user_id = ?", [newId, txnId, userId]);
    if (clientUuid !== null) {
      await q("INSERT INTO sync_dedup (user_id, client_uuid, entity, entity_id) VALUES (?, ?, 'repeat', ?)", [userId, clientUuid, newId]);
    }
    return newId;
  })) as number;
  return getById(userId, id);
}

async function advance(q: Q, userId: string, r: Row): Promise<void> {
  await q("UPDATE recurring_transactions SET next_due = ? WHERE id = ? AND user_id = ?", [
    nextDue(r.next_due as string, r.frequency as string, r.day_of_month as number),
    r.id,
    userId,
  ]);
}

/**
 * Records a repeat on its due date (midday UTC), then moves it to the next one. Null if it does not exist.
 * Like the device (recurring-service.ts: getRepeat has no status filter and advance() only moves
 * next_due), a STOPPED repeat may still be recorded: the transaction is created and next_due
 * advances one step, but status stays STOPPED, so the repeat remains excluded from list/due.
 */
export async function record(userId: string, id: number, data: Body = {}): Promise<Row | null> {
  // Offline outbox retry: a client_uuid already applied returns its transaction as-is.
  const uuidRead = readString(data, "client_uuid");
  const clientUuid = typeof uuidRead === "string" && uuidRead.trim() !== "" ? uuidRead : null;
  if (clientUuid !== null && clientUuid.length > 64) throw new HttpError(400, "client_uuid is too long (max 64)");
  const deviceId = readDeviceId(data); // duplicate soft-flag origin, stamped by createWithin on the recorded transaction
  const probe = await getById(userId, id);
  if (probe === null) return null;
  const txnId = (await transaction(async (q) => {
    // Read under the lock: a second phone recording the same date waits, then sees the repeat already moved on.
    const r = await crud.getById(recurringTransactionsTable, userId, id, q, true);
    if (r === null) throw new HttpError(404, "repeat not found");
    if (clientUuid !== null) {
      const seen = (await q("SELECT entity_id FROM sync_dedup WHERE user_id = ? AND client_uuid = ? LIMIT 1", [userId, clientUuid])) as Row[];
      if (seen.length > 0) return seen[0].entity_id as number;
    }
    if (r.next_due !== probe.next_due) throw new HttpError(409, "This repeat was just recorded");
    const at = (r.next_due as string) + "T12:00:00.000Z";
    const assetOf = new Map<number, number>();
    for (const l of await getLinkableAccounts(userId, q)) assetOf.set(l.allocation_id, l.asset_id);
    const asset = r.allocation_id === null ? null : (assetOf.get(r.allocation_id as number) ?? null);
    const toAsset = r.to_allocation_id === null ? null : (assetOf.get(r.to_allocation_id as number) ?? null);
    // The bank's alert for this payment may already be captured: it becomes the repeat's transaction.
    const twin = await findCapturedTwin(q, userId, { type: r.type as string, amount: r.amount as number, asset, toAsset, around: at });
    const fields: Body = {
      type: r.type,
      amount: r.amount,
      description: r.description,
      category: r.type === "transfer" ? null : r.category,
      allocation_id: r.allocation_id,
      to_allocation_id: r.type === "transfer" ? r.to_allocation_id : null,
      device_id: deviceId,
    };
    let newId: number;
    if (twin !== null) {
      newId = twin.id as number;
      // Keep the account the alert found if the repeat has none.
      if (r.allocation_id === null) fields.allocation_id = twin.allocation_id;
      fields.occurred_at = twin.occurred_at;
      await updateTransactionWithin(q, userId, newId, fields);
      await linkTransaction(q, userId, newId, { liability_id: null, recurring_id: id });
    } else {
      fields.occurred_at = at;
      newId = await createTransactionWithin(q, userId, fields, null, id);
    }
    await advance(q, userId, r);
    if (clientUuid !== null) {
      await q("INSERT INTO sync_dedup (user_id, client_uuid, entity, entity_id) VALUES (?, ?, 'repeatRecord', ?)", [userId, clientUuid, newId]);
    }
    return newId;
  })) as number;
  return getTransaction(userId, txnId);
}

/** Skips the due one: nothing is recorded. With `all`, every date that has come and still waits is skipped. */
export async function skip(userId: string, id: number, data: Body, on: string | undefined): Promise<Row | null> {
  const probe = await getById(userId, id);
  if (probe === null) return null;
  const all = readBool(data, "all") === true;
  const asOf = today(on);
  await transaction(async (q) => {
    const r = await crud.getById(recurringTransactionsTable, userId, id, q, true);
    if (r === null) throw new HttpError(404, "repeat not found");
    // No status check (device parity): skipping a stopped repeat just advances next_due; status is untouched.
    if (r.next_due !== probe.next_due) throw new HttpError(409, "This repeat was just skipped or recorded");
    const count = all ? missedCount(r.next_due as string, r.frequency as string, r.day_of_month as number, asOf) : 1;
    let next = r.next_due as string;
    for (let i = 0; i < Math.max(1, count); i++) next = nextDue(next, r.frequency as string, r.day_of_month as number);
    await q("UPDATE recurring_transactions SET next_due = ? WHERE id = ? AND user_id = ?", [next, id, userId]);
  });
  return getById(userId, id);
}

const TRANSACTION_TYPES = ["income", "expense", "transfer"];

/**
 * Changes a running repeat's fields. The day of the month follows `next_due` (a monthly repeat
 * keeps that day). A repeat that was recorded or skipped since it was read is refused, so an
 * edit never silently undoes a move another phone just made.
 */
export async function update(userId: string, id: number, data: Body): Promise<Row | null> {
  const probe = await getById(userId, id);
  if (probe === null) return null;

  const fields: Body = {};
  const type = readString(data, "type");
  if (type !== undefined) {
    if (type === null || !TRANSACTION_TYPES.includes(type)) throw new HttpError(400, "type must be income, expense or transfer");
    fields.type = type;
  }
  const amount = readNumber(data, "amount");
  if (amount !== undefined) {
    if (amount === null || amount <= 0) throw new HttpError(400, "amount must be greater than zero");
    fields.amount = amount;
  }
  const description = readString(data, "description");
  if (description !== undefined) fields.description = description === null ? null : description.trim() || null;
  const category = readString(data, "category");
  if (category !== undefined) fields.category = category === null || category === "" ? null : category;
  const allocationId = readInt(data, "allocation_id");
  if (allocationId !== undefined) fields.allocation_id = allocationId;
  const toAllocationId = readInt(data, "to_allocation_id");
  if (toAllocationId !== undefined) fields.to_allocation_id = toAllocationId;
  const frequency = readString(data, "frequency");
  if (frequency !== undefined) {
    if (frequency === null || !FREQUENCIES.includes(frequency)) throw new HttpError(400, "frequency must be DAILY, WEEKLY or MONTHLY");
    fields.frequency = frequency;
  }
  const nextDueDate = readString(data, "next_due");
  if (nextDueDate !== undefined) {
    if (nextDueDate === null || !validDate(nextDueDate)) throw new HttpError(400, "next_due must be YYYY-MM-DD");
    fields.next_due = nextDueDate;
    fields.day_of_month = Number(nextDueDate.slice(8, 10));
  }

  // A transfer keeps only its two lines; anything else drops the To line and keeps its category.
  const finalType = (fields.type as string | undefined) ?? (probe.type as string);
  if (finalType === "transfer" && fields.category === undefined) fields.category = null;
  if (finalType !== "transfer" && fields.to_allocation_id === undefined) fields.to_allocation_id = null;
  const finalFrom = fields.allocation_id !== undefined ? (fields.allocation_id as number | null) : (probe.allocation_id as number | null);
  const finalTo =
    fields.to_allocation_id !== undefined ? (fields.to_allocation_id as number | null) : (probe.to_allocation_id as number | null);
  if (finalType === "transfer" && finalFrom !== null && finalFrom === finalTo) {
    throw new HttpError(400, "A transfer needs two different lines.");
  }

  await transaction(async (q) => {
    const r = await crud.getById(recurringTransactionsTable, userId, id, q, true);
    if (r === null) throw new HttpError(404, "repeat not found");
    // No status check (device parity): editing a stopped repeat changes its fields; status is untouched.
    if (r.next_due !== probe.next_due) throw new HttpError(409, "This repeat was just recorded or skipped");
    await crud.update(recurringTransactionsTable, userId, id, fields, q);
  });
  return getById(userId, id);
}

/** Stops it repeating. Transactions already recorded from it stay. */
export async function stop(userId: string, id: number): Promise<Row | null> {
  const r = await getById(userId, id);
  if (r === null) return null;
  await query("UPDATE recurring_transactions SET status = 'STOPPED' WHERE id = ? AND user_id = ?", [id, userId]);
  return getById(userId, id);
}
