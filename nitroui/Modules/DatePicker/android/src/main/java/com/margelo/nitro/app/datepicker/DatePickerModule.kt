package com.margelo.nitro.app.datepicker

import com.margelo.nitroui.runtime.NitroActivity
import com.margelo.nitroui.runtime.NitroActivityInitializer

/**
 * Hands the host Activity to [HybridDatePicker] when it starts
 * (before JavaScript runs), mirroring DocumentPicker's module.
 * Registered via `nitroUI.android.activityInitializer` in this
 * module's package.json.
 */
object DatePickerModule : NitroActivityInitializer {
  override fun onCreate(activity: NitroActivity) {
    HybridDatePicker.initialize(activity)
  }
}
