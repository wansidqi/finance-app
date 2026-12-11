jest.mock("expo-secure-store", () => ({
  getItemAsync: async () => null,
  setItemAsync: async () => {},
  deleteItemAsync: async () => {},
}));
jest.mock("expo-constants", () => ({ __esModule: true, default: { expoConfig: { extra: {} } } }));

import {
  advanceOverdueRecurringReminders,
  createReminder,
  deleteReminder,
  getAllReminders,
  getReminderById,
  getReminderNotificationSettings,
  pauseReminder,
  setReminderNotificationSettings,
  updateReminder,
} from "../reminders";
import { setServerSession } from "../../server-session";

type Call = { url: string; method: string; body: any };
let calls: Call[];
let responder: (c: Call) => { status?: number; json?: any };

beforeEach(async () => {
  await setServerSession({ token: "k", userId: "u_1", email: "me@example.com" });
  process.env.EXPO_PUBLIC_DATA_API_URL = "http://srv:3000";
  calls = [];
  responder = () => ({ json: {} });
  (global as any).fetch = jest.fn(async (url: string, init: any) => {
    const c = { url: url.replace("http://srv:3000", ""), method: init.method, body: init.body ? JSON.parse(init.body) : undefined };
    calls.push(c);
    const r = responder(c);
    const status = r.status ?? 200;
    return { status, ok: status < 400, text: async () => (r.json === undefined ? "" : JSON.stringify(r.json)) };
  });
});

const future = new Date(Date.now() + 5 * 86400000).toISOString();
const serverRow = (over: any = {}) => ({
  id: 3, user_id: "u", name: "Rent", category: "other", amount: 0, recurrence: "monthly", recurrence_interval_days: null,
  next_due_date: future, last_paid_date: null, note: null, status: "ACTIVE", notification_mode: "global",
  notification_offsets_days: null, notification_hour: null, notification_minute: null, days_until_due: 99, is_overdue: true, is_due_today: true,
  created_at: "2026-01-01T00:00:00.000Z", updated_at: "2026-01-02T00:00:00.000Z", ...over,
});

test("getAllReminders maps to device shape and recomputes derived days on the phone clock", async () => {
  responder = () => ({ json: [serverRow()] });
  const list = await getAllReminders();
  expect(calls[0]).toMatchObject({ url: "/api/reminders", method: "GET" });
  expect(list[0]).toEqual({
    id: 3, user_id: undefined, name: "Rent", recurrence: "monthly", recurrence_interval_days: null, next_due_date: future,
    last_paid_date: null, note: null, status: "ACTIVE", notification_mode: "global", notification_offsets_days: null,
    notification_hour: null, notification_minute: null, days_until_due: 5, is_overdue: false, is_due_today: false,
    created_at: "2026-01-01T00:00:00.000Z", updated_at: "2026-01-02T00:00:00.000Z",
  });
  expect(Object.keys(list[0])).not.toContain("category");
});

test("overdue flag follows the phone clock and only for ACTIVE", async () => {
  const past = new Date(Date.now() - 3 * 86400000).toISOString();
  responder = () => ({ json: [serverRow({ next_due_date: past }), serverRow({ id: 4, next_due_date: past, status: "PAUSED" })] });
  const [a, b] = await getAllReminders();
  expect(a.is_overdue).toBe(true);
  expect(b.is_overdue).toBe(false);
});

test("getReminderById returns null on 404 and rethrows others", async () => {
  responder = () => ({ status: 404, json: { error: "payment_reminders not found" } });
  expect(await getReminderById(9)).toBeNull();
  expect(calls[0].url).toBe("/api/reminders/9");
  responder = () => ({ status: 500, json: { error: "boom" } });
  await expect(getReminderById(9)).rejects.toThrow("boom");
});

test("createReminder validates then posts the custom notification fields", async () => {
  await expect(createReminder({ next_due_date: future })).rejects.toThrow("name is required");
  await expect(createReminder({ name: "x" })).rejects.toThrow("next_due_date is required");
  expect(calls).toHaveLength(0);
  responder = () => ({ status: 201, json: serverRow({ notification_mode: "custom", notification_offsets_days: [3, 1], notification_hour: 8, notification_minute: 30 }) });
  const r = await createReminder({ name: "Rent", next_due_date: future, notification_mode: "custom", notification_offsets_days: [3, 1], notification_hour: 8, notification_minute: 30 });
  expect(calls[0]).toMatchObject({ url: "/api/reminders", method: "POST" });
  expect(calls[0].body).toEqual({
    name: "Rent", next_due_date: future, recurrence: "monthly", notification_mode: "custom",
    notification_offsets_days: [3, 1], notification_hour: 8, notification_minute: 30,
  });
  expect(r.notification_offsets_days).toEqual([3, 1]);
  expect(r.notification_hour).toBe(8);
});

test("createReminder defaults the mode to global", async () => {
  responder = () => ({ status: 201, json: serverRow() });
  await createReminder({ name: "A", next_due_date: future, recurrence: "weekly" });
  expect(calls[0].body).toMatchObject({ recurrence: "weekly", notification_mode: "global" });
});

test("updateReminder patches only given fields; 404 becomes 'reminder not found'", async () => {
  responder = () => ({ json: serverRow({ status: "PAUSED" }) });
  const r = await updateReminder(3, { status: "PAUSED", note: null });
  expect(calls[0]).toMatchObject({ url: "/api/reminders/3", method: "PATCH", body: { status: "PAUSED", note: null } });
  expect(r?.status).toBe("PAUSED");
  responder = () => ({ status: 404, json: { error: "payment_reminders not found" } });
  await expect(updateReminder(3, { name: "x" })).rejects.toThrow("reminder not found");
});

test("pauseReminder and deleteReminder", async () => {
  responder = () => ({ json: serverRow({ status: "PAUSED" }) });
  await pauseReminder(3);
  expect(calls[0].body).toEqual({ status: "PAUSED" });
  responder = () => ({ status: 204 });
  await deleteReminder(3);
  expect(calls[1]).toMatchObject({ url: "/api/reminders/3", method: "DELETE" });
});

test("advanceOverdueRecurringReminders lists so the server rolls them", async () => {
  responder = () => ({ json: [] });
  await advanceOverdueRecurringReminders();
  expect(calls[0]).toMatchObject({ url: "/api/reminders", method: "GET" });
});

test("notification settings get and set", async () => {
  responder = () => ({ json: { mode: "default", offsets_days: [7, 3, 1, 0], hour: 9, minute: 0 } });
  expect(await getReminderNotificationSettings()).toEqual({ mode: "default", offsets_days: [7, 3, 1, 0], hour: 9, minute: 0 });
  calls = [];
  responder = (c) => (c.method === "PUT" ? { json: {} } : { json: { mode: "custom", offsets_days: [5, 2], hour: 20, minute: 15 } });
  const s = await setReminderNotificationSettings("custom", [2, 5], 20, 15);
  expect(calls[0]).toMatchObject({ url: "/api/reminders/notification-settings", method: "PUT", body: { mode: "custom", offsets_days: [2, 5], hour: 20, minute: 15 } });
  expect(calls[1].method).toBe("GET");
  expect(s).toEqual({ mode: "custom", offsets_days: [5, 2], hour: 20, minute: 15 });
});
