package com.margelo.nitro.app.nitrobackgroundtasks

import com.margelo.nitroui.runtime.NitroActivity
import com.margelo.nitroui.runtime.NitroActivityInitializer

/**
 * Hands the application context to [HybridBackgroundTasks] when the host
 * Activity starts (before JavaScript runs), mirroring TransactionCapture's
 * module. Registered via `nitroUI.android.activityInitializer` in this
 * module's package.json. WorkManager itself is initialized by
 * androidx.startup (see the module AndroidManifest) — this only supplies
 * the Context the hybrid's static methods need.
 */
object BackgroundTasksModule : NitroActivityInitializer {
  override fun onCreate(activity: NitroActivity) {
    HybridBackgroundTasks.initialize(activity)
  }
}
