package expo.modules.transactioncapture

import android.app.Notification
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
    private val MONEY = Regex("""(?i)\b(RM|MYR)\s?\d""")
    const val DEV_TITLE_PREFIX = "[Dev] "
  }
}
