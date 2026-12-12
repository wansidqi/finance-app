internal import Foundation
internal import NitroModules

final class HybridTransactionCapture: HybridTransactionCaptureSpec {
  // Process-wide, like the queue itself. Nothing on iOS emits to these
  // listeners (the Expo module likewise never sent its capture event on
  // iOS; the queue is drained when the app next runs), but subscriptions
  // are stored and removable so callers keep one cross-platform pattern.
  private static var listeners: [UUID: any Callback<(), Void>] = [:]

  /// "shortcut" on iOS: payments arrive from a Shortcuts automation the user sets up.
  static func captureMode() throws -> CaptureMode {
    return .shortcut
  }

  static func hasNotificationAccess() throws -> Bool {
    return false
  }

  static func isListenerConnected() throws -> Bool {
    return false
  }

  static func reconnectListener() throws {}

  static func listenerLog() throws -> RawListenerLog {
    return RawListenerLog(connectedAt: 0, lostAt: 0, gapFrom: 0, gapTo: 0, gapSeen: true)
  }

  static func markListenerGapSeen() throws {}

  static func openNotificationAccessSettings() throws {}

  static func openAppSettings() throws {}

  static func peekQueue() throws -> [CapturedEvent] {
    return TransactionCaptureQueue.readEvents()
  }

  static func ackQueue(ids: [String]) throws {
    let remove = Set(ids)
    let kept = TransactionCaptureQueue.readRaw().filter { item in
      guard let id = item["id"] as? String else { return false }
      return !remove.contains(id)
    }
    TransactionCaptureQueue.writeRaw(kept)
  }

  /// Debug builds only: queue a fake capture shaped like a LogCardPaymentIntent run.
  static func debugEnqueue(item: CapturedEventInput) throws {
    #if DEBUG
    var items = TransactionCaptureQueue.readRaw()
    items.append(TransactionCaptureQueue.rawItem(from: item, id: UUID().uuidString))
    TransactionCaptureQueue.writeRaw(items)
    #endif
  }

  static func addOnCaptureListener(listener: any Callback<(), Void>) throws -> ListenerSubscription {
    let id = UUID()
    listeners[id] = listener
    return ListenerSubscription(remove: .native {
      HybridTransactionCapture.listeners.removeValue(forKey: id)
    })
  }
}
