package com.margelo.nitro.app.transactioncapture

import org.json.JSONObject

/**
 * Converts one queued capture (as written by [PaymentNotificationListener]
 * or debugEnqueue) into the spec struct. Unknown sources fall back to this
 * platform's capture source: every producer on Android writes
 * "android_notification", so anything else is a malformed debug item.
 */
internal fun capturedEventFromJsonObject(obj: JSONObject): CapturedEvent {
  fun optionalString(key: String): String? {
    if (!obj.has(key) || obj.isNull(key)) return null
    return obj.optString(key)
  }

  return CapturedEvent(
    id = obj.optString("id"),
    source = CapturedEventSource.fromString(obj.optString("source"))
      ?: CapturedEventSource.ANDROID_NOTIFICATION,
    app = optionalString("app"),
    appLabel = optionalString("appLabel"),
    title = obj.optString("title"),
    text = obj.optString("text"),
    amount = optionalString("amount"),
    merchant = optionalString("merchant"),
    postedAt = obj.optLong("postedAt").toDouble(),
  )
}
