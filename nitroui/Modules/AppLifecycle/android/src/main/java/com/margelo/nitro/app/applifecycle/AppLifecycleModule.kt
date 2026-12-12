package com.margelo.nitro.app.applifecycle

import com.margelo.nitroui.runtime.NitroActivity
import com.margelo.nitroui.runtime.NitroActivityInitializer

/**
 * Registers the process-lifecycle observer on [HybridAppLifecycle] when the
 * host Activity starts (before JavaScript runs), mirroring
 * TransactionCaptureModule. Registered via
 * `nitroUI.android.activityInitializer` in this module's package.json.
 */
object AppLifecycleModule : NitroActivityInitializer {
  override fun onCreate(activity: NitroActivity) {
    HybridAppLifecycle.initialize()
  }
}
