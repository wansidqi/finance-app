import { ReminderInterface } from "@/interface/reminder";
import { getOrCreateDeviceId } from "@/local/device-identity";
import { getReminderNotificationSettings } from "@/local/reminder-notification-settings-service";
import * as Notifications from "expo-notifications";
import {
  cancelNotificationsWithPrefix,
  ensureAndroidChannel,
  ensureNotificationPermissions,
} from "./notifications-core";
import { getCachedOwnership, getNotifyOverride, shouldNotifyOnThisDevice } from "./device-registration";

const NOTIFICATION_PREFIX = "payment-reminder-due-";
const ANDROID_CHANNEL_ID = "payment-reminders";

async function ensureChannel() {
  await ensureAndroidChannel({
    id: ANDROID_CHANNEL_ID,
    name: "Reminders",
    color: "#f59e0b",
  });
}

function reminderContent(reminder: ReminderInterface, offsetDays: number) {
  const dueDateLabel = new Date(reminder.next_due_date).toLocaleDateString("en-MY", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });

  const title =
    offsetDays === 0
      ? `${reminder.name}`
      : `${reminder.name} due in ${offsetDays} day${offsetDays > 1 ? "s" : ""}`;

  // `note` doubles as the notification body when set, instead of a separate
  // dedicated "custom message" field — keeps Name/Description as the only
  // two inputs that shape a reminder, both in the app and in its notification.
  const body = reminder.note?.trim() || (offsetDays === 0 ? "Due today." : `Due on ${dueDateLabel}.`);

  return { title, body };
}

/** Resolves the effective offsets/hour/minute for one reminder — its own override when set, otherwise the app-wide default. */
function resolveTiming(
  reminder: ReminderInterface,
  globalSettings: { offsets_days: number[]; hour: number; minute: number },
) {
  if (reminder.notification_mode === "custom" && reminder.notification_offsets_days) {
    return {
      offsets_days: reminder.notification_offsets_days,
      hour: reminder.notification_hour ?? globalSettings.hour,
      minute: reminder.notification_minute ?? globalSettings.minute,
    };
  }
  return globalSettings;
}

/**
 * Rebuilds every scheduled payment-reminder notification from the current
 * reminder list — cancelling old ones first so a due date that moved (after
 * marking a reminder paid, editing it, etc.) never leaves a stale
 * notification behind. Only ever touches identifiers under this feature's
 * own prefix, so zakat's scheduled notifications are untouched.
 */
export async function syncReminderNotifications(reminders: ReminderInterface[]) {
  // Ownership gate, before anything else (even the permission prompt): only
  // the elected owner device schedules payment reminders, so the user's
  // other phones stay silent. A non-owner cancels its own prefix first —
  // clearing anything it scheduled while it was still the owner — and
  // returns without rescheduling. (Zakat reminders are out of scope.)
  const [override, myDeviceId, cachedOwnership] = await Promise.all([
    getNotifyOverride(),
    getOrCreateDeviceId(),
    getCachedOwnership(),
  ]);
  if (
    !shouldNotifyOnThisDevice({
      override,
      myDeviceId,
      cachedOwnerId: cachedOwnership?.ownerDeviceId ?? null,
    })
  ) {
    await cancelNotificationsWithPrefix(NOTIFICATION_PREFIX);
    return;
  }

  const granted = await ensureNotificationPermissions();
  if (!granted) return;

  await ensureChannel();
  await cancelNotificationsWithPrefix(NOTIFICATION_PREFIX);

  const globalSettings = await getReminderNotificationSettings();
  const now = new Date();

  for (const reminder of reminders) {
    if (reminder.status !== "ACTIVE") continue;

    // Daily reminders aren't "N days before a due date" — every day is the
    // due date — so they skip the offsets system entirely and use a single
    // native repeating trigger instead of being recomputed from
    // `next_due_date` like every other recurrence. The time itself still
    // follows the same global-vs-custom override as every other reminder.
    if (reminder.recurrence === "daily") {
      const hour = reminder.notification_mode === "custom" && reminder.notification_hour != null
        ? reminder.notification_hour
        : globalSettings.hour;
      const minute = reminder.notification_mode === "custom" && reminder.notification_minute != null
        ? reminder.notification_minute
        : globalSettings.minute;

      await Notifications.scheduleNotificationAsync({
        identifier: `${NOTIFICATION_PREFIX}${reminder.id}-daily`,
        content: {
          title: reminder.name,
          body: reminder.note?.trim() || "Due today.",
          sound: true,
        },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.DAILY,
          hour,
          minute,
          channelId: ANDROID_CHANNEL_ID,
        },
      });
      continue;
    }

    const dueDate = new Date(reminder.next_due_date);
    const settings = resolveTiming(reminder, globalSettings);

    for (const offsetDays of settings.offsets_days) {
      const triggerDate = new Date(dueDate);
      triggerDate.setDate(triggerDate.getDate() - offsetDays);
      triggerDate.setHours(settings.hour, settings.minute, 0, 0);

      if (triggerDate.getTime() <= now.getTime()) continue;

      const identifier = `${NOTIFICATION_PREFIX}${reminder.id}-${offsetDays}`;

      await Notifications.scheduleNotificationAsync({
        identifier,
        content: {
          ...reminderContent(reminder, offsetDays),
          sound: true,
        },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.DATE,
          date: triggerDate,
          channelId: ANDROID_CHANNEL_ID,
        },
      });
    }
  }
}
