package com.margelo.nitro.app.datepicker

import android.app.DatePickerDialog
import android.os.Handler
import android.os.Looper
import androidx.fragment.app.FragmentActivity
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import com.margelo.nitro.core.NullType
import com.margelo.nitro.core.Promise
import java.lang.ref.WeakReference
import java.util.Calendar

/**
 * System `DatePickerDialog` over the host Activity, mirroring
 * DocumentPicker's Activity handling (weak reference, set by
 * [DatePickerModule] via the NitroActivityInitializer, cleared on
 * destroy). Chosen over a custom Compose/dialog view because it is
 * the platform picker mobile's `@react-native-community/datetimepicker`
 * Android path also uses, survives OEM-localized month/day strings,
 * and needs no extra dependencies.
 *
 * One picker at a time: a concurrent call rejects with
 * `[ERR_PICKER_BUSY]`. Resolves `null` on cancel (back button /
 * tap-outside) and when the host Activity is destroyed underneath
 * an open dialog (the dialog cannot survive recreation).
 */
class HybridDatePicker : HybridDatePickerSpec() {

  companion object : HybridDatePickerSpec.Companion {
    @Volatile
    private var activityRef: WeakReference<FragmentActivity>? = null

    @Volatile
    private var pending: Promise<Variant_NullType_String>? = null

    private val main = Handler(Looper.getMainLooper())

    internal fun initialize(activity: FragmentActivity) {
      synchronized(this) {
        activityRef = WeakReference(activity)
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
      // A dialog tied to the destroyed Activity will never call back.
      finishLocked(pending, null)
    }

    private fun currentActivity(): FragmentActivity? {
      val activity = activityRef?.get() ?: return null
      if (activity.isFinishing || activity.isDestroyed) return null
      return activity
    }

    override fun presentDatePicker(options: DatePickerOptions): Promise<Variant_NullType_String> {
      val promise = Promise<Variant_NullType_String>()
      val busy = synchronized(this) {
        if (pending != null) true else {
          pending = promise
          false
        }
      }
      if (busy) {
        return Promise.rejected(
          IllegalStateException("[ERR_PICKER_BUSY] A date picker is already open."),
        )
      }
      val (year, month, day) = parseInitial(options.initialDateISO)
      val shown = showOnMain(promise, year, month, day)
      if (!shown) {
        synchronized(this) { if (pending === promise) pending = null }
        return Promise.rejected(
          IllegalStateException("[ERR_NO_SCREEN] There's no screen to show the picker over."),
        )
      }
      return promise
    }

    /** Shows on the main thread; entry points already arrive there, this is a guard. */
    private fun showOnMain(
      promise: Promise<Variant_NullType_String>,
      year: Int,
      month: Int,
      day: Int,
    ): Boolean {
      if (Looper.myLooper() == Looper.getMainLooper()) {
        return show(promise, year, month, day)
      }
      var shown = false
      val latch = java.util.concurrent.CountDownLatch(1)
      main.post {
        shown = try {
          show(promise, year, month, day)
        } catch (_: RuntimeException) {
          false
        }
        latch.countDown()
      }
      latch.await()
      return shown
    }

    private fun show(
      promise: Promise<Variant_NullType_String>,
      year: Int,
      month: Int,
      day: Int,
    ): Boolean {
      val activity = currentActivity() ?: return false
      return try {
        val dialog = DatePickerDialog(
          activity,
          android.R.style.Theme_Material_Dialog_Alert,
          { _, y, m, d -> finish(promise, formatIso(y, m, d)) },
          year,
          month,
          day,
        )
        dialog.setOnCancelListener { finish(promise, null) }
        dialog.show()
        true
      } catch (_: RuntimeException) {
        false
      }
    }

    private fun finish(promise: Promise<Variant_NullType_String>, iso: String?) {
      synchronized(this) { finishLocked(promise, iso) }
    }

    /** Caller holds the lock (or is detach, which is @Synchronized). */
    private fun finishLocked(promise: Promise<Variant_NullType_String>?, iso: String?) {
      if (promise == null || pending !== promise) return
      pending = null
      if (iso == null) {
        promise.resolve(Variant_NullType_String.create(NullType.NULL))
      } else {
        promise.resolve(Variant_NullType_String.create(iso))
      }
    }

    private fun formatIso(year: Int, monthZeroBased: Int, day: Int): String =
      "%04d-%02d-%02d".format(year, monthZeroBased + 1, day)

    /** (year, monthZeroBased, day) for a valid YYYY-MM-DD, else today. */
    private fun parseInitial(initialDateISO: String?): Triple<Int, Int, Int> {
      val today = Calendar.getInstance()
      val trimmed = initialDateISO?.trim().orEmpty()
      val match = Regex("""^(\d{4})-(\d{2})-(\d{2})$""").matchEntire(trimmed)
        ?: return Triple(today.get(Calendar.YEAR), today.get(Calendar.MONTH), today.get(Calendar.DAY_OF_MONTH))
      val (y, m, d) = match.destructured
      val year = y.toInt()
      val month = m.toInt() - 1
      val day = d.toInt()
      val cal = Calendar.getInstance()
      cal.isLenient = false
      cal.clear()
      cal.set(year, month, day)
      return try {
        // Strict parse: nonsense like 2026-02-31 throws instead of rolling over.
        cal.time
        Triple(year, month, day)
      } catch (_: IllegalArgumentException) {
        Triple(today.get(Calendar.YEAR), today.get(Calendar.MONTH), today.get(Calendar.DAY_OF_MONTH))
      }
    }
  }
}
