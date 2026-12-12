package com.margelo.nitro.app.documentpicker

import android.content.Context
import android.net.Uri
import android.os.Handler
import android.os.Looper
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.contract.ActivityResultContracts
import androidx.fragment.app.FragmentActivity
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import com.margelo.nitro.core.NullType
import com.margelo.nitro.core.Promise
import java.lang.ref.WeakReference
import java.util.UUID
import java.util.concurrent.Executors

/**
 * The system document picker (SAF `OpenDocument`) through the host
 * Activity's result registry, mirroring nitro-ui-image-picker: register
 * a launcher under a unique key, launch it, and let the registry deliver
 * the result. The Activity reference is weak and cleared on destroy
 * (Lifecycle observer, like nitro-keychain), so a recreated Activity
 * re-registers the callback under the same key instead of dropping an
 * open picker's result.
 *
 * Picked files are copied into cache/picker (see [PickerFiles]) unless
 * `copyToCacheDirectory` is false. One pick at a time: a concurrent call
 * rejects with `[ERR_PICKER_BUSY]` instead of queueing behind the UI.
 */
class HybridDocumentPicker : HybridDocumentPickerSpec() {

  companion object : HybridDocumentPickerSpec.Companion {
    private class Request(
      val promise: Promise<Variant_NullType_Array_PickedDocument_>,
      val mimeTypes: Array<String>,
      val multiple: Boolean,
      val copyToCacheDirectory: Boolean,
    ) {
      val key = "app.documentpicker.${UUID.randomUUID()}"
      var launcher: ActivityResultLauncher<Array<String>>? = null
    }

    // Set by DocumentPickerModule (the NitroActivityInitializer) before
    // JavaScript runs. Always the application context / a weak Activity.
    @Volatile
    private var appContext: Context? = null

    @Volatile
    private var activityRef: WeakReference<FragmentActivity>? = null

    @Volatile
    private var pending: Request? = null

    private val io = Executors.newSingleThreadExecutor()
    private val main = Handler(Looper.getMainLooper())

    internal fun initialize(activity: FragmentActivity) {
      synchronized(this) {
        if (appContext == null) appContext = activity.applicationContext
        activityRef = WeakReference(activity)
        // A picker open across recreation gets its callback back on the
        // new Activity's registry under the same key.
        val request = pending
        if (request != null && request.launcher == null) {
          request.launcher = register(request, activity)
        }
      }
      activity.lifecycle.addObserver(
        LifecycleEventObserver { _, event ->
          if (event == Lifecycle.Event.ON_DESTROY) detachActivity(activity)
        },
      )
    }

    @Synchronized
    private fun detachActivity(activity: FragmentActivity) {
      if (activityRef?.get() === activity) activityRef = null
      // The old registry goes with its Activity; unregistering would
      // drop the result the recreated Activity restores.
      pending?.launcher = null
    }

    private fun currentActivity(): FragmentActivity? {
      val activity = activityRef?.get() ?: return null
      if (activity.isFinishing || activity.isDestroyed) return null
      return activity
    }

    override fun pickDocument(options: DocumentPickerOptions): Promise<Variant_NullType_Array_PickedDocument_> {
      val mimeTypes = options.type?.takeIf { it.isNotEmpty() } ?: arrayOf("*/*")
      val request = Request(
        promise = Promise(),
        mimeTypes = mimeTypes,
        multiple = options.multiple ?: false,
        copyToCacheDirectory = options.copyToCacheDirectory ?: true,
      )
      val busy = synchronized(this) {
        if (pending != null) true else {
          pending = request
          false
        }
      }
      if (busy) {
        return Promise.rejected(
          IllegalStateException("[ERR_PICKER_BUSY] A document picker is already open."),
        )
      }
      val started = launch(request)
      if (!started) {
        synchronized(this) { if (pending === request) pending = null }
        return Promise.rejected(
          IllegalStateException("[ERR_NO_SCREEN] There's no screen to show the picker over."),
        )
      }
      return request.promise
    }

    /** Launches on the main thread; picker entry points already arrive there, this is a guard. */
    private fun launch(request: Request): Boolean {
      if (Looper.myLooper() == Looper.getMainLooper()) return launchOnMain(request)
      var launched = false
      val latch = java.util.concurrent.CountDownLatch(1)
      main.post {
        launched = try {
          launchOnMain(request)
        } catch (_: RuntimeException) {
          false
        }
        latch.countDown()
      }
      latch.await()
      return launched
    }

    private fun launchOnMain(request: Request): Boolean {
      val activity = currentActivity() ?: return false
      try {
        register(request, activity).launch(request.mimeTypes)
      } catch (_: RuntimeException) {
        request.launcher?.unregister()
        request.launcher = null
        return false
      }
      return true
    }

    private fun register(
      request: Request,
      owner: FragmentActivity,
    ): ActivityResultLauncher<Array<String>> {
      val registry = owner.activityResultRegistry
      val launcher = if (request.multiple) {
        registry.register(request.key, ActivityResultContracts.OpenMultipleDocuments()) { uris ->
          finish(request, uris)
        }
      } else {
        registry.register(request.key, ActivityResultContracts.OpenDocument()) { uri ->
          finish(request, listOfNotNull(uri))
        }
      }
      request.launcher = launcher
      return launcher
    }

    /** Unregisters, copies off the main thread, and settles the promise back on it. */
    private fun finish(request: Request, uris: List<Uri>) {
      synchronized(this) {
        if (pending !== request) return
        pending = null
      }
      request.launcher?.unregister()
      request.launcher = null
      if (uris.isEmpty()) {
        request.promise.resolve(Variant_NullType_Array_PickedDocument_.create(NullType.NULL))
        return
      }
      val context = appContext ?: run {
        request.promise.reject(IllegalStateException("[ERR_NO_CONTEXT] DocumentPicker isn't initialized."))
        return
      }
      io.execute {
        val outcome = runCatching {
          uris.map { PickerFiles.describe(context, it, request.copyToCacheDirectory) }.toTypedArray()
        }.recoverCatching { error ->
          if (error.message?.startsWith("[ERR_") == true) throw error
          throw IllegalStateException(
            "[ERR_FILE] The picked file couldn't be copied: ${error.message}",
            error,
          )
        }
        main.post {
          outcome.fold(
            onSuccess = { request.promise.resolve(Variant_NullType_Array_PickedDocument_.create(it)) },
            onFailure = { request.promise.reject(it) },
          )
        }
      }
    }
  }
}
