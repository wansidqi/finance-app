package com.margelo.nitro.app.transactioncapture

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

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
      // Either component counts: after an in-place upgrade over the Expo
      // build, only the legacy-name shim may hold the grant.
      val granted = PaymentNotificationListener.grantedListenerComponents(context)
      if (granted.isEmpty()) return
      if (PaymentNotificationListener.connected) return
      ListenerLog.markFoundDisconnected(context)
      granted.forEach { PaymentNotificationListener.requestReconnect(context, it) }
    } catch (_: Throwable) {
      // Never let a failed rebind crash the app on update.
    }
  }
}
