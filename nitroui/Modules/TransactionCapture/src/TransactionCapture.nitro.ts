import { Android, iOS, type HybridObject } from 'nitro-core'
import type { CaptureMode } from './types/CaptureMode'
import type { CapturedEvent, CapturedEventInput } from './types/CapturedEvent'
import type { ListenerSubscription } from './types/ListenerSubscription'
import type { RawListenerLog } from './types/RawListenerLog'

export * from '#nitro/TransactionCapture'

/**
 * Captures payments that arrive outside the app — Android bank/e-wallet
 * notification alerts, or the iOS "Log Card Payment" shortcut — into a
 * small on-device queue the app drains with {@linkcode peekQueue} and
 * {@linkcode ackQueue}.
 *
 * All operations are static: the queue and (on Android) the notification
 * listener service are process-wide, so there is no per-instance state.
 */
@iOS({ language: 'swift', implementation: { className: 'HybridTransactionCapture' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridTransactionCapture' } })
export declare class TransactionCapture extends HybridObject {
  /**
   * How payments reach the app on this platform: "notification" on Android,
   * "shortcut" on iOS.
   */
  static captureMode(): CaptureMode

  /**
   * Android: whether notification access for the capture listener is
   * granted. Always false on iOS.
   */
  static hasNotificationAccess(): boolean

  /**
   * Android: whether the system has the alert listener bound right now.
   * Access can be switched on while this is false, e.g. after an app update
   * or when a battery manager killed the service; nothing is captured until
   * it is bound again. Always false on iOS.
   */
  static isListenerConnected(): boolean

  /**
   * Android: asks the system to bind the alert listener again. Safe to call
   * any time. No-op on iOS.
   */
  static reconnectListener(): void

  /**
   * Android: the connection's recent history, kept across app restarts.
   * Times are epoch milliseconds; 0 means unknown or none. Zeroes on iOS.
   */
  static listenerLog(): RawListenerLog

  /** Android: marks the last listener gap as seen. No-op on iOS. */
  static markListenerGapSeen(): void

  /**
   * Opens the system page where notification access for this app's capture
   * listener is granted (Android). No-op on iOS.
   */
  static openNotificationAccessSettings(): void

  /**
   * Opens this app's system settings page (Android). No-op on iOS.
   */
  static openAppSettings(): void

  /**
   * Captured payments not yet stored by the app, oldest first. Call
   * {@linkcode ackQueue} with their ids once stored so a crash in between
   * never loses an alert.
   */
  static peekQueue(): CapturedEvent[]

  /** Removes the queued events with the given ids. */
  static ackQueue(ids: string[]): void

  /**
   * Debug builds only: queues a fake capture as if the Android listener or
   * the iOS shortcut had produced it. No-op in release builds (checked
   * natively too).
   */
  static debugEnqueue(item: CapturedEventInput): void

  /**
   * Observes new captures arriving while the app is running (Android,
   * fired when the notification listener queues an alert). Remove the
   * returned subscription when observation is no longer needed.
   */
  static addOnCaptureListener(listener: () => void): ListenerSubscription
}
