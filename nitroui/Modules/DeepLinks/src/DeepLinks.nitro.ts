import { Android, iOS, type HybridObject } from 'nitro-core'
import type { ListenerSubscription } from './types/ListenerSubscription'

export * from '#nitro/DeepLinks'

/**
 * Inbound deep links (`zakattracker://…` / `zakattrackerdev://…`) that open
 * the app: the URL that launched it, plus every URL delivered while it is
 * running.
 *
 * All operations are static: there is exactly one app process / launch
 * intent, so there is no per-instance state.
 *
 * URL parsing/routing lives in the JS wrapper (`src/platform/deep-links.ts`
 * in the app); this module only transports raw URL strings.
 */
@iOS({ language: 'swift', implementation: { className: 'HybridDeepLinks' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridDeepLinks' } })
export declare class DeepLinks extends HybridObject {
  /**
   * The deep-link URL the app was launched with, or null when it was
   * launched normally (launcher icon, notification, …). Set once, at
   * launch; later URLs do not overwrite it.
   */
  static getInitialUrl(): string | null

  /**
   * Observes deep-link URLs delivered while the app is running. The
   * initial (launch) URL is NOT replayed to listeners — read it with
   * {@linkcode getInitialUrl}. Remove the returned subscription when
   * observation is no longer needed.
   */
  static addOnUrlListener(listener: (url: string) => void): ListenerSubscription
}
