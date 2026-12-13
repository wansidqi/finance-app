package com.margelo.nitro.app.colorpicker

import com.margelo.nitroui.runtime.NitroActivity
import com.margelo.nitroui.runtime.NitroActivityInitializer

/**
 * Hands the host Activity to [HybridColorPicker] when it starts
 * (before JavaScript runs), mirroring DatePicker's module.
 * Registered via `nitroUI.android.activityInitializer` in this
 * module's package.json.
 */
object ColorPickerModule : NitroActivityInitializer {
  override fun onCreate(activity: NitroActivity) {
    HybridColorPicker.initialize(activity)
  }
}
