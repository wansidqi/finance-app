/**
 * Raw listener-connection history as kept natively (epoch milliseconds;
 * 0 means unknown or none). Android only; iOS returns zeroes.
 *
 * @see {@linkcode TransactionCapture.listenerLog}
 */
export interface RawListenerLog {
  /** When Android last connected the listener, in epoch milliseconds. */
  connectedAt: number
  /** When the listener was last seen disconnected, in epoch milliseconds. */
  lostAt: number
  /** Start of the last stretch alerts were missed, in epoch milliseconds. */
  gapFrom: number
  /** End of the last stretch alerts were missed, in epoch milliseconds. */
  gapTo: number
  /** Whether the user has already been shown the last gap. */
  gapSeen: boolean
}
