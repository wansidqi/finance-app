package com.margelo.nitro.app.nitrobackgroundtasks

import android.content.Context
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.PeriodicWorkRequest
import androidx.work.WorkManager
import androidx.work.workDataOf
import java.util.concurrent.TimeUnit

/**
 * Static-only hybrid (no JS-constructible instance): all state lives in
 * WorkManager + [BackgroundTaskStore]. See the spec comment — native
 * workers only set the pending flag; JS bodies run on next foreground
 * launch when the flag is drained.
 */
class HybridBackgroundTasks : HybridBackgroundTasksSpec() {

  companion object : HybridBackgroundTasksSpec.Companion {
    // Set by BackgroundTasksModule (the NitroActivityInitializer) before
    // JavaScript starts. Always the application context.
    private lateinit var context: Context

    internal fun initialize(context: Context) {
      this.context = context.applicationContext
    }

    private fun uniqueWorkName(name: String) = "bg_$name"

    override fun schedulePeriodic(name: String, minIntervalMinutes: Double) {
      // WorkManager's periodic floor is 15 minutes; anything smaller the
      // caller asks for is clamped to that (expo-background-task has the
      // same 15-minute floor). KEEP: re-registering an already-scheduled
      // task (every app start) must not reset its schedule.
      val minutes = minIntervalMinutes.toLong().coerceAtLeast(15)
      val request = PeriodicWorkRequest.Builder(PendingFlagWorker::class.java, minutes, TimeUnit.MINUTES)
        .setInputData(workDataOf(PendingFlagWorker.KEY_TASK_NAME to name))
        .build()
      WorkManager.getInstance(context).enqueueUniquePeriodicWork(
        uniqueWorkName(name),
        ExistingPeriodicWorkPolicy.KEEP,
        request,
      )
      BackgroundTaskStore.setScheduled(context, name, true)
    }

    override fun cancelPeriodic(name: String) {
      WorkManager.getInstance(context).cancelUniqueWork(uniqueWorkName(name))
      BackgroundTaskStore.setScheduled(context, name, false)
      BackgroundTaskStore.setPending(context, name, false)
    }

    override fun isScheduled(name: String): Boolean =
      BackgroundTaskStore.isScheduled(context, name)

    override fun consumePending(name: String): Boolean =
      BackgroundTaskStore.consumePending(context, name)

    override fun hasPending(name: String): Boolean =
      BackgroundTaskStore.hasPending(context, name)
  }
}
