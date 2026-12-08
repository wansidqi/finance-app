package expo.modules.transactioncapture

import android.content.ComponentName
import android.content.Intent
import android.content.pm.ApplicationInfo
import org.json.JSONObject
import java.util.UUID
import android.os.Build
import android.provider.Settings
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class TransactionCaptureModule : Module() {
  private val context
    get() = requireNotNull(appContext.reactContext) { "React context is not available" }

  override fun definition() = ModuleDefinition {
    Name("TransactionCapture")

    Events("onCapture")

    OnStartObserving {
      CaptureStore.onAppend = { sendEvent("onCapture", emptyMap<String, Any>()) }
    }

    OnStopObserving {
      CaptureStore.onAppend = null
    }

    /** "notification" on Android: payment alerts are read automatically once access is granted. */
    Function("captureMode") { "notification" }

    Function("hasNotificationAccess") {
      val enabled = Settings.Secure.getString(context.contentResolver, "enabled_notification_listeners").orEmpty()
      val component = ComponentName(context, PaymentNotificationListener::class.java)
      enabled.split(":").any { ComponentName.unflattenFromString(it) == component }
    }

    /** True while Android has the listener bound. Access can be on while this is false (it was dropped). */
    Function("isListenerConnected") {
      PaymentNotificationListener.connected
    }

    /** Asks Android to bind the listener again (no-op if access is off). */
    Function("reconnectListener") {
      if (!PaymentNotificationListener.connected) ListenerLog.markFoundDisconnected(context)
      PaymentNotificationListener.requestReconnect(context)
    }

    /** When the listener last connected, whether it is down now, and the last stretch it was down. */
    Function("listenerLog") {
      ListenerLog.read(context)
    }

    Function("markListenerGapSeen") {
      ListenerLog.markGapSeen(context)
    }

    Function("openNotificationAccessSettings") {
      val component = ComponentName(context, PaymentNotificationListener::class.java)
      // Android 11+ can open straight to this app's toggle; older versions get the list.
      val intent = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
        Intent(Settings.ACTION_NOTIFICATION_LISTENER_DETAIL_SETTINGS).putExtra(
          Settings.EXTRA_NOTIFICATION_LISTENER_COMPONENT_NAME,
          component.flattenToString(),
        )
      } else {
        Intent("android.settings.ACTION_NOTIFICATION_LISTENER_SETTINGS")
      }
      intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      try {
        context.startActivity(intent)
      } catch (_: Throwable) {
        context.startActivity(
          Intent("android.settings.ACTION_NOTIFICATION_LISTENER_SETTINGS").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
        )
      }
    }

    /** App info page, where Android 13+ hides "Allow restricted settings" for sideloaded installs. */
    Function("openAppSettings") {
      val intent = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS)
        .setData(android.net.Uri.parse("package:${context.packageName}"))
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      context.startActivity(intent)
    }

    Function("peekQueue") {
      val queue = CaptureStore.peek(context)
      (0 until queue.length()).mapNotNull { i ->
        val obj = queue.optJSONObject(i) ?: return@mapNotNull null
        mapOf(
          "id" to obj.optString("id"),
          "source" to obj.optString("source"),
          "app" to obj.optString("app"),
          "appLabel" to (if (obj.isNull("appLabel")) null else obj.optString("appLabel")),
          "title" to obj.optString("title"),
          "text" to obj.optString("text"),
          "postedAt" to obj.optLong("postedAt"),
        )
      }
    }

    Function("ackQueue") { ids: List<String> ->
      CaptureStore.ack(context, ids.toSet())
    }

    /** Debug builds only: queue a fake capture directly, skipping the notification. */
    Function("debugEnqueue") { item: Map<String, Any?> ->
      if (context.applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE == 0) return@Function
      val obj = JSONObject()
      for ((k, v) in item) obj.put(k, v ?: JSONObject.NULL)
      if (!obj.has("id")) obj.put("id", UUID.randomUUID().toString())
      obj.put("dedupeKey", obj.optString("id"))
      CaptureStore.append(context, obj)
    }
  }
}
