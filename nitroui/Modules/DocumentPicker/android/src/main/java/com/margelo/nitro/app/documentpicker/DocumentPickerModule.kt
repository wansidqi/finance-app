package com.margelo.nitro.app.documentpicker

import com.margelo.nitroui.runtime.NitroActivity
import com.margelo.nitroui.runtime.NitroActivityInitializer

/**
 * Hands the host Activity to [HybridDocumentPicker] when it starts
 * (before JavaScript runs), mirroring TransactionCapture's module.
 * Registered via `nitroUI.android.activityInitializer` in this module's
 * package.json. The hybrid keeps a weak reference and re-registers an
 * in-flight picker's result callback if the Activity is recreated
 * while the system picker is open.
 */
object DocumentPickerModule : NitroActivityInitializer {
  override fun onCreate(activity: NitroActivity) {
    HybridDocumentPicker.initialize(activity)
  }
}
