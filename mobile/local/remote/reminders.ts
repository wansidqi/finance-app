import type {
  ReminderInterface,
  ReminderNotificationSettingsInterface,
} from "@/interface/reminder";
import { daysUntilDue } from "../reminder-recurrence";
import { ServerApiError, serverDelete, serverGet, serverPatch, serverPost, serverPut } from "../server-api";

// Server-mode implementations of local/reminder-service.ts and
// local/reminder-notification-settings-service.ts (same names, same return types).

const num = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));

/**
 * Server row -> device ReminderInterface. The server's extra columns (category, amount, string
 * user_id) are dropped. The derived day counts are recomputed here against the phone's clock,
 * exactly as the device does, so "overdue" never depends on the server's timezone.
 */
export function mapReminder(row: any, now: Date = new Date()): ReminderInterface {
  const days = daysUntilDue(new Date(row.next_due_date), now);
  const active = row.status === "ACTIVE";
  return {
    id: Number(row.id),
    user_id: undefined,
    name: row.name,
    recurrence: row.recurrence,
    recurrence_interval_days: num(row.recurrence_interval_days),
    next_due_date: row.next_due_date,
    last_paid_date: row.last_paid_date ?? null,
    note: row.note ?? null,
    status: row.status,
    notification_mode: row.notification_mode === "custom" ? "custom" : "global",
    notification_offsets_days: Array.isArray(row.notification_offsets_days) ? row.notification_offsets_days.map(Number) : null,
    notification_hour: num(row.notification_hour),
    notification_minute: num(row.notification_minute),
    days_until_due: days,
    is_overdue: active && days < 0,
    is_due_today: active && days === 0,
    created_at: row.created_at,
    updated_at: row.updated_at ?? undefined,
  };
}

/** The server rolls overdue recurring reminders forward whenever it lists them, so listing is the roll. */
export async function advanceOverdueRecurringReminders(): Promise<void> {
  await serverGet("/api/reminders");
}

export async function getAllReminders(): Promise<ReminderInterface[]> {
  const rows = await serverGet<any[]>("/api/reminders");
  const now = new Date();
  return rows.map((r) => mapReminder(r, now));
}

export async function getReminderById(id: number): Promise<ReminderInterface | null> {
  try {
    return mapReminder(await serverGet(`/api/reminders/${id}`));
  } catch (err) {
    if (err instanceof ServerApiError && err.status === 404) return null;
    throw err;
  }
}

function writableFields(data: Partial<ReminderInterface>): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  if (data.name !== undefined) body.name = data.name;
  if (data.recurrence !== undefined) body.recurrence = data.recurrence;
  if (data.recurrence_interval_days !== undefined) body.recurrence_interval_days = data.recurrence_interval_days;
  if (data.next_due_date !== undefined) body.next_due_date = data.next_due_date;
  if (data.note !== undefined) body.note = data.note;
  if (data.status !== undefined) body.status = data.status;
  if (data.notification_mode !== undefined) {
    body.notification_mode = data.notification_mode === "custom" ? "custom" : "global";
    body.notification_offsets_days = data.notification_offsets_days ?? null;
    body.notification_hour = data.notification_hour ?? null;
    body.notification_minute = data.notification_minute ?? null;
  }
  return body;
}

export async function createReminder(
  data: Partial<ReminderInterface> & {
    /** Offline outbox id set by the flush path; the server dedups retries on it. */
    client_uuid?: string;
  },
): Promise<ReminderInterface> {
  if (!data.name) throw new Error("name is required");
  if (!data.next_due_date) throw new Error("next_due_date is required");
  const body = writableFields({
    ...data,
    notification_mode: data.notification_mode === "custom" ? "custom" : "global",
  });
  if (body.recurrence === undefined) body.recurrence = "monthly";
  if (data.client_uuid) body.client_uuid = data.client_uuid;
  return mapReminder(await serverPost("/api/reminders", body));
}

export async function updateReminder(id: number, data: Partial<ReminderInterface>): Promise<ReminderInterface | null> {
  try {
    return mapReminder(await serverPatch(`/api/reminders/${id}`, writableFields(data)));
  } catch (err) {
    if (err instanceof ServerApiError && err.status === 404) throw new Error("reminder not found");
    throw err;
  }
}

export async function deleteReminder(id: number): Promise<void> {
  await serverDelete(`/api/reminders/${id}`);
}

export async function pauseReminder(id: number): Promise<ReminderInterface | null> {
  return updateReminder(id, { status: "PAUSED" });
}

// ------------------------------------------------------- notification settings

export async function getReminderNotificationSettings(): Promise<ReminderNotificationSettingsInterface> {
  const s = await serverGet<any>("/api/reminders/notification-settings");
  return { mode: s.mode === "custom" ? "custom" : "default", offsets_days: (s.offsets_days as unknown[]).map(Number), hour: Number(s.hour), minute: Number(s.minute) };
}

export async function setReminderNotificationSettings(
  mode: "default" | "custom",
  offsetsDays: number[],
  hour: number,
  minute: number,
): Promise<ReminderNotificationSettingsInterface> {
  await serverPut("/api/reminders/notification-settings", { mode, offsets_days: offsetsDays, hour, minute });
  return getReminderNotificationSettings();
}
