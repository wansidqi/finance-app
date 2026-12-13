/**
 * Owns a URL listener registered with
 * {@linkcode DeepLinks.addOnUrlListener}.
 */
export interface ListenerSubscription {
  /**
   * Removes the listener owned by this subscription. Safe to call more than
   * once; a URL already in flight may still be delivered.
   */
  remove: () => void
}
