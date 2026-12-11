import * as crud from "../../shared/crud";
import type { Row } from "../../shared/crud";
import { query, transaction } from "../../shared/db";
import type { Q } from "../../shared/db";
import { HttpError } from "../../shared/errors";
import { readInt, readNumber, readString } from "../../shared/validate";
import type { Body } from "../../shared/validate";
import { computeNextDueMs, daysUntilDue, RECURRENCES } from "./reminders.recurrence";
import { paymentRemindersTable, reminderNotificationSettingsTable } from "./reminders.model";

// Ported from mobile/local/reminder-service.ts and reminder-notification-settings-service.ts.
// All queries are scoped by userId. next_due_date / last_paid_date are business dates kept
// verbatim as strings (the device stores ISO timestamps there).

// A corrupted recurrence must not hang a request: cap the cycles one overdue reminder catches up.
const MAX_CATCH_UP_CYCLES = 1000;
const DEFAULT_OFFSETS = [7, 3, 1, 0];
const DEFAULT_HOUR = 9;
const DEFAULT_MINUTE = 0;

/** De-dupes, clamps to non-negative integers, sorts largest first; empty falls back to the defaults. */
export function sanitizeOffsets(offsets: number[]): number[] {
  const clean: number[] = [];
  for (const o of offsets) {
    const v = Math.max(0, Math.trunc(o));
    if (!clean.includes(v)) clean.push(v);
  }
  clean.sort((a, b) => b - a);
  return clean.length > 0 ? clean : DEFAULT_OFFSETS;
}

export function clampHour(h: number): number {
  return Math.min(23, Math.max(0, Math.trunc(h)));
}

export function clampMinute(m: number): number {
  return Math.min(59, Math.max(0, Math.trunc(m)));
}

function readOffsets(d: Body, k: string): number[] | null | undefined {
  const v = d[k];
  if (v === undefined) return undefined;
  if (v === null) return null;
  if (!Array.isArray(v)) throw new HttpError(400, k + " must be an array of numbers");
  const out: number[] = [];
  for (const item of v) {
    if (typeof item !== "number" || !Number.isFinite(item)) throw new HttpError(400, k + " must be an array of numbers");
    out.push(item);
  }
  return out;
}

export function isValidDate(v: string): boolean {
  return !Number.isNaN(new Date(v).getTime());
}

function checkDate(v: string, field: string): void {
  if (!isValidDate(v)) throw new HttpError(400, field + " must be a date");
}

/**
 * Rolls every overdue, ACTIVE, recurring reminder forward until it is no longer in the
 * past. One-time reminders are left alone. Handles being overdue by many cycles in one pass.
 */
export async function advanceOverdueRecurringReminders(userId: string, q: Q = query): Promise<void> {
  const now = new Date();
  const rows = (await q(
    "SELECT id, recurrence, recurrence_interval_days, next_due_date FROM payment_reminders WHERE user_id = ? AND status = 'ACTIVE' AND recurrence != 'one_time' AND next_due_date < ?",
    [userId, now.toISOString()],
  )) as Row[];
  for (const row of rows) {
    let due = new Date(row.next_due_date as string).getTime();
    if (Number.isNaN(due)) continue;
    for (let i = 0; i < MAX_CATCH_UP_CYCLES && due < now.getTime(); i++) {
      const next = computeNextDueMs(due, row.recurrence as string, row.recurrence_interval_days as number | null);
      if (next <= due) break;
      due = next;
    }
    await q("UPDATE payment_reminders SET next_due_date = ? WHERE id = ? AND user_id = ?", [new Date(due).toISOString(), row.id, userId]);
  }
}

function toDto(row: Row, now: Date): Row {
  const days = daysUntilDue(new Date(row.next_due_date as string).getTime(), now.getTime());
  let offsets: number[] | null = null;
  if (row.notification_mode === "custom" && row.notification_offsets_days !== null) {
    try {
      const parsed: unknown = JSON.parse(row.notification_offsets_days as string);
      if (Array.isArray(parsed)) offsets = sanitizeOffsets(parsed as number[]);
    } catch (e: unknown) {
      offsets = null;
    }
  }
  const active = row.status === "ACTIVE";
  row.notification_mode = row.notification_mode === "custom" ? "custom" : "global";
  row.notification_offsets_days = offsets;
  row.notification_hour = row.notification_hour === null ? null : clampHour(row.notification_hour as number);
  row.notification_minute = row.notification_minute === null ? null : clampMinute(row.notification_minute as number);
  row.days_until_due = days;
  row.is_overdue = active && days < 0;
  row.is_due_today = active && days === 0;
  return row;
}

export async function list(userId: string): Promise<Row[]> {
  await advanceOverdueRecurringReminders(userId);
  const rows = await crud.list(paymentRemindersTable, userId, "next_due_date ASC, id ASC");
  const now = new Date();
  return rows.map((r) => toDto(r, now));
}

export async function getById(userId: string, id: number, q: Q = query): Promise<Row | null> {
  const row = await crud.getById(paymentRemindersTable, userId, id, q);
  return row === null ? null : toDto(row, new Date());
}

interface NotifyFields {
  mode: string;
  offsets: string | null;
  hour: number | null;
  minute: number | null;
}

/** Per-reminder notification override; only the "custom" mode keeps offsets/time. */
function notifyFields(mode: string | null | undefined, d: Body): NotifyFields {
  const custom = mode === "custom";
  const offsets = readOffsets(d, "notification_offsets_days");
  const hour = readInt(d, "notification_hour");
  const minute = readInt(d, "notification_minute");
  return {
    mode: custom ? "custom" : "global",
    offsets: custom && offsets !== undefined && offsets !== null ? JSON.stringify(sanitizeOffsets(offsets)) : null,
    hour: custom && hour !== undefined && hour !== null ? clampHour(hour) : null,
    minute: custom && minute !== undefined && minute !== null ? clampMinute(minute) : null,
  };
}

function checkRecurrence(recurrence: string | null | undefined, interval: number | null | undefined): void {
  if (recurrence !== undefined && recurrence !== null && !RECURRENCES.includes(recurrence)) {
    throw new HttpError(400, "recurrence must be one of " + RECURRENCES.join(", "));
  }
  if (interval !== undefined && interval !== null && interval <= 0) {
    throw new HttpError(400, "recurrence_interval_days must be positive");
  }
}

function checkStatus(status: string | null | undefined): void {
  if (status !== undefined && status !== null && status !== "ACTIVE" && status !== "PAUSED" && status !== "COMPLETED") {
    throw new HttpError(400, "status must be ACTIVE, PAUSED or COMPLETED");
  }
}

/** Insert inside a caller's transaction (liabilities create their reminder with this). */
export async function createWithin(q: Q, userId: string, data: Body): Promise<Row | null> {
  const name = readString(data, "name");
  const due = readString(data, "next_due_date");
  if (name === undefined || name === null || name === "") throw new HttpError(400, "name is required");
  if (due === undefined || due === null || due === "") throw new HttpError(400, "next_due_date is required");
  checkDate(due, "next_due_date");
  const recurrence = readString(data, "recurrence");
  const interval = readInt(data, "recurrence_interval_days");
  checkRecurrence(recurrence, interval);
  const notify = notifyFields(readString(data, "notification_mode"), data);
  const stored: Body = {
    name,
    next_due_date: due,
    recurrence: recurrence === undefined || recurrence === null ? "monthly" : recurrence,
    recurrence_interval_days: interval === undefined ? null : interval,
    note: readString(data, "note") === undefined ? null : readString(data, "note"),
    category: readString(data, "category"),
    amount: readNumber(data, "amount"),
    status: "ACTIVE",
    notification_mode: notify.mode,
    notification_offsets_days: notify.offsets,
    notification_hour: notify.hour,
    notification_minute: notify.minute,
  };
  // Optional columns with defaults: leave them out rather than send undefined/null.
  if (stored.category === undefined || stored.category === null) delete stored.category;
  if (stored.amount === undefined || stored.amount === null) delete stored.amount;
  const row = await crud.create(paymentRemindersTable, userId, stored, q);
  return row === null ? null : toDto(row, new Date());
}

export async function create(userId: string, data: Body): Promise<Row | null> {
  // Offline outbox retry: a client_uuid already applied returns the existing row
  // (sync_dedup, written in this same transaction), so a lost ack never creates a duplicate.
  const uuidRead = readString(data, "client_uuid");
  const clientUuid = typeof uuidRead === "string" && uuidRead.trim() !== "" ? uuidRead : null;
  if (clientUuid !== null && clientUuid.length > 64) throw new HttpError(400, "client_uuid is too long (max 64)");
  if (clientUuid === null) return createWithin(query, userId, data);
  const id = (await transaction(async (q) => {
    const seen = (await q("SELECT entity_id FROM sync_dedup WHERE user_id = ? AND client_uuid = ? LIMIT 1", [userId, clientUuid])) as Row[];
    if (seen.length > 0) return seen[0].entity_id as number;
    const row = await createWithin(q, userId, data);
    const newId = row === null ? 0 : (row.id as number);
    await q("INSERT INTO sync_dedup (user_id, client_uuid, entity, entity_id) VALUES (?, ?, 'reminder', ?)", [userId, clientUuid, newId]);
    return newId;
  })) as number;
  return getById(userId, id);
}

/** Patch inside a caller's transaction. Null when the reminder does not exist. */
export async function updateWithin(q: Q, userId: string, id: number, data: Body): Promise<Row | null> {
  const existing = await getById(userId, id, q);
  if (existing === null) return null;
  const patch: Body = {};
  const name = readString(data, "name");
  if (name !== undefined) patch.name = name;
  const recurrence = readString(data, "recurrence");
  const interval = readInt(data, "recurrence_interval_days");
  checkRecurrence(recurrence, interval);
  if (recurrence !== undefined) patch.recurrence = recurrence;
  if (interval !== undefined) patch.recurrence_interval_days = interval;
  const due = readString(data, "next_due_date");
  if (due !== undefined && due !== null) checkDate(due, "next_due_date");
  if (due !== undefined) patch.next_due_date = due;
  const note = readString(data, "note");
  if (note !== undefined) patch.note = note;
  const status = readString(data, "status");
  checkStatus(status);
  if (status !== undefined) patch.status = status;
  const category = readString(data, "category");
  if (category !== undefined) patch.category = category;
  const amount = readNumber(data, "amount");
  if (amount !== undefined) patch.amount = amount;
  const mode = readString(data, "notification_mode");
  if (mode !== undefined) {
    const notify = notifyFields(mode, data);
    patch.notification_mode = notify.mode;
    patch.notification_offsets_days = notify.offsets;
    patch.notification_hour = notify.hour;
    patch.notification_minute = notify.minute;
  }
  await crud.update(paymentRemindersTable, userId, id, patch, q);
  return getById(userId, id, q);
}

export function update(userId: string, id: number, data: Body): Promise<Row | null> {
  return updateWithin(query, userId, id, data);
}

/** A liability may link to this reminder: clear that reference so it never dangles. */
export async function removeWithin(q: Q, userId: string, id: number): Promise<void> {
  await q("UPDATE liabilities SET reminder_id = NULL WHERE reminder_id = ? AND user_id = ?", [id, userId]);
  await crud.remove(paymentRemindersTable, userId, id, q);
}

export function remove(userId: string, id: number): Promise<void> {
  return removeWithin(query, userId, id);
}

function settingsDto(row: Row): Row {
  const custom = row.mode === "custom" && row.custom_offsets_days !== null;
  if (!custom) return { mode: "default", offsets_days: DEFAULT_OFFSETS, hour: DEFAULT_HOUR, minute: DEFAULT_MINUTE };
  let offsets = DEFAULT_OFFSETS;
  try {
    const parsed: unknown = JSON.parse(row.custom_offsets_days as string);
    if (Array.isArray(parsed)) offsets = parsed as number[];
  } catch (e: unknown) {
    offsets = DEFAULT_OFFSETS;
  }
  return {
    mode: "custom",
    offsets_days: sanitizeOffsets(offsets),
    hour: row.custom_hour === null ? DEFAULT_HOUR : clampHour(row.custom_hour as number),
    minute: row.custom_minute === null ? DEFAULT_MINUTE : clampMinute(row.custom_minute as number),
  };
}

export async function getReminderNotificationSettings(userId: string): Promise<Row> {
  return settingsDto(await crud.getSingleton(reminderNotificationSettingsTable, userId));
}

export async function putReminderNotificationSettings(userId: string, data: Body): Promise<Row> {
  const mode = readString(data, "mode");
  if (mode !== "default" && mode !== "custom") throw new HttpError(400, "mode must be default or custom");
  const offsets = readOffsets(data, "offsets_days");
  const hour = readInt(data, "hour");
  const minute = readInt(data, "minute");
  const custom = mode === "custom";
  await crud.putSingleton(reminderNotificationSettingsTable, userId, {
    mode,
    custom_offsets_days: custom ? JSON.stringify(sanitizeOffsets(offsets === undefined || offsets === null ? [] : offsets)) : null,
    custom_hour: custom ? clampHour(hour === undefined || hour === null ? DEFAULT_HOUR : hour) : null,
    custom_minute: custom ? clampMinute(minute === undefined || minute === null ? DEFAULT_MINUTE : minute) : null,
  });
  return getReminderNotificationSettings(userId);
}
