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
