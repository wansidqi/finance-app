// `public import` because this public API (used by the app target's
// AppDelegate / scene delegate) exposes NSObject and URL (SE-0409: internal
// imports cannot be referenced from public declaration signatures).
public import Foundation

/// Public entry point for the app's AppDelegate / scene delegate, which
/// live in the app target outside this module (mirrors
/// `BackgroundTaskRegistration` in Modules/BackgroundTasks). Every URL
/// the OS delivers — cold launch or warm open — funnels through here.
@objc public final class DeepLinkRouter: NSObject {
  /// A URL that launched the app: stored as the initial URL, not emitted.
  public static func handleInitialUrl(_ url: URL) {
    HybridDeepLinks.handleUrlString(url.absoluteString, isInitial: true)
  }

  /// A URL delivered while the app is running: emitted to listeners.
  public static func handleUrl(_ url: URL) {
    HybridDeepLinks.handleUrlString(url.absoluteString, isInitial: false)
  }

  public static func handleUrlString(_ url: String, isInitial: Bool) {
    HybridDeepLinks.handleUrlString(url, isInitial: isInitial)
  }
}
