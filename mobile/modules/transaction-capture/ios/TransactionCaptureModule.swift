import ExpoModulesCore
import Foundation

/// Reads the queue that `LogCardPaymentIntent` (added to the app target by
/// plugins/with-transaction-capture-ios.js) appends to. Both run inside the
/// app's own process, so plain `UserDefaults.standard` is shared between them.
/// The key and item shape must stay in step with that intent.
public class TransactionCaptureModule: Module {
  static let queueKey = "transactionCapture.queue"

  public func definition() -> ModuleDefinition {
    Name("TransactionCapture")

    Events("onCapture")

    /// "shortcut" on iOS: payments arrive from a Shortcuts automation the user sets up.
    Function("captureMode") { "shortcut" }

    Function("hasNotificationAccess") { false }

    Function("openNotificationAccessSettings") {}

    Function("openAppSettings") {}

    Function("peekQueue") { () -> [[String: Any]] in
      return Self.readQueue()
    }

    Function("ackQueue") { (ids: [String]) in
      let remove = Set(ids)
      let kept = Self.readQueue().filter { item in
        guard let id = item["id"] as? String else { return false }
        return !remove.contains(id)
      }
      Self.writeQueue(kept)
    }

    /// Debug builds only: queue a fake capture shaped like a LogCardPaymentIntent run.
    Function("debugEnqueue") { (item: [String: Any]) in
      #if DEBUG
      var entry = item
      if entry["id"] == nil { entry["id"] = UUID().uuidString }
      var items = Self.readQueue()
      items.append(entry)
      Self.writeQueue(items)
      #endif
    }
  }

  static func readQueue() -> [[String: Any]] {
    guard let data = UserDefaults.standard.data(forKey: queueKey),
          let items = try? JSONSerialization.jsonObject(with: data) as? [[String: Any]] else {
      return []
    }
    return items
  }

  static func writeQueue(_ items: [[String: Any]]) {
    if let data = try? JSONSerialization.data(withJSONObject: items) {
      UserDefaults.standard.set(data, forKey: queueKey)
    }
  }
}
