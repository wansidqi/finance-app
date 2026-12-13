package expo.modules.transactioncapture

import android.content.ComponentName
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import com.margelo.nitro.app.transactioncapture.ListenerLog
import com.margelo.nitro.app.transactioncapture.PaymentNotificationListener as NitroPaymentNotificationListener

/**
 * Legacy-FQCN shim for the in-place upgrade over the Expo build.
 *
 * Notification-access grants are system settings keyed by component name,
 * so the Expo app's grant is for THIS class name. After an in-place
 * upgrade (same applicationId), that grant would otherwise point at a
 * class that no longer exists and capture would silently stop until the
 * user re-grants the Nitro component in Settings. Declaring the service
 * under the legacy name lets the existing grant keep working unchanged.
 *
 * Both services are system-instantiated and attached, so delegation here
 * goes through the Nitro listener's companion statics with this service's
 * own applicationContext — never through a hand-constructed instance
 * (which is unattached and would throw on packageName/packageManager,
 * swallowed as a silent drop). Behaviour is otherwise identical: same
 * CaptureStore queue, dedupe keys and listener log.
 *
 * Keep for at least one upgrade cycle after Phase 6; removable later
 * once installs hold the Nitro grant (the legacy grant then goes inert).
 */
class PaymentNotificationListener : NotificationListenerService() {

  override fun onListenerConnected() {
    NitroPaymentNotificationListener.legacyConnected = true
    try {
      ListenerLog.markConnected(applicationContext)
    } catch (_: Throwable) {
    }
    val active = try {
      activeNotifications
    } catch (_: Throwable) {
      null
    }
    NitroPaymentNotificationListener.catchUp(applicationContext, active)
  }

  override fun onListenerDisconnected() {
    NitroPaymentNotificationListener.legacyConnected = false
    try {
      ListenerLog.markDisconnected(applicationContext)
    } catch (_: Throwable) {
    }
    NitroPaymentNotificationListener.requestReconnect(
      applicationContext,
      ComponentName(applicationContext.packageName, PaymentNotificationListener::class.java.name),
    )
  }

  override fun onNotificationPosted(sbn: StatusBarNotification?) {
    if (sbn == null) return
    try {
      NitroPaymentNotificationListener.handlePosted(applicationContext, sbn)
    } catch (_: Throwable) {
      // A malformed notification from another app must never crash this service.
    }
  }
}
