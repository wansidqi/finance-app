internal import Foundation
internal import NitroModules
internal import NitroModulesCxx

final class HybridDeepLinks: HybridDeepLinksSpec {
  // Process-wide, like the launch URL itself. Guarded by a tiny lock
  // because URLs arrive on the main queue (AppDelegate / scene delegate)
  // while (un)registration comes from the JS thread; the lock only covers
  // mutation/snapshot, never invocation.
  private static let listenersLock = NSLock()
  private static var listeners: [UUID: any Callback<(String), Void>] = [:]

  private static var initialUrl: String?
  /// Last URL consumed (initial capture or emit), for de-duplication:
  /// the same URL can arrive via the legacy `application(_:open:)`,
  /// the scene `openURLContexts`, and `willConnectTo` paths.
  private static var lastHandledUrl: String?

  /// Single entry point for every OS delivery path (see DeepLinkRouter).
  /// The initial (launch) URL is stored for `getInitialUrl()` and never
  /// emitted — JS reads it explicitly after subscribing.
  static func handleUrlString(_ url: String, isInitial: Bool) {
    guard !url.isEmpty else { return }
    listenersLock.lock()
    if lastHandledUrl == url {
      listenersLock.unlock()
      return
    }
    lastHandledUrl = url
    if isInitial && initialUrl == nil {
      initialUrl = url
    }
    let snapshot = Array(listeners.values)
    listenersLock.unlock()

    if isInitial {
      return
    }
    for listener in snapshot {
      listener.callAndForget(url)
    }
  }

  static func getInitialUrl() throws -> Variant_NullType_String {
    listenersLock.lock()
    defer { listenersLock.unlock() }
    if let initialUrl {
      return .second(initialUrl)
    }
    return .first(NullType.null)
  }

  static func addOnUrlListener(listener: any Callback<(String), Void>) throws -> ListenerSubscription {
    let id = UUID()
    listenersLock.lock()
    listeners[id] = listener
    listenersLock.unlock()
    return ListenerSubscription(remove: .native {
      HybridDeepLinks.listenersLock.lock()
      HybridDeepLinks.listeners.removeValue(forKey: id)
      HybridDeepLinks.listenersLock.unlock()
    })
  }
}
