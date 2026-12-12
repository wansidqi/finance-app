package com.margelo.nitro.app.transactioncapture

import com.margelo.nitroui.runtime.NitroActivity
import com.margelo.nitroui.runtime.NitroActivityInitializer

/**
 * Hands the application context to [HybridTransactionCapture] when the host
 * Activity starts (before JavaScript runs), mirroring nitro-links'
 * LinksModule. Registered via `nitroUI.android.activityInitializer` in this
 * module's package.json.
 */
object TransactionCaptureModule : NitroActivityInitializer {
  override fun onCreate(activity: NitroActivity) {
    HybridTransactionCapture.initialize(activity)
  }
}
