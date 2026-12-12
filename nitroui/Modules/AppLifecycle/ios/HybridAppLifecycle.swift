internal import Foundation
internal import NitroModules
internal import UIKit

final class HybridAppLifecycle: HybridAppLifecycleSpec {
  private static let stateActive = "active"
  private static let stateBackground = "background"

  // Process-wide, like the lifecycle itself. Guarded by a tiny lock because
  // events arrive on the main queue while (un)registration comes from the
  // JS thread; the lock only covers mutation/snapshot, never invocation.
  private static let listenersLock = NSLock()
  private static var listeners: [UUID: any Callback<(String), Void>] = [:]

  private static var currentState = stateActive
  private static var observersRegistered = false
  private static var observerTokens: [any NSObjectProtocol] = []

  /// Lazily registers the UIApplication lifecycle observers on first use,
  /// so no AppDelegate changes are needed.
  private static func ensureObserversRegistered() {
    listenersLock.lock()
    if observersRegistered {
      listenersLock.unlock()
      return
    }
    observersRegistered = true
    listenersLock.unlock()

    let center = NotificationCenter.default
    let foregroundToken = center.addObserver(
      forName: UIApplication.willEnterForegroundNotification,
      object: nil,
      queue: .main
    ) { _ in
      HybridAppLifecycle.setState(stateActive)
    }
    let backgroundToken = center.addObserver(
      forName: UIApplication.didEnterBackgroundNotification,
      object: nil,
      queue: .main
    ) { _ in
      HybridAppLifecycle.setState(stateBackground)
    }

    listenersLock.lock()
    observerTokens.append(foregroundToken)
    observerTokens.append(backgroundToken)
    listenersLock.unlock()
  }

  private static func setState(_ state: String) {
    listenersLock.lock()
    if currentState == state {
      listenersLock.unlock()
      return
    }
    currentState = state
    let snapshot = Array(listeners.values)
    listenersLock.unlock()

    for listener in snapshot {
      listener.callAndForget(state)
    }
  }

  static func getState() throws -> String {
    ensureObserversRegistered()
    listenersLock.lock()
    let state = currentState
    listenersLock.unlock()
    return state
  }

  static func addOnStateChangeListener(listener: any Callback<(String), Void>) throws -> ListenerSubscription {
    ensureObserversRegistered()
    let id = UUID()
    listenersLock.lock()
    listeners[id] = listener
    listenersLock.unlock()
    return ListenerSubscription(remove: .native {
      HybridAppLifecycle.listenersLock.lock()
      HybridAppLifecycle.listeners.removeValue(forKey: id)
      HybridAppLifecycle.listenersLock.unlock()
    })
  }
}
