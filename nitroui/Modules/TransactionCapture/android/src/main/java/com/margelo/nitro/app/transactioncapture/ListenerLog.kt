package com.margelo.nitro.app.transactioncapture

import android.content.Context
import android.os.Build

/**
 * Remembers when Android connected and dropped the alert listener, across app
 * restarts, so the app can say "connected since 14:52" and, more usefully,
 * "alerts were missed from 14:36 to 14:52". Opening the app reconnects the
 * listener, so without this the only moment the app can look is the moment
 * the problem has just gone away.
 */
object ListenerLog {
  private const val PREFS = "transaction_capture_listener_log"
  private const val CONNECTED_AT = "connected_at"
  private const val LOST_AT = "lost_at"
  private const val LOST_PENDING = "lost_pending"
  private const val GAP_FROM = "gap_from"
  private const val GAP_TO = "gap_to"
  private const val GAP_SEEN = "gap_seen"

  /** Reconnects quicker than this (Android re-binding right after an update) aren't worth reporting. */
  private const val MIN_GAP_MS = 60_000L

  private fun prefs(context: Context) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

  /** Android said the listener stopped. */
  fun markDisconnected(context: Context) {
    val now = System.currentTimeMillis()
    prefs(context).edit().putLong(LOST_AT, now).putBoolean(LOST_PENDING, true).apply()
  }

  /**
   * The app found the listener not bound (on launch, or from the sheet). If Android never said
   * when it stopped, the start is the app's last update when that came after the last connection
   * (an update unbinds it silently), else unknown.
   */
  fun markFoundDisconnected(context: Context) {
    val p = prefs(context)
    if (p.getBoolean(LOST_PENDING, false)) return
    val connectedAt = p.getLong(CONNECTED_AT, 0L)
    val updatedAt = lastUpdateTime(context)
    val from = if (updatedAt > connectedAt) updatedAt else 0L
    p.edit().putLong(LOST_AT, from).putBoolean(LOST_PENDING, true).apply()
  }

  /** Android bound the listener: close any open gap and note the time. */
  fun markConnected(context: Context) {
    val p = prefs(context)
    val now = System.currentTimeMillis()
    val edit = p.edit().putLong(CONNECTED_AT, now)
    val previous = p.getLong(CONNECTED_AT, 0L)
    var from = -1L
    if (p.getBoolean(LOST_PENDING, false)) {
      from = p.getLong(LOST_AT, 0L)
    } else {
      // Nobody noticed it was gone, but an update since the last connection means it was.
      val updatedAt = lastUpdateTime(context)
      if (previous in 1 until updatedAt) from = updatedAt
    }
    if (from >= 0 && (from == 0L || now - from >= MIN_GAP_MS)) {
      edit.putLong(GAP_FROM, from).putLong(GAP_TO, now).putBoolean(GAP_SEEN, false)
    }
    edit.remove(LOST_AT).putBoolean(LOST_PENDING, false).apply()
  }

  fun markGapSeen(context: Context) {
    prefs(context).edit().putBoolean(GAP_SEEN, true).apply()
  }

  /** For JS. Times are epoch ms; 0 means unknown or none. */
  fun read(context: Context): RawListenerLog {
    val p = prefs(context)
    return RawListenerLog(
      connectedAt = p.getLong(CONNECTED_AT, 0L).toDouble(),
      lostAt = (if (p.getBoolean(LOST_PENDING, false)) p.getLong(LOST_AT, 0L) else 0L).toDouble(),
      gapFrom = p.getLong(GAP_FROM, 0L).toDouble(),
      gapTo = p.getLong(GAP_TO, 0L).toDouble(),
      gapSeen = p.getBoolean(GAP_SEEN, true),
    )
  }

  private fun lastUpdateTime(context: Context): Long =
    try {
      val pm = context.packageManager
      val info = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        pm.getPackageInfo(context.packageName, android.content.pm.PackageManager.PackageInfoFlags.of(0))
      } else {
        @Suppress("DEPRECATION")
        pm.getPackageInfo(context.packageName, 0)
      }
      info.lastUpdateTime
    } catch (_: Throwable) {
      0L
    }
}
