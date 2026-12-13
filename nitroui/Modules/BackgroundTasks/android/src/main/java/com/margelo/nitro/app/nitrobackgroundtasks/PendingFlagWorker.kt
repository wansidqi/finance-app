package com.margelo.nitro.app.nitrobackgroundtasks

import android.content.Context
import androidx.work.Worker
import androidx.work.WorkerParameters

/**
 * The native periodic worker. It cannot run JavaScript (NitroUI has no
 * headless JS runtime), so all it does is set the per-task pending flag in
 * [BackgroundTaskStore]; JS drains the flag on the next foreground launch
 * and runs the real task body then.
 */
class PendingFlagWorker(appContext: Context, params: WorkerParameters) : Worker(appContext, params) {
  override fun doWork(): Result {
    val name = inputData.getString(KEY_TASK_NAME) ?: return Result.failure()
    BackgroundTaskStore.setPending(applicationContext, name, true)
    return Result.success()
  }

  companion object {
    const val KEY_TASK_NAME = "task_name"
  }
}
