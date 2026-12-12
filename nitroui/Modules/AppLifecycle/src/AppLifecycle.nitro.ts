import { Android, iOS, type HybridObject } from 'nitro-core'
import type { ListenerSubscription } from './types/ListenerSubscription'

export * from '#nitro/AppLifecycle'

/**
 * Process-wide foreground/background state of the app.
 *
 * All operations are static: there is exactly one app lifecycle, so there
 * is no per-instance state.
 */
@iOS({ language: 'swift', implementation: { className: 'HybridAppLifecycle' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridAppLifecycle' } })
export declare class AppLifecycle extends HybridObject {
  /**
   * Current app state: "active" while the app is in the foreground,
   * "background" while it is not.
   */
  static getState(): string

  /**
   * Observes foreground/background transitions while the app is running:
   * "active" when the app enters the foreground, "background" when it
   * leaves it. Remove the returned subscription when observation is no
   * longer needed.
   */
  static addOnStateChangeListener(listener: (state: string) => void): ListenerSubscription
}
