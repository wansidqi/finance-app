package com.margelo.nitro.app.transactioncapture

import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.provider.Settings

/**
 * Runs right after this app is updated. The update unbinds the alert listener,
 * and some phones leave it unbound until the app is next opened, so payments
 * in between would be missed. Asking for a rebind here closes that gap; the
 * listener then catches up on alerts still in the shade.
 */
class PackageReplacedReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action != Intent.ACTION_MY_PACKAGE_REPLACED) return
    try {
      if (!hasAccess(context)) return
      if (PaymentNotificationListener.connected) return
      ListenerLog.markFoundDisconnected(context)
      PaymentNotificationListener.requestReconnect(context)
    } catch (_: Throwable) {
      // Never let a failed rebind crash the app on update.
    }
  }

  private fun hasAccess(context: Context): Boolean {
    val enabled = Settings.Secure.getString(context.contentResolver, "enabled_notification_listeners").orEmpty()
    val component = ComponentName(context, PaymentNotificationListener::class.java)
    return enabled.split(":").any { ComponentName.unflattenFromString(it) == component }
  }
}
