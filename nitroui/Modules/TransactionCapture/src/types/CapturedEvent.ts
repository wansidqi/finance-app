import type { CapturedEventSource } from './CapturedEventSource'

/**
 * One payment the device caught before the app parsed it:
 * - Android: the text of a bank / e-wallet notification mentioning RM.
 * - iOS: what the "Log Card Payment" shortcut was handed by an Apple Pay
 *   Transaction automation (amount as shown, e.g. "RM12.50", plus merchant).
 *
 * @see {@linkcode TransactionCapture.peekQueue}
 */
export interface CapturedEvent {
  /** Unique id of this captured event. */
  id: string
  /** Where the event was captured. */
  source: CapturedEventSource
  /** Android package name, or "apple_pay" on iOS. Absent when unknown. */
  app?: string
  /** The posting app's name, or the card name for Apple Pay. Absent when unknown. */
  appLabel?: string
  /** Notification title (Android), or the merchant as title (iOS). */
  title: string
  /** Notification text (Android); empty on iOS. */
  text: string
  /** iOS only: amount text as given by the shortcut. */
  amount?: string
  /** iOS only: merchant as given by the shortcut. */
  merchant?: string
  /** Epoch milliseconds. */
  postedAt: number
}

/**
 * A {@linkcode CapturedEvent} without an id, as queued by
 * {@linkcode TransactionCapture.debugEnqueue}. The native side assigns the id.
 */
export interface CapturedEventInput {
  /** Where the event was captured. */
  source: CapturedEventSource
  /** Android package name, or "apple_pay" on iOS. Absent when unknown. */
  app?: string
  /** The posting app's name, or the card name for Apple Pay. Absent when unknown. */
  appLabel?: string
  /** Notification title (Android), or the merchant as title (iOS). */
  title: string
  /** Notification text (Android); empty on iOS. */
  text: string
  /** iOS only: amount text as given by the shortcut. */
  amount?: string
  /** iOS only: merchant as given by the shortcut. */
  merchant?: string
  /** Epoch milliseconds. */
  postedAt: number
}
