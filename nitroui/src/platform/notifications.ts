import {
  cancelScheduled,
  display,
  getPermissions,
  getScheduled,
  requestPermissions,
  schedule,
  setChannel,
  setPresentationHandler,
  type NotificationRequest,
  type PresentationOptions,
  type Trigger,
} from "nitro-ui-notifications";

/**
 * expo-notifications subset used by the app, over nitro-ui-notifications.
 * Only the app's actual call shapes are translated:
 * - handler -> nitro presentation handler (expo's is async; the app's returns
 *   a constant, captured on first settle — first foreground notification may
 *   race the defaults, which match the app's handler anyway)
 * - permissions -> { granted }
 * - Android channel -> setChannel (importance pinned 'high', as the app asks)
 * - schedule triggers DATE / DAILY / TIME_INTERVAL -> timestamp / daily / interval
 * - scheduled list/cancel by identifier prefix
 */

export const AndroidImportance = { HIGH: 5 } as const;

export const SchedulableTriggerInputTypes = {
  DATE: "date",
  DAILY: "daily",
  TIME_INTERVAL: "time-interval",
  WEEKLY: "weekly",
} as const;

type ExpoTrigger =
  | { type: "date"; date: Date; channelId?: string }
  | { type: "daily"; hour?: number; minute?: number; channelId?: string }
  | { type: "time-interval"; seconds: number; repeats?: boolean; channelId?: string }
  | { type: "weekly"; weekday?: number; hour?: number; minute?: number; channelId?: string }
  | { channelId?: string }
  | null
  | undefined;

interface ExpoNotificationRequest {
  identifier?: string;
  content: {
    title?: string;
    body?: string;
    sound?: boolean | string;
    data?: Record<string, unknown>;
  };
  trigger: ExpoTrigger;
}

const DEFAULT_PRESENTATION: PresentationOptions = {
  banner: true,
  list: true,
  sound: true,
  badge: false,
};

export function setNotificationHandler(config: {
  handleNotification: () => Promise<{
    shouldShowBanner?: boolean;
    shouldShowList?: boolean;
    shouldPlaySound?: boolean;
    shouldSetBadge?: boolean;
  }>;
}): void {
  let captured: PresentationOptions = { ...DEFAULT_PRESENTATION };
  void config
    .handleNotification()
    .then((r) => {
      captured = {
        banner: r.shouldShowBanner ?? true,
        list: r.shouldShowList ?? true,
        sound: r.shouldPlaySound ?? true,
        badge: r.shouldSetBadge ?? false,
      };
    })
    .catch(() => undefined);
  setPresentationHandler(() => ({ ...captured }));
}

export async function getPermissionsAsync(): Promise<{ granted: boolean; status: string }> {
  const result = await getPermissions();
  return {
    granted: result.status === "authorized" || result.status === "provisional",
    status: result.status,
  };
}

export async function requestPermissionsAsync(): Promise<{ granted: boolean; status: string }> {
  const result = await requestPermissions();
  return {
    granted: result.status === "authorized" || result.status === "provisional",
    status: result.status,
  };
}

export async function setNotificationChannelAsync(
  id: string,
  config: { name: string; importance?: number; vibrationPattern?: number[]; lightColor?: string },
): Promise<void> {
  await setChannel({
    id,
    name: config.name,
    importance: "high",
    vibration: (config.vibrationPattern?.length ?? 0) > 0,
    lights: config.lightColor !== undefined,
  });
}

export async function getAllScheduledNotificationsAsync(): Promise<{ identifier: string }[]> {
  return (await getScheduled()).map((s) => ({ identifier: s.id }));
}

export async function cancelScheduledNotificationAsync(identifier: string): Promise<void> {
  await cancelScheduled(identifier);
}

function toTrigger(trigger: ExpoTrigger): { trigger: Trigger | null; channelId?: string } {
  if (trigger == null || !("type" in trigger) || trigger.type === undefined) {
    return { trigger: null, channelId: trigger?.channelId };
  }
  switch (trigger.type) {
    case "date":
      return {
        trigger: { type: "timestamp", timestamp: trigger.date.getTime() },
        channelId: trigger.channelId,
      };
    case "daily":
      return {
        trigger: { type: "daily", hour: trigger.hour, minute: trigger.minute },
        channelId: trigger.channelId,
      };
    case "time-interval":
      return {
        trigger: { type: "interval", seconds: trigger.seconds, repeats: trigger.repeats },
        channelId: trigger.channelId,
      };
    case "weekly":
      return {
        trigger: {
          type: "weekly",
          weekday: trigger.weekday,
          hour: trigger.hour,
          minute: trigger.minute,
        },
        channelId: trigger.channelId,
      };
  }
}

export async function scheduleNotificationAsync(request: ExpoNotificationRequest): Promise<string> {
  const { trigger, channelId } = toTrigger(request.trigger);
  const nativeRequest = {
    id: request.identifier,
    title: request.content.title,
    body: request.content.body,
    sound:
      request.content.sound === true
        ? "default"
        : typeof request.content.sound === "string"
          ? request.content.sound
          : undefined,
    data: (request.content.data ?? null) as NotificationRequest["data"],
    ...(channelId ? { androidOptions: { channelId } } : {}),
  };
  // null / channel-only trigger: expo shows it immediately.
  if (trigger === null) return display(nativeRequest);
  const result = await schedule(nativeRequest, trigger);
  return result.id;
}
