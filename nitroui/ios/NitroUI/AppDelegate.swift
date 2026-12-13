import NitroBackgroundTasks
import DeepLinks
import NitroNotificationsHost
import NitroUIApp
import NitroUIDev
import NitroUIRuntime
import UIKit

@main
final class AppDelegate: NitroUIAppDelegate {
  override func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?
  ) -> Bool {
    // nitro-ui-notifications: must be installed before module registration
    // so it owns/chains the UNUserNotificationCenter delegate (see its README).
    Notifications.install()
    nitroUIRegisterAppModules()
    // BGTaskScheduler handlers must be registered before launch finishes.
    // The handlers only set a per-task pending flag in UserDefaults; JS
    // drains the flags (and runs the real task bodies) on the next
    // foreground launch — NitroUI has no headless JS runtime. See
    // Modules/BackgroundTasks/ios/HybridBackgroundTasks.swift.
    // NOTE: the local module is named NitroBackgroundTasks (nitro.json
    // apple.moduleName) so it cannot collide with Apple's BackgroundTasks
    // framework, which HybridBackgroundTasks.swift imports internally.
    BackgroundTaskRegistration.register()
    registerDevLoader()
    // Deep links (Modules/DeepLinks): a URL that launched the app via the
    // legacy (non-scene) path. With scenes, the same URL also arrives via
    // DeepLinkSceneDelegate.willConnectTo — the module de-duplicates.
    if let url = launchOptions?[.url] as? URL {
      DeepLinkRouter.handleInitialUrl(url)
    }
    return super.application(application, didFinishLaunchingWithOptions: launchOptions)
  }

  /// Legacy open-URL path (no scene delegate involvement). Warm scene
  /// URLs arrive via DeepLinkSceneDelegate instead; both funnel into
  /// DeepLinkRouter, which de-duplicates consecutive repeats.
  override func application(
    _ app: UIApplication,
    open url: URL,
    options: [UIApplication.OpenURLOptionsKey: Any] = [:]
  ) -> Bool {
    DeepLinkRouter.handleUrl(url)
    return true
  }

  override func application(
    _ application: UIApplication,
    continue userActivity: NSUserActivity,
    restorationHandler: @escaping ([UIUserActivityRestoring]?) -> Void
  ) -> Bool {
    if userActivity.activityType == NSUserActivityTypeBrowsingWeb, let url = userActivity.webpageURL {
      DeepLinkRouter.handleUrl(url)
      return true
    }
    return false
  }

  /// Point the scene at DeepLinkSceneDelegate (defined below, same file)
  /// so scene-delivered URLs reach the DeepLinks module. The base class
  /// keeps the UISceneConfiguration name ("Default Configuration").
  override func application(
    _ application: UIApplication,
    configurationForConnecting connectingSceneSession: UISceneSession,
    options: UIScene.ConnectionOptions
  ) -> UISceneConfiguration {
    let configuration = super.application(
      application,
      configurationForConnecting: connectingSceneSession,
      options: options
    )
    configuration.delegateClass = DeepLinkSceneDelegate.self
    return configuration
  }
}

/// Scene delegate that forwards URLs to the DeepLinks module before
/// handing control to the SDK scene delegate (which mounts the JS root).
/// Subclasses NitroUISceneDelegate directly because the app's own
/// SceneDelegate is final and not owned by the DeepLinks change; its
/// behaviour is unchanged apart from the added URL forwarding.
final class DeepLinkSceneDelegate: NitroUISceneDelegate {
  override func scene(
    _ scene: UIScene,
    willConnectTo session: UISceneSession,
    options connectionOptions: UIScene.ConnectionOptions
  ) {
    // Cold-launch URL: store as the initial URL before JS mounts.
    for context in connectionOptions.urlContexts {
      DeepLinkRouter.handleInitialUrl(context.url)
    }
    if let userActivity = connectionOptions.userActivities.first(
      where: { $0.activityType == NSUserActivityTypeBrowsingWeb }
    ), let url = userActivity.webpageURL {
      DeepLinkRouter.handleInitialUrl(url)
    }
    // Cold-launch notification tap: this override replaces SceneDelegate
    // (whose willConnectTo calls this), so forward it here or the tap
    // that launched the app is lost (nitro-ui-notifications README).
    Notifications.sceneWillConnect(options: connectionOptions)
    super.scene(scene, willConnectTo: session, options: connectionOptions)
  }

  override func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
    for context in URLContexts {
      DeepLinkRouter.handleUrl(context.url)
    }
  }

  override func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
    if userActivity.activityType == NSUserActivityTypeBrowsingWeb, let url = userActivity.webpageURL {
      DeepLinkRouter.handleUrl(url)
    }
  }
}
