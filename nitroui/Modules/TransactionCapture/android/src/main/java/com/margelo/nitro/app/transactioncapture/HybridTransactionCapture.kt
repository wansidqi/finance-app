package com.margelo.nitro.app.transactioncapture

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.net.Uri
import android.os.Build
import android.provider.Settings
import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.callAndForget
import org.json.JSONObject
import java.util.UUID

class HybridTransactionCapture : HybridTransactionCaptureSpec() {

  companion object : HybridTransactionCaptureSpec.Companion {
    // Set by TransactionCaptureModule (the NitroActivityInitializer) before
    // JavaScript starts. Always the application context.
    private lateinit var context: Context

    internal fun initialize(context: Context) {
      this.context = context.applicationContext
    }

    private val listeners = mutableSetOf<Callback<() -> Unit>>()

    private fun emitCapture() {
      val current = synchronized(listeners) { listeners.toList() }
      for (listener in current) {
        try {
          listener.callAndForget()
        } catch (_: Throwable) {
          // A listener whose JS runtime is gone must not break capture.
        }
      }
    }

    /** "notification" on Android: payment alerts are read automatically once access is granted. */
    override fun captureMode(): CaptureMode = CaptureMode.NOTIFICATION

    override fun hasNotificationAccess(): Boolean {
      // Either component counts: after an in-place upgrade over the Expo
      // build, only the legacy-name shim may hold the grant.
      return PaymentNotificationListener.hasNotificationAccess(context)
    }

    /** True while Android has the listener bound. Access can be on while this is false (it was dropped). */
    override fun isListenerConnected(): Boolean {
      return PaymentNotificationListener.connected
    }

    /** Asks Android to bind the listener again (no-op if access is off). */
    override fun reconnectListener() {
      if (!PaymentNotificationListener.connected) ListenerLog.markFoundDisconnected(context)
      // Rebind whichever component actually holds the grant (the legacy
      // shim after an in-place upgrade); fall back to the Nitro component
      // when nothing is granted yet, preserving fresh-grant behaviour.
      val granted = PaymentNotificationListener.grantedListenerComponents(context)
      if (granted.isEmpty()) {
        PaymentNotificationListener.requestReconnect(context)
      } else {
        granted.forEach { PaymentNotificationListener.requestReconnect(context, it) }
      }
    }

    /** When the listener last connected, whether it is down now, and the last stretch it was down. */
    override fun listenerLog(): RawListenerLog {
      return ListenerLog.read(context)
    }

    override fun markListenerGapSeen() {
      ListenerLog.markGapSeen(context)
    }

    override fun openNotificationAccessSettings() {
      // Open the granted component's toggle (the legacy shim after an
      // in-place upgrade) so users see it ON, not a confusing OFF Nitro row.
      val component = PaymentNotificationListener.grantedListenerComponents(context).firstOrNull()
        ?: ComponentName(context, PaymentNotificationListener::class.java)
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
    override fun openAppSettings() {
      val intent = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS)
        .setData(Uri.parse("package:${context.packageName}"))
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      context.startActivity(intent)
    }

    override fun peekQueue(): Array<CapturedEvent> {
      val queue = CaptureStore.peek(context)
      return (0 until queue.length()).mapNotNull { i ->
        val obj = queue.optJSONObject(i) ?: return@mapNotNull null
        capturedEventFromJsonObject(obj)
      }.toTypedArray()
    }

    override fun ackQueue(ids: Array<String>) {
      CaptureStore.ack(context, ids.toSet())
    }

    /** Debug builds only: queue a fake capture directly, skipping the notification. */
    override fun debugEnqueue(item: CapturedEventInput) {
      if (context.applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE == 0) return
      val id = UUID.randomUUID().toString()
      val obj = JSONObject().apply {
        put("id", id)
        put("dedupeKey", id)
        put("source", item.source.stringValue)
        put("app", item.app ?: JSONObject.NULL)
        put("appLabel", item.appLabel ?: JSONObject.NULL)
        put("title", item.title)
        put("text", item.text)
        put("amount", item.amount ?: JSONObject.NULL)
        put("merchant", item.merchant ?: JSONObject.NULL)
        put("postedAt", item.postedAt.toLong())
      }
      CaptureStore.append(context, obj)
    }

    override fun addOnCaptureListener(listener: Callback<() -> Unit>): ListenerSubscription {
      synchronized(listeners) {
        listeners.add(listener)
        if (listeners.size == 1) {
          CaptureStore.onAppend = { emitCapture() }
        }
      }
      val remove: Callback<() -> Unit> =
        Callback.native {
          synchronized(listeners) {
            listeners.remove(listener)
            if (listeners.isEmpty()) CaptureStore.onAppend = null
          }
          Unit
        }
      return ListenerSubscription(remove)
    }
  }
}
