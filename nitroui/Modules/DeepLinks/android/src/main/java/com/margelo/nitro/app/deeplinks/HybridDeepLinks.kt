package com.margelo.nitro.app.deeplinks

import android.app.Activity
import android.content.Intent
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.NullType
import com.margelo.nitro.core.callAndForget
import com.margelo.nitroui.runtime.NitroActivity
import java.lang.ref.WeakReference

class HybridDeepLinks : HybridDeepLinksSpec() {

  companion object : HybridDeepLinksSpec.Companion {
    private val listeners = mutableSetOf<Callback<(url: String) -> Unit>>()

    @Volatile
    private var initialUrl: String? = null

    /** Last URL consumed (initial capture or emit), for de-duplication. */
    @Volatile
    private var lastHandledUrl: String? = null

    private var activityRef: WeakReference<Activity>? = null
    private var observerActivity: WeakReference<Activity>? = null

    /**
     * Called by [DeepLinksModule] when the host Activity is created
     * (before JavaScript runs). Captures the launch intent's data as the
     * initial URL, and watches resumes for a changed intent.
     *
     * Reality check on subsequent VIEW intents: `NitroActivity` does NOT
     * override `onNewIntent`, and `NitroActivityInitializer` only has
     * `onCreate` — there is no SDK hook for `singleTask` re-delivery, and
     * the default `Activity.onNewIntent` does not call `setIntent`, so a
     * warm deep link would otherwise be dropped silently. Two paths cover
     * it here, in order:
     *  1. [handleIntent] — the ready-made forwarder the app's
     *     `MainActivity.onNewIntent` should call (see DeepLinksModule).
     *  2. The ON_RESUME observer below — catches the cases the framework
     *     does surface through `activity.intent` (activity recreation
     *     with the new intent, or any forwarder that calls `setIntent`).
     * De-duplication against [lastHandledUrl] makes the paths compose
     * without double delivery.
     */
    internal fun initialize(activity: NitroActivity) {
      activityRef = WeakReference<Activity>(activity)
      captureIntent(activity.intent, isInitial = true)
      if (observerActivity?.get() === activity) return
      observerActivity = WeakReference<Activity>(activity)
      activity.lifecycle.addObserver(
        LifecycleEventObserver { _, event ->
          if (event == Lifecycle.Event.ON_RESUME) {
            val current = activityRef?.get()
            if (current != null) captureIntent(current.intent, isInitial = false)
          }
        },
      )
    }

    /** Forwarder for `MainActivity.onNewIntent` (app-owned, outside this module). */
    fun handleIntent(intent: Intent?) {
      captureIntent(intent, isInitial = false)
    }

    /** Entry point used by the resume observer and [handleIntent]. */
    internal fun captureIntent(intent: Intent?, isInitial: Boolean) {
      val url = intent?.dataString?.takeIf { it.isNotEmpty() } ?: return
      handleUrl(url, isInitial)
    }

    internal fun handleUrl(url: String, isInitial: Boolean) {
      val snapshot: List<Callback<(url: String) -> Unit>>
      synchronized(listeners) {
        if (lastHandledUrl == url) return
        lastHandledUrl = url
        if (isInitial && initialUrl == null) {
          initialUrl = url
        }
        snapshot = listeners.toList()
      }
      // The initial URL is consumed via getInitialUrl(), never emitted:
      // at launch there are no listeners yet, and a recreated Activity
      // re-capturing its launch intent must not replay it either.
      if (isInitial) return
      for (listener in snapshot) {
        try {
          listener.callAndForget(url)
        } catch (_: Throwable) {
          // A listener whose JS runtime is gone must not break the others.
        }
      }
    }

    override fun getInitialUrl(): Variant_NullType_String =
      initialUrl?.let { Variant_NullType_String.create(it) }
        ?: Variant_NullType_String.create(NullType.NULL)

    override fun addOnUrlListener(
      listener: Callback<(url: String) -> Unit>,
    ): ListenerSubscription {
      synchronized(listeners) {
        listeners.add(listener)
      }
      val remove: Callback<() -> Unit> =
        Callback.native {
          synchronized(listeners) {
            listeners.remove(listener)
          }
          Unit
        }
      return ListenerSubscription(remove)
    }
  }
}
