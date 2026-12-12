import BackgroundTasks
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
    nitroUIRegisterAppModules()
    // BGTaskScheduler handlers must be registered before launch finishes.
    // The handlers only set a per-task pending flag in UserDefaults; JS
    // drains the flags (and runs the real task bodies) on the next
    // foreground launch — NitroUI has no headless JS runtime. See
    // Modules/BackgroundTasks/ios/HybridBackgroundTasks.swift.
    // NOTE: `import BackgroundTasks` above must resolve to the local
    // BackgroundTasks module (for BackgroundTaskRegistration), not Apple's
    // BackgroundTasks framework of the same name.
    BackgroundTaskRegistration.register()
    registerDevLoader()
    return super.application(application, didFinishLaunchingWithOptions: launchOptions)
  }
}
