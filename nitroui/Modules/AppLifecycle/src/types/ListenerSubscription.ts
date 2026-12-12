/**
 * Owns a state-change listener registered with
 * {@linkcode AppLifecycle.addOnStateChangeListener}.
 */
export interface ListenerSubscription {
  /**
   * Removes the listener owned by this subscription. Safe to call more than
   * once; an event already in flight may still be delivered.
   */
  remove: () => void
}
