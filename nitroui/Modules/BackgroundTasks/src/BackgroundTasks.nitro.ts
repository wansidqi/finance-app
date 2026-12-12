import { Android, iOS, type HybridObject } from 'nitro-core'

export * from '#nitro/BackgroundTasks'

/**
 * Native periodic "wake up and mark pending" scheduling.
 *
 * IMPORTANT design constraint: NitroUI has NO headless JS runtime, so JS
 * cannot execute while the app is in the background (unlike Expo's
 * expo-background-task, where the OS relaunches the JS bundle). Instead a
 * native periodic worker (WorkManager on Android, BGAppRefreshTask on iOS)
 * only sets a per-task "pending" flag in native storage when it fires. On
 * the next foreground launch, JS drains those flags
 * (`consumePending` / the TS wrapper's `drainPendingBackgroundTasks`) and
 * runs the original task bodies, then clears them. Scheduling semantics are
 * identical from the caller's point of view; the work itself happens at the
 * next app open rather than truly in the background.
 *
 * All operations are static: scheduling state is process-wide native
 * storage, so there is no per-instance state.
 */
@iOS({ language: 'swift', implementation: { className: 'HybridBackgroundTasks' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridBackgroundTasks' } })
export declare class BackgroundTasks extends HybridObject {
  /**
   * Schedules (or keeps, if already scheduled) a periodic native run of the
   * named task at roughly `minIntervalMinutes` intervals. Only sets the
   * pending flag when it fires — see the class comment.
   */
  static schedulePeriodic(name: string, minIntervalMinutes: number): void

  /** Cancels the periodic schedule for `name` and clears its pending flag. */
  static cancelPeriodic(name: string): void

  /** Whether `name` currently has a periodic schedule. */
  static isScheduled(name: string): boolean

  /**
   * Consumes the pending flag for `name`: returns true exactly once if the
   * native worker fired since the last consume, and clears the flag.
   */
  static consumePending(name: string): boolean

  /** Peeks at the pending flag for `name` without clearing it (tests/debugging). */
  static hasPending(name: string): boolean
}
