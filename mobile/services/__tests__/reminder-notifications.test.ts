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
jest.mock("expo-constants", () => ({
  __esModule: true,
  default: { deviceName: "Test Phone", expoConfig: { extra: {} } },
}));

let mockUuidCounter = 0;
jest.mock("expo-crypto", () => ({ randomUUID: () => `uuid-${++mockUuidCounter}` }));

let mockScheduled: { identifier: string }[] = [];
jest.mock("expo-notifications", () => ({
  setNotificationHandler: jest.fn(),
  getPermissionsAsync: jest.fn(async () => ({ granted: true })),
  requestPermissionsAsync: jest.fn(async () => ({ granted: true })),
  setNotificationChannelAsync: jest.fn(async () => {}),
  getAllScheduledNotificationsAsync: jest.fn(async () => mockScheduled),
  cancelScheduledNotificationAsync: jest.fn(async () => {}),
  scheduleNotificationAsync: jest.fn(async () => {}),
  SchedulableTriggerInputTypes: { DAILY: "daily", DATE: "date" },
  AndroidImportance: { HIGH: 4 },
}));

jest.mock("@/local/reminder-notification-settings-service", () => ({
  getReminderNotificationSettings: jest.fn(async () => ({
    mode: "default",
    offsets_days: [0],
    hour: 9,
    minute: 0,
  })),
}));

import * as Notifications from "expo-notifications";
import type { ReminderInterface } from "@/interface/reminder";
import { getOrCreateDeviceId } from "@/local/device-identity";
import { setNotifyOverride } from "../device-registration";
import { syncReminderNotifications } from "../reminder-notifications";

const mockNotifications = Notifications as unknown as {
  getPermissionsAsync: jest.Mock;
  getAllScheduledNotificationsAsync: jest.Mock;
  cancelScheduledNotificationAsync: jest.Mock;
  scheduleNotificationAsync: jest.Mock;
};

function makeReminder(): ReminderInterface {
  return {
    id: 1,
    name: "Rent",
    recurrence: "monthly",
    recurrence_interval_days: 1,
    next_due_date: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
    last_paid_date: null,
    note: null,
    status: "ACTIVE",
    notification_mode: "global",
    notification_offsets_days: null,
    notification_hour: null,
    notification_minute: null,
    days_until_due: 7,
    is_overdue: false,
    is_due_today: false,
  };
}

let myDeviceId: string;

function seedOwnership(ownerDeviceId: string | null) {
  mockStore.set(
    "notification_ownership_cache",
    JSON.stringify({ ownerDeviceId, devices: [], at: Date.now() }),
  );
}

beforeEach(async () => {
  mockStore.clear();
  mockScheduled = [{ identifier: "payment-reminder-due-1-0" }, { identifier: "zakat-haul-9" }];
  jest.clearAllMocks();
  myDeviceId = await getOrCreateDeviceId();
});

test("not the owner (auto): cancels only its own prefix, schedules nothing, never asks permissions", async () => {
  await setNotifyOverride("auto");
  seedOwnership("other-device");

  await syncReminderNotifications([makeReminder()]);

  expect(mockNotifications.cancelScheduledNotificationAsync.mock.calls).toEqual([
    ["payment-reminder-due-1-0"],
  ]);
  expect(mockNotifications.scheduleNotificationAsync).not.toHaveBeenCalled();
  expect(mockNotifications.getPermissionsAsync).not.toHaveBeenCalled();
});

test("the owner (auto): cancels the stale prefix, then schedules", async () => {
  await setNotifyOverride("auto");
  seedOwnership(myDeviceId);

  await syncReminderNotifications([makeReminder()]);

  expect(mockNotifications.cancelScheduledNotificationAsync.mock.calls).toEqual([
    ["payment-reminder-due-1-0"],
  ]);
  expect(mockNotifications.scheduleNotificationAsync).toHaveBeenCalledTimes(1);
  expect(mockNotifications.scheduleNotificationAsync.mock.calls[0][0].identifier).toBe(
    "payment-reminder-due-1-0",
  );
  expect(mockNotifications.getPermissionsAsync).toHaveBeenCalled();
});

test("override On beats another device being owner", async () => {
  await setNotifyOverride("on");
  seedOwnership("other-device");

  await syncReminderNotifications([makeReminder()]);

  expect(mockNotifications.scheduleNotificationAsync).toHaveBeenCalledTimes(1);
});

test("override Off beats being the owner: cancels prefix, schedules nothing", async () => {
  await setNotifyOverride("off");
  seedOwnership(myDeviceId);

  await syncReminderNotifications([makeReminder()]);

  expect(mockNotifications.cancelScheduledNotificationAsync.mock.calls).toEqual([
    ["payment-reminder-due-1-0"],
  ]);
  expect(mockNotifications.scheduleNotificationAsync).not.toHaveBeenCalled();
  expect(mockNotifications.getPermissionsAsync).not.toHaveBeenCalled();
});

test("auto with no cached ownership defaults to scheduling on this device", async () => {
  await setNotifyOverride("auto");
  expect(mockStore.has("notification_ownership_cache")).toBe(false);

  await syncReminderNotifications([makeReminder()]);

  expect(mockNotifications.scheduleNotificationAsync).toHaveBeenCalledTimes(1);
});
