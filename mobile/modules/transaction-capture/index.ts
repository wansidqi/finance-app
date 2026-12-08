import { requireOptionalNativeModule } from "expo";

type EventSubscription = { remove(): void };

/**
 * One payment the device caught before the app parsed it:
 * - Android: the text of a bank / e-wallet notification mentioning RM.
 * - iOS: what the "Log Card Payment" shortcut was handed by an Apple Pay
 *   Transaction automation (amount as shown, e.g. "RM12.50", plus merchant).
 */
export type CapturedEvent = {
  id: string;
  source: "android_notification" | "ios_shortcut";
  /** Android package name, or "apple_pay". */
  app: string | null;
  /** The posting app's name, or the card name for Apple Pay. */
  appLabel: string | null;
  title: string;
  text: string;
  /** iOS only: amount text as given by the shortcut. */
  amount?: string;
  /** iOS only: merchant as given by the shortcut. */
  merchant?: string;
  /** Epoch milliseconds. */
  postedAt: number;
};

/** How payments reach the app on this platform; null where there is no native module (web, Expo Go, tests). */
export type CaptureMode = "notification" | "shortcut" | null;

type NativeModule = {
  captureMode(): "notification" | "shortcut";
  hasNotificationAccess(): boolean;
  // Added after the first release: absent on a build installed before them.
  isListenerConnected?(): boolean;
  reconnectListener?(): void;
  listenerLog?(): RawListenerLog;
  markListenerGapSeen?(): void;
  openNotificationAccessSettings(): void;
  openAppSettings(): void;
  peekQueue(): CapturedEvent[];
  ackQueue(ids: string[]): void;
  debugEnqueue(item: Omit<CapturedEvent, "id">): void;
  addListener(event: "onCapture", listener: () => void): EventSubscription;
};

const native = requireOptionalNativeModule<NativeModule>("TransactionCapture");

export function captureMode(): CaptureMode {
  return native?.captureMode() ?? null;
}

export function hasNotificationAccess(): boolean {
  return native?.hasNotificationAccess() ?? false;
}

/**
 * Android: whether the system has the alert listener bound right now. Access can
 * be switched on while this is false, e.g. after an app update or when a battery
 * manager killed the service; nothing is captured until it is bound again.
 */
export function isListenerConnected(): boolean {
  if (native?.captureMode() !== "notification") return false;
  // An older installed build has no connection check: judge by the access setting alone, as before.
  return native.isListenerConnected ? native.isListenerConnected() : hasNotificationAccess();
}

/** Android: asks the system to bind the alert listener again. Safe to call any time. */
export function reconnectListener(): void {
  if (native?.captureMode() === "notification") native.reconnectListener?.();
}

type RawListenerLog = { connectedAt: number; lostAt: number; gapFrom: number; gapTo: number; gapSeen: boolean };

/**
 * Android: the connection's recent history, kept across app restarts. Opening the
 * app reconnects the listener, so a stretch it was down is only visible afterwards.
 * Times are Dates; null when unknown or none.
 */
export type ListenerLog = {
  /** When Android last connected the listener. */
  connectedAt: Date | null;
  /** The last stretch alerts were missed: `from` is null when the start isn't known. */
  lastGap: { from: Date | null; to: Date } | null;
  /** The user hasn't looked at the last gap yet. */
  gapUnseen: boolean;
};

export function listenerLog(): ListenerLog | null {
  if (native?.captureMode() !== "notification" || !native.listenerLog) return null;
  const raw = native.listenerLog();
  const at = (ms: number) => (ms > 0 ? new Date(ms) : null);
  return {
    connectedAt: at(raw.connectedAt),
    lastGap: raw.gapTo > 0 ? { from: at(raw.gapFrom), to: new Date(raw.gapTo) } : null,
    gapUnseen: raw.gapTo > 0 && !raw.gapSeen,
  };
}

export function markListenerGapSeen(): void {
  if (native?.captureMode() === "notification") native.markListenerGapSeen?.();
}

export type CaptureHealth = "unsupported" | "no-access" | "connected" | "disconnected";

/** What the capture setup should say: not available, access off, working, or on but not bound. */
export function captureHealth(): CaptureHealth {
  if (native?.captureMode() !== "notification") return "unsupported";
  if (!hasNotificationAccess()) return "no-access";
  return isListenerConnected() ? "connected" : "disconnected";
}

export function openNotificationAccessSettings(): void {
  native?.openNotificationAccessSettings();
}

export function openAppSettings(): void {
  native?.openAppSettings();
}

/** Captured payments not yet stored by the app. Call ackQueue with their ids once stored. */
export function peekQueue(): CapturedEvent[] {
  return native?.peekQueue() ?? [];
}

export function ackQueue(ids: string[]): void {
  if (ids.length) native?.ackQueue(ids);
}

/** Fires on Android when a new alert is queued while the app is running. */
export function addCaptureListener(listener: () => void): EventSubscription | null {
  return native?.addListener("onCapture", listener) ?? null;
}

/**
 * Dev only: queues a fake capture as if the Android listener or the iOS
 * shortcut had produced it. No-op in release builds (checked natively too).
 */
export function debugEnqueue(item: Omit<CapturedEvent, "id">): void {
  if (__DEV__) native?.debugEnqueue(item);
}
