package com.margelo.nitro.app.transactioncapture

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

/**
 * A small on-device queue of captured payment alerts, kept in
 * SharedPreferences so alerts that arrive while the app (and its JS runtime)
 * is not running are still there the next time it opens. JS reads with
 * peek() and removes only what it has stored with ack(), so a crash between
 * the two never loses an alert.
 */
object CaptureStore {
  private const val PREFS = "transaction_capture"
  private const val KEY_QUEUE = "queue"
  private const val MAX_ITEMS = 300

  /** Set by the module while JS is listening, to wake it when a new alert lands. */
  @Volatile
  var onAppend: (() -> Unit)? = null

  @Synchronized
  fun append(context: Context, item: JSONObject) {
    val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    val queue = JSONArray(prefs.getString(KEY_QUEUE, "[]"))

    // Banks often re-post the same alert (updates, grouped re-renders).
    val dedupeKey = item.optString("dedupeKey")
    for (i in 0 until queue.length()) {
      if (queue.optJSONObject(i)?.optString("dedupeKey") == dedupeKey) return
    }

    queue.put(item)
    val trimmed = if (queue.length() > MAX_ITEMS) {
      JSONArray().also { out ->
        for (i in queue.length() - MAX_ITEMS until queue.length()) out.put(queue.get(i))
      }
    } else queue

    prefs.edit().putString(KEY_QUEUE, trimmed.toString()).apply()
    onAppend?.invoke()
  }

  @Synchronized
  fun peek(context: Context): JSONArray {
    val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    return JSONArray(prefs.getString(KEY_QUEUE, "[]"))
  }

  @Synchronized
  fun ack(context: Context, ids: Collection<String>) {
    if (ids.isEmpty()) return
    val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    val queue = JSONArray(prefs.getString(KEY_QUEUE, "[]"))
    val kept = JSONArray()
    for (i in 0 until queue.length()) {
      val obj = queue.optJSONObject(i) ?: continue
      if (obj.optString("id") !in ids) kept.put(obj)
    }
    prefs.edit().putString(KEY_QUEUE, kept.toString()).apply()
  }
}
