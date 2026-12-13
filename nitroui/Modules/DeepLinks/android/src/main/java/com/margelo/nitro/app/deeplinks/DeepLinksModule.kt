package com.margelo.nitro.app.deeplinks

import android.content.Intent
import com.margelo.nitroui.runtime.NitroActivity
import com.margelo.nitroui.runtime.NitroActivityInitializer

/**
 * Hands the host Activity to [HybridDeepLinks] when it starts (before
 * JavaScript runs), mirroring TransactionCaptureModule. Registered via
 * `nitroUI.android.activityInitializer` in this module's package.json.
 *
 * Warm deep links (`singleTask` + `onNewIntent`): `NitroActivity` has no
 * intent hook (checked in nitro-ui-runtime 0.6.0 — no `onNewIntent`
 * override, and the initializer interface is `onCreate`-only). The app's
 * `MainActivity` (app-owned, not part of this module) must forward:
 *
 * ```kotlin
 * override fun onNewIntent(intent: Intent) {
 *   super.onNewIntent(intent)
 *   DeepLinksModule.onNewIntent(intent)
 * }
 * ```
 *
 * Until that lands, the ON_RESUME intent check in
 * `HybridDeepLinks.initialize` still catches intents the framework
 * surfaces via `activity.intent` (e.g. on recreation); a plain warm
 * re-delivery without `setIntent` is the one case that cannot be seen
 * from the module alone.
 */
object DeepLinksModule : NitroActivityInitializer {
  override fun onCreate(activity: NitroActivity) {
    HybridDeepLinks.initialize(activity)
  }

  fun onNewIntent(intent: Intent?) {
    HybridDeepLinks.handleIntent(intent)
  }
}
