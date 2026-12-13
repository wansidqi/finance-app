package com.margelo.nitro.app.nitrobackgroundtasks

import android.content.Context

/**
 * SharedPreferences backing store shared by the periodic worker and the
 * JS-facing hybrid: was a schedule registered (`bg_scheduled_<name>`), and
 * has the native worker fired since JS last consumed it
 * (`bg_pending_<name>`)?
 */
internal object BackgroundTaskStore {
  private const val PREFS = "background_tasks"

  private fun prefs(context: Context) =
    context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

  fun setScheduled(context: Context, name: String, scheduled: Boolean) {
    prefs(context).edit().putBoolean("bg_scheduled_$name", scheduled).commit()
  }

  fun isScheduled(context: Context, name: String): Boolean =
    prefs(context).getBoolean("bg_scheduled_$name", false)

  fun setPending(context: Context, name: String, pending: Boolean) {
    prefs(context).edit().putBoolean("bg_pending_$name", pending).commit()
  }

  fun hasPending(context: Context, name: String): Boolean =
    prefs(context).getBoolean("bg_pending_$name", false)

  /** Returns the pending flag and clears it, so a firing is consumed exactly once. */
  fun consumePending(context: Context, name: String): Boolean {
    val pending = hasPending(context, name)
    if (pending) {
      prefs(context).edit().remove("bg_pending_$name").commit()
    }
    return pending
  }
}
