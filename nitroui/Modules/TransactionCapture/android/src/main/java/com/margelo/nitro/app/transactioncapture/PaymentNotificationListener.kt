package com.margelo.nitro.app.transactioncapture

import android.app.Notification
import android.content.ComponentName
import android.content.pm.ApplicationInfo
import android.os.Build
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import org.json.JSONObject
import java.util.UUID

/**
 * Keeps only notifications that mention a ringgit amount (RM / MYR) — bank,
 * card and e-wallet payment alerts — and queues their text for the app to
 * parse. Everything else (chats, email, other apps) is ignored and never
 * stored. Parsing (in or out, merchant, promo filtering) happens in JS
 * (local/capture-parser.ts), where it is testable.
 */
class PaymentNotificationListener : NotificationListenerService() {

  /** Android bound this service: it is now receiving notifications. */
  override fun onListenerConnected() {
    connected = true
    try {
      ListenerLog.markConnected(applicationContext)
    } catch (_: Throwable) {
    }
    catchUp()
  }

  /**
   * Alerts posted while the listener was unbound are never delivered, but the
   * ones still in the shade can be read now. Each goes through the same filter
   * as a live alert; one already recorded is skipped by its fingerprint
   * (local/pending-transaction-service.ts), which the capture log keeps for 90
   * days, so only recent ones are looked at.
   */
  private fun catchUp() {
    val active = try {
      activeNotifications
    } catch (_: Throwable) {
      null
    } ?: return
    val since = System.currentTimeMillis() - CATCH_UP_WINDOW_MS
    for (sbn in active.sortedBy { it.postTime }) {
      if (sbn.postTime < since) continue
      try {
        handle(sbn)
      } catch (_: Throwable) {
      }
    }
  }

  /**
   * Android dropped the binding (an app update, a battery manager, a system
   * hiccup) while notification access is still switched on. Nothing is
   * delivered until it is bound again, so ask for that straight away.
   */
  override fun onListenerDisconnected() {
    connected = false
    try {
      ListenerLog.markDisconnected(applicationContext)
    } catch (_: Throwable) {
    }
    requestReconnect(this)
  }

  override fun onNotificationPosted(sbn: StatusBarNotification?) {
    if (sbn == null) return
    try {
      handle(sbn)
    } catch (_: Throwable) {
      // A malformed notification from another app must never crash this service.
    }
  }

  private fun handle(sbn: StatusBarNotification) {
    val notification = sbn.notification ?: return
    if (sbn.packageName == packageName && !isDevTestAlert(notification)) return
    if (isIgnoredApp(sbn.packageName)) return
    if (notification.flags and Notification.FLAG_GROUP_SUMMARY != 0) return
    // Ongoing ones are music players, downloads, navigation — never a payment alert.
    if (notification.flags and Notification.FLAG_ONGOING_EVENT != 0) return

    val extras = notification.extras ?: return
    val title = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString().orEmpty()
    val text = (extras.getCharSequence(Notification.EXTRA_BIG_TEXT)
      ?: extras.getCharSequence(Notification.EXTRA_TEXT))?.toString().orEmpty()

    if (!MONEY.containsMatchIn("$title\n$text")) return

    val item = JSONObject().apply {
      put("id", UUID.randomUUID().toString())
      put("dedupeKey", "${sbn.packageName}|$title|$text")
      put("source", "android_notification")
      put("app", sbn.packageName)
      put("appLabel", appLabel(sbn))
      put("title", title)
      put("text", text)
      put("postedAt", sbn.postTime)
    }
    CaptureStore.append(applicationContext, item)
  }

  /** The posting app's name, read from the notification itself (no package-visibility permission needed). */
  private fun appLabel(sbn: StatusBarNotification): String? {
    return try {
      val extras = sbn.notification.extras
      val info: ApplicationInfo? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        extras.getParcelable("android.appInfo", ApplicationInfo::class.java)
      } else {
        @Suppress("DEPRECATION")
        extras.getParcelable("android.appInfo")
      }
      info?.loadLabel(packageManager)?.toString()
    } catch (_: Throwable) {
      null
    }
  }

  /**
   * Debug builds only: the app's own fake bank alerts (components/dev/capture-test-button.tsx)
   * are let through so the whole path, from a real posted notification on, can be tested.
   */
  private fun isDevTestAlert(notification: Notification): Boolean {
    if (applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE == 0) return false
    val title = notification.extras?.getCharSequence(Notification.EXTRA_TITLE)?.toString().orEmpty()
    return title.startsWith(DEV_TITLE_PREFIX)
  }

  companion object {
    /**
     * Apps that never send the user's own payment alerts: Google's (Gmail, Messages,
     * Chat...), other mail clients and chat apps. A mail or message that merely
     * mentions "RM50" is not a payment. Keep in step with IGNORED_APPS in
     * local/capture-parser.ts, which also filters what is already queued.
     */
    private val IGNORED_PREFIXES = listOf(
      "com.google.",
      "com.android.mms",
      "com.android.email",
      "com.samsung.android.email",
      "com.samsung.android.messaging",
      "com.microsoft.office.outlook",
      "com.yahoo.mobile.client.android.mail",
      "ch.protonmail",
      "com.whatsapp",
      "org.telegram",
      "com.facebook.orca",
      "com.facebook.katana",
      "com.instagram",
      "com.twitter",
      "com.linkedin",
      "com.slack",
      "com.discord",
    )

    fun isIgnoredApp(pkg: String): Boolean = IGNORED_PREFIXES.any { pkg.startsWith(it) }

    /** True while Android has this service bound (same process as the app, so JS can read it). */
    @Volatile
    var connected = false

    /**
     * Asks Android to bind the service again. A plain rebind request is honoured only
     * sometimes, so the component is also switched off and on, which makes it re-bind
     * reliably. Does nothing useful if notification access itself is off.
     */
    fun requestReconnect(context: android.content.Context) {
      val component = ComponentName(context, PaymentNotificationListener::class.java)
      try {
        NotificationListenerService.requestRebind(component)
      } catch (_: Throwable) {
      }
      try {
        val pm = context.packageManager
        pm.setComponentEnabledSetting(component, android.content.pm.PackageManager.COMPONENT_ENABLED_STATE_DISABLED, android.content.pm.PackageManager.DONT_KILL_APP)
        pm.setComponentEnabledSetting(component, android.content.pm.PackageManager.COMPONENT_ENABLED_STATE_ENABLED, android.content.pm.PackageManager.DONT_KILL_APP)
      } catch (_: Throwable) {
      }
    }

    /** How far back catch-up reads the shade; well inside the 90 days duplicates are remembered. */
    private const val CATCH_UP_WINDOW_MS = 7L * 24 * 60 * 60 * 1000

    private val MONEY = Regex("""(?i)\b(RM|MYR)\s?\d""")
    const val DEV_TITLE_PREFIX = "[Dev] "
  }
}
