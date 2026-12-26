// `public import` because `BackgroundTaskRegistration` is public for the
// app target's AppDelegate and subclasses NSObject (SE-0409: internal
// imports cannot be referenced from public declaration signatures).
public import Foundation
internal import NitroModules
// Apple's BackgroundTasks framework (BGTaskScheduler / BGAppRefreshTask).
// The local module is named NitroBackgroundTasks (nitro.json apple.moduleName),
// so it cannot collide with Apple's BackgroundTasks framework here.
internal import BackgroundTasks

/// Identifier prefix shared with `BGTaskSchedulerPermittedIdentifiers` in
/// Info.plist: the full identifier is this prefix + the JS task name.
let backgroundTaskIdentifierPrefix = "com.lumvyr.zakattracker.bg."

/// UserDefaults keys. The pending flag is the whole point of this module:
/// iOS cannot run JS in the background under NitroUI, so a fired refresh
/// task only sets `bg_pending_<name>`; JS drains it on next foreground
/// launch (see the spec comment in BackgroundTasks.nitro.ts).
enum BackgroundTaskDefaults {
  static func pendingKey(_ name: String) -> String { "bg_pending_\(name)" }
  static func scheduledKey(_ name: String) -> String { "bg_scheduled_\(name)" }
  static func intervalKey(_ name: String) -> String { "bg_interval_minutes_\(name)" }

  static func hasPending(_ name: String) -> Bool {
    UserDefaults.standard.bool(forKey: pendingKey(name))
  }

  static func setPending(_ name: String, _ pending: Bool) {
    UserDefaults.standard.set(pending, forKey: pendingKey(name))
  }

  static func consumePending(_ name: String) -> Bool {
    let pending = hasPending(name)
    if pending {
      UserDefaults.standard.removeObject(forKey: pendingKey(name))
    }
    return pending
  }

  static func submitRefreshRequest(name: String) {
    let intervalMinutes = UserDefaults.standard.double(forKey: intervalKey(name))
    let identifier = backgroundTaskIdentifierPrefix + name
    let request = BGAppRefreshTaskRequest(identifier: identifier)
    // The OS treats this as the earliest possible start, not a schedule:
    // real runs land in system-chosen windows (battery, charging, radio).
    request.earliestBeginDate = Date(timeIntervalSinceNow: max(intervalMinutes, 15) * 60)
    do {
      try BGTaskScheduler.shared.submit(request)
    } catch {
      // Not fatal (e.g. identifier missing from Info.plist): the schedule
      // flag stays set and JS registration state remains truthful.
      NSLog("[BackgroundTasks] Could not submit %@ request: %@", identifier, String(describing: error))
    }
  }
}

/// Registration entry point called from the app's AppDelegate before
/// launch finishes (BGTaskScheduler requires handlers to be registered
/// before the app finishes launching). Public because AppDelegate is in
/// the app target, outside this module.
@objc public final class BackgroundTaskRegistration: NSObject {
  /// The task names the app registers from JS (see src/services/*-background-task.ts).
  /// Each identifier must also appear in Info.plist's
  /// `BGTaskSchedulerPermittedIdentifiers`.
  private static let taskNames = [
    "zakat-reminder-background-sync",
    "payment-reminder-background-sync",
    "finance-backup-background-sync",
  ]

  public static func register() {
    for name in taskNames {
      let identifier = backgroundTaskIdentifierPrefix + name
      BGTaskScheduler.shared.register(
        forTaskWithIdentifier: identifier,
        using: nil
      ) { task in
        handle(task, name: name)
      }
    }
  }

  private static func handle(_ task: BGTask, name: String) {
    // Set the pending flag for JS to drain at next foreground launch, then
    // schedule the next refresh from the stored interval (if the task is
    // still supposed to be scheduled) exactly like schedulePeriodic does.
    BackgroundTaskDefaults.setPending(name, true)

    let scheduled = UserDefaults.standard.bool(forKey: BackgroundTaskDefaults.scheduledKey(name))
    if scheduled {
      BackgroundTaskDefaults.submitRefreshRequest(name: name)
    }

    task.setTaskCompleted(success: true)
  }
}

/// Static-only hybrid (no JS-constructible instance): all state lives in
/// UserDefaults + BGTaskScheduler. Mirrors the Android implementation.
final class HybridBackgroundTasks: HybridBackgroundTasksSpec {
  static func schedulePeriodic(name: String, minIntervalMinutes: Double) throws {
    UserDefaults.standard.set(minIntervalMinutes, forKey: BackgroundTaskDefaults.intervalKey(name))
    UserDefaults.standard.set(true, forKey: BackgroundTaskDefaults.scheduledKey(name))
    // Replace any outstanding request so re-registering (every app start)
    // doesn't stack duplicates or drift the earliest begin date.
    BGTaskScheduler.shared.cancel(
      taskRequestWithIdentifier: backgroundTaskIdentifierPrefix + name
    )
    BackgroundTaskDefaults.submitRefreshRequest(name: name)
  }

  static func cancelPeriodic(name: String) throws {
    BGTaskScheduler.shared.cancel(
      taskRequestWithIdentifier: backgroundTaskIdentifierPrefix + name
    )
    UserDefaults.standard.removeObject(forKey: BackgroundTaskDefaults.scheduledKey(name))
    UserDefaults.standard.removeObject(forKey: BackgroundTaskDefaults.intervalKey(name))
    BackgroundTaskDefaults.setPending(name, false)
  }

  static func isScheduled(name: String) throws -> Bool {
    return UserDefaults.standard.bool(forKey: BackgroundTaskDefaults.scheduledKey(name))
  }

  static func consumePending(name: String) throws -> Bool {
    return BackgroundTaskDefaults.consumePending(name)
  }

  static func hasPending(name: String) throws -> Bool {
    return BackgroundTaskDefaults.hasPending(name)
  }
}
