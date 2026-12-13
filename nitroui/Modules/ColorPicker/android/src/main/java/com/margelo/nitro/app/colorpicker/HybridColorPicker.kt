package com.margelo.nitro.app.colorpicker

import android.app.AlertDialog
import android.graphics.Color
import android.os.Handler
import android.os.Looper
import android.util.TypedValue
import android.view.View
import android.widget.LinearLayout
import android.widget.SeekBar
import android.widget.TextView
import androidx.fragment.app.FragmentActivity
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import com.margelo.nitro.core.NullType
import com.margelo.nitro.core.Promise
import java.lang.ref.WeakReference
import java.util.Locale

/**
 * RGB-slider colour picker in a framework [AlertDialog] over the host
 * Activity, mirroring DatePicker's Activity handling (weak reference,
 * set by [ColorPickerModule] via the NitroActivityInitializer, cleared
 * on destroy). There is no Material colour-picker dialog in the Android
 * framework and no new dependency is warranted: framework widgets
 * (SeekBar rows + a preview swatch) in a dark DeviceDefault dialog
 * cover the #RRGGBB contract.
 *
 * One picker at a time: a concurrent call rejects with
 * `[ERR_PICKER_BUSY]`. Resolves `null` on cancel (Cancel button, back
 * button / tap-outside) and when the host Activity is destroyed
 * underneath an open dialog.
 */
class HybridColorPicker : HybridColorPickerSpec() {

  companion object : HybridColorPickerSpec.Companion {
    @Volatile
    private var activityRef: WeakReference<FragmentActivity>? = null

    @Volatile
    private var pending: Promise<Variant_NullType_String>? = null

    @Volatile
    private var dialogRef: AlertDialog? = null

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
      try {
        dialogRef?.dismiss()
      } catch (_: RuntimeException) {
        // Window already gone with the Activity; nothing to clean up.
      }
      dialogRef = null
      finishLocked(pending, null)
    }

    private fun currentActivity(): FragmentActivity? {
      val activity = activityRef?.get() ?: return null
      if (activity.isFinishing || activity.isDestroyed) return null
      return activity
    }

    override fun presentColorPicker(options: ColorPickerOptions): Promise<Variant_NullType_String> {
      val promise = Promise<Variant_NullType_String>()
      val busy = synchronized(this) {
        if (pending != null) true else {
          pending = promise
          false
        }
      }
      if (busy) {
        return Promise.rejected(
          IllegalStateException("[ERR_PICKER_BUSY] A colour picker is already open."),
        )
      }
      val (red, green, blue) = parseInitial(options.initialHex)
      val shown = showOnMain(promise, red, green, blue)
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
      red: Int,
      green: Int,
      blue: Int,
    ): Boolean {
      if (Looper.myLooper() == Looper.getMainLooper()) {
        return show(promise, red, green, blue)
      }
      var shown = false
      val latch = java.util.concurrent.CountDownLatch(1)
      main.post {
        shown = try {
          show(promise, red, green, blue)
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
      red: Int,
      green: Int,
      blue: Int,
    ): Boolean {
      val activity = currentActivity() ?: return false
      return try {
        fun dp(value: Float): Int =
          TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, value, activity.resources.displayMetrics).toInt()

        val preview = View(activity)
        preview.layoutParams = LinearLayout.LayoutParams(
          LinearLayout.LayoutParams.MATCH_PARENT,
          dp(48f),
        )
        preview.setBackgroundColor(Color.rgb(red, green, blue))

        val hexLabel = TextView(activity)
        hexLabel.layoutParams = LinearLayout.LayoutParams(
          LinearLayout.LayoutParams.WRAP_CONTENT,
          LinearLayout.LayoutParams.WRAP_CONTENT,
        ).apply { topMargin = dp(8f) }
        hexLabel.text = formatHex(red, green, blue)

        fun channelRow(label: String, initial: Int, onChanged: (Int) -> Unit): LinearLayout {
          val row = LinearLayout(activity).apply {
            orientation = LinearLayout.HORIZONTAL
            layoutParams = LinearLayout.LayoutParams(
              LinearLayout.LayoutParams.MATCH_PARENT,
              LinearLayout.LayoutParams.WRAP_CONTENT,
            ).apply { topMargin = dp(12f) }
          }
          val caption = TextView(activity).apply {
            text = label
            layoutParams = LinearLayout.LayoutParams(dp(28f), LinearLayout.LayoutParams.WRAP_CONTENT)
          }
          val seekBar = SeekBar(activity).apply {
            max = 255
            progress = initial
            layoutParams = LinearLayout.LayoutParams(
              0,
              LinearLayout.LayoutParams.WRAP_CONTENT,
              1f,
            )
          }
          seekBar.setOnSeekBarChangeListener(
            object : SeekBar.OnSeekBarChangeListener {
              override fun onProgressChanged(bar: SeekBar?, progress: Int, fromUser: Boolean) {
                if (fromUser) onChanged(progress)
              }

              override fun onStartTrackingTouch(bar: SeekBar?) = Unit

              override fun onStopTrackingTouch(bar: SeekBar?) = Unit
            },
          )
          row.addView(caption)
          row.addView(seekBar)
          return row
        }

        // Slider values live here so each row updates the shared preview.
        var r = red
        var g = green
        var b = blue
        fun refresh() {
          preview.setBackgroundColor(Color.rgb(r, g, b))
          hexLabel.text = formatHex(r, g, b)
        }

        val container = LinearLayout(activity).apply {
          orientation = LinearLayout.VERTICAL
          setPadding(dp(24f), dp(16f), dp(24f), 0)
        }
        container.addView(preview)
        container.addView(hexLabel)
        container.addView(channelRow("R", red) { r = it; refresh() })
        container.addView(channelRow("G", green) { g = it; refresh() })
        container.addView(channelRow("B", blue) { b = it; refresh() })

        val dialog = AlertDialog.Builder(activity, android.R.style.Theme_DeviceDefault_Dialog_Alert)
          .setTitle("Choose colour")
          .setView(container)
          .setPositiveButton("OK") { _, _ -> finish(promise, formatHex(r, g, b)) }
          .setNegativeButton("Cancel") { _, _ -> finish(promise, null) }
          .create()
        dialog.setOnCancelListener { finish(promise, null) }
        synchronized(this) { dialogRef = dialog }
        dialog.show()
        true
      } catch (_: RuntimeException) {
        false
      }
    }

    private fun finish(promise: Promise<Variant_NullType_String>, hex: String?) {
      synchronized(this) { finishLocked(promise, hex) }
    }

    /** Caller holds the lock (or is detach, which is @Synchronized). */
    private fun finishLocked(promise: Promise<Variant_NullType_String>?, hex: String?) {
      if (dialogRef != null && pending === promise) dialogRef = null
      if (promise == null || pending !== promise) return
      pending = null
      if (hex == null) {
        promise.resolve(Variant_NullType_String.create(NullType.NULL))
      } else {
        promise.resolve(Variant_NullType_String.create(hex))
      }
    }

    private fun formatHex(red: Int, green: Int, blue: Int): String =
      String.format(Locale.US, "#%02x%02x%02x", red, green, blue)

    /** (r, g, b) for a valid #RRGGBB (any case), else black. */
    private fun parseInitial(initialHex: String?): Triple<Int, Int, Int> {
      val trimmed = initialHex?.trim().orEmpty()
      val match = Regex("""^#([0-9a-fA-F]{2})([0-9a-fA-F]{2})([0-9a-fA-F]{2})$""").matchEntire(trimmed)
        ?: return Triple(0, 0, 0)
      val (r, g, b) = match.destructured
      return Triple(r.toInt(16), g.toInt(16), b.toInt(16))
    }
  }
}
