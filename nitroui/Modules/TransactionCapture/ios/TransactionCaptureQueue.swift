internal import Foundation

/// Reads the queue that `LogCardPaymentIntent` (added to the app target,
/// see ios/NitroUI/LogCardPaymentIntent.swift) appends to. Both run inside
/// the app's own process, so plain `UserDefaults.standard` is shared
/// between them. The key and item shape must stay in step with that intent.
enum TransactionCaptureQueue {
  static let queueKey = "transactionCapture.queue"

  static func readRaw() -> [[String: Any]] {
    guard let data = UserDefaults.standard.data(forKey: queueKey),
          let items = try? JSONSerialization.jsonObject(with: data) as? [[String: Any]] else {
      return []
    }
    return items
  }

  static func writeRaw(_ items: [[String: Any]]) {
    if let data = try? JSONSerialization.data(withJSONObject: items) {
      UserDefaults.standard.set(data, forKey: queueKey)
    }
  }

  /// Typed view of the queue. Items without a string id are dropped: every
  /// producer (the intent, debugEnqueue) writes one, so an id-less item is
  /// malformed and could never be acked. Unknown sources fall back to this
  /// platform's source for the same reason.
  static func readEvents() -> [CapturedEvent] {
    return readRaw().compactMap { item in
      guard let id = item["id"] as? String else { return nil }
      return CapturedEvent(
        id: id,
        source: (item["source"] as? String).flatMap(CapturedEventSource.init(fromString:)) ?? .iosShortcut,
        app: item["app"] as? String,
        appLabel: item["appLabel"] as? String,
        title: item["title"] as? String ?? "",
        text: item["text"] as? String ?? "",
        amount: item["amount"] as? String,
        merchant: item["merchant"] as? String,
        postedAt: (item["postedAt"] as? NSNumber)?.doubleValue ?? 0,
      )
    }
  }

  /// The raw dictionary debugEnqueue appends, shaped like a
  /// LogCardPaymentIntent run (including integer epoch milliseconds).
  static func rawItem(from input: CapturedEventInput, id: String) -> [String: Any] {
    var entry: [String: Any] = [
      "id": id,
      "source": input.source.stringValue,
      "title": input.title,
      "text": input.text,
      "postedAt": Int(input.postedAt),
    ]
    if let app = input.app { entry["app"] = app }
    if let appLabel = input.appLabel { entry["appLabel"] = appLabel }
    if let amount = input.amount { entry["amount"] = amount }
    if let merchant = input.merchant { entry["merchant"] = merchant }
    return entry
  }
}
