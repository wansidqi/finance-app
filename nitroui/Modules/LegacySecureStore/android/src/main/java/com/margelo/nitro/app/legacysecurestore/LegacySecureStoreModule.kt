package com.margelo.nitro.app.legacysecurestore

import com.margelo.nitroui.runtime.NitroActivity
import com.margelo.nitroui.runtime.NitroActivityInitializer

/**
 * Hands the application context to [HybridLegacySecureStore] when the host
 * Activity starts (before JavaScript runs), mirroring TransactionCaptureModule.
 * Registered via `nitroUI.android.activityInitializer` in this module's
 * package.json.
 */
object LegacySecureStoreModule : NitroActivityInitializer {
  override fun onCreate(activity: NitroActivity) {
    HybridLegacySecureStore.initialize(activity)
  }
}
