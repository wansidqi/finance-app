const mockStore = new Map<string, string>();
jest.mock("expo-secure-store", () => ({
  getItemAsync: async (k: string) => mockStore.get(k) ?? null,
  setItemAsync: async (k: string, v: string) => {
    mockStore.set(k, v);
  },
  deleteItemAsync: async (k: string) => {
    mockStore.delete(k);
  },
}));
jest.mock("expo-constants", () => ({ __esModule: true, default: { expoConfig: { extra: {} } } }));

import { isServerMode, setDataSource } from "../../data-source";
import {
  advanceOverdueRecurringReminders,
  createReminder,
  deleteReminder,
  getAllReminders,
  getReminderById,
  pauseReminder,
  updateReminder,
} from "../../reminder-service";
import { getReminderNotificationSettings, setReminderNotificationSettings } from "../../reminder-notification-settings-service";
import { clearLiveUser, registerLiveUser } from "../../live-auth";

const LIVE = process.env.LIVE_SERVER_URL;
const suite = LIVE ? describe : describe.skip;

suite("reminders against the live server (through the local service exports)", () => {
  beforeAll(async () => {
    process.env.EXPO_PUBLIC_DATA_API_URL = LIVE;
    await registerLiveUser(LIVE, "live-reminders-");
    await setDataSource("server");
    expect(isServerMode()).toBe(true);
  });
  afterAll(async () => {
    await setDataSource("device");
  });

  test("full reminder lifecycle", async () => {
    const due = new Date(Date.now() + 10 * 86400000).toISOString();
    const created = await createReminder({ name: "Rent", next_due_date: due, recurrence: "monthly", note: "flat" });
    expect(created).toMatchObject({ name: "Rent", recurrence: "monthly", status: "ACTIVE", note: "flat", notification_mode: "global", days_until_due: 10, is_overdue: false });
    expect(typeof created.id).toBe("number");

    expect((await getReminderById(created.id))?.name).toBe("Rent");
    expect(await getReminderById(999999)).toBeNull();

    const custom = await createReminder({ name: "Car", next_due_date: due, recurrence: "custom", recurrence_interval_days: 14, notification_mode: "custom", notification_offsets_days: [1, 5, 5], notification_hour: 7, notification_minute: 45 });
    expect(custom).toMatchObject({ recurrence_interval_days: 14, notification_mode: "custom", notification_offsets_days: [5, 1], notification_hour: 7, notification_minute: 45 });

    const updated = await updateReminder(created.id, { name: "Rent 2", note: null });
    expect(updated).toMatchObject({ name: "Rent 2", note: null });
    const back = await updateReminder(custom.id, { notification_mode: "global" });
    expect(back).toMatchObject({ notification_mode: "global", notification_offsets_days: null, notification_hour: null });
    await expect(updateReminder(999999, { name: "x" })).rejects.toThrow("reminder not found");

    const paused = await pauseReminder(created.id);
    expect(paused?.status).toBe("PAUSED");

    const all = await getAllReminders();
    expect(all.map((r) => r.id).sort()).toEqual([created.id, custom.id].sort());

    await expect(createReminder({ name: "", next_due_date: due })).rejects.toThrow("name is required");

    await deleteReminder(created.id);
    await deleteReminder(custom.id);
    expect(await getAllReminders()).toHaveLength(0);
  });

  test("an overdue recurring reminder rolls forward on the server", async () => {
    const past = new Date(Date.now() - 70 * 86400000).toISOString();
    const r = await createReminder({ name: "Old", next_due_date: past, recurrence: "weekly" });
    await advanceOverdueRecurringReminders();
    const rolled = (await getReminderById(r.id))!;
    expect(new Date(rolled.next_due_date).getTime()).toBeGreaterThan(Date.now() - 1000);
    expect(rolled.is_overdue).toBe(false);
    const one = await createReminder({ name: "Once", next_due_date: past, recurrence: "one_time" });
    const list = await getAllReminders();
    const o = list.find((x) => x.id === one.id)!;
    expect(o.next_due_date).toBe(past);
    expect(o.is_overdue).toBe(true);
  });

  test("notification settings", async () => {
    expect(await getReminderNotificationSettings()).toEqual({ mode: "default", offsets_days: [7, 3, 1, 0], hour: 9, minute: 0 });
    expect(await setReminderNotificationSettings("custom", [1, 14, 14], 20, 5)).toEqual({ mode: "custom", offsets_days: [14, 1], hour: 20, minute: 5 });
    expect(await getReminderNotificationSettings()).toEqual({ mode: "custom", offsets_days: [14, 1], hour: 20, minute: 5 });
    expect(await setReminderNotificationSettings("default", [], 0, 0)).toEqual({ mode: "default", offsets_days: [7, 3, 1, 0], hour: 9, minute: 0 });
  });
});
