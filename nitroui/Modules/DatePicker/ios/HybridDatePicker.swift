internal import Foundation
internal import NitroModules
internal import NitroModulesCxx
internal import UIKit

/// `UIDatePicker` (mode `.date`) held in a `UIAlertController` action
/// sheet, presented from the frontmost controller — the same
/// presentation DocumentPicker uses for `UIDocumentPickerViewController`.
/// Chosen over a hosted SwiftUI sheet/modal because it needs no view
/// hierarchy of our own: UIAlertController retains the picker via its
/// `accessoryView`, and Done/Cancel are plain actions. One picker at a
/// time — UIKit cannot present a second over a controller that is
/// already presenting.
final class HybridDatePicker: HybridDatePickerSpec {
  private static var pending: (any Promise<Variant_NullType_String>)?

  static func presentDatePicker(options: DatePickerOptions) throws -> any Promise<Variant_NullType_String> {
    guard pending == nil else {
      throw RuntimeError("[ERR_PICKER_BUSY] A date picker is already open.")
    }
    guard frontmostController() != nil else {
      throw RuntimeError("[ERR_NO_SCREEN] There's no screen to show the picker over.")
    }

    let promise = Promise___DatePicker__Variant_NullType_String_cxx.pending()
    pending = promise

    let initial = parseInitial(options.initialDateISO)
    // JS entry points normally arrive on the main thread; dispatch as a guard.
    if Thread.isMainThread {
      present(pickerWithDate(initial))
    } else {
      DispatchQueue.main.async { present(pickerWithDate(initial)) }
    }
    return promise
  }

  private static func pickerWithDate(_ date: Date) -> UIDatePicker {
    let picker = UIDatePicker()
    picker.datePickerMode = .date
    picker.locale = Locale.current
    picker.preferredDatePickerStyle = .automatic
    picker.date = date
    return picker
  }

  private static func present(_ picker: UIDatePicker) {
    guard let presenter = frontmostController() else {
      finish(.failure(RuntimeError("[ERR_NO_SCREEN] There's no screen to show the picker over.")))
      return
    }
    let alert = UIAlertController(title: "Choose date", message: "\n\n\n\n\n\n\n\n\n", preferredStyle: .actionSheet)
    // Standard trick: park the wheel picker inside the alert message area.
    alert.setValue(picker, forKey: "accessoryView")
    alert.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in
      finish(.success(.first(NullType.null)))
    })
    alert.addAction(UIAlertAction(title: "Done", style: .default) { _ in
      finish(.success(.second(isoString(from: picker.date, timeZone: picker.timeZone ?? TimeZone.current))))
    })
    presenter.present(alert, animated: true)
  }

  private static func finish(_ result: Result<Variant_NullType_String, Error>) {
    guard let promise = pending else { return }
    pending = nil
    switch result {
    case .success(let value): promise.resolve(result: value)
    case .failure(let error): promise.reject(error: error)
    }
  }

  /// The controller on top: the key window's root, then whatever it presents
  /// (a modal sheet from the stack navigator, say), skipping any on its way out.
  private static func frontmostController() -> UIViewController? {
    let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
    let window = scenes.first(where: { $0.activationState == .foregroundActive })?.keyWindow
      ?? scenes.lazy.compactMap(\.keyWindow).first
    var controller = window?.rootViewController
    while let presented = controller?.presentedViewController, !presented.isBeingDismissed {
      controller = presented
    }
    return controller
  }

  /// Local-noon date for a valid YYYY-MM-DD, else now. Noon avoids any
  /// DST-midnight edge shifting the displayed day.
  private static func parseInitial(_ initialDateISO: String?) -> Date {
    let fallback = Date()
    guard let trimmed = initialDateISO?.trimmingCharacters(in: .whitespacesAndNewlines),
          !trimmed.isEmpty else { return fallback }
    let parts = trimmed.split(separator: "-", omittingEmptySubsequences: false)
    guard parts.count == 3,
          parts[0].count == 4, parts[1].count == 2, parts[2].count == 2,
          let year = Int(parts[0]), let month = Int(parts[1]), let day = Int(parts[2])
    else { return fallback }
    var comps = DateComponents()
    comps.year = year
    comps.month = month
    comps.day = day
    comps.hour = 12
    let calendar = Calendar.current
    guard let date = calendar.date(from: comps) else { return fallback }
    let roundTrip = calendar.dateComponents([.year, .month, .day], from: date)
    guard roundTrip.year == year, roundTrip.month == month, roundTrip.day == day else { return fallback }
    return date
  }

  private static func isoString(from date: Date, timeZone: TimeZone) -> String {
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = timeZone
    let comps = calendar.dateComponents([.year, .month, .day], from: date)
    return String(
      format: "%04d-%02d-%02d",
      comps.year ?? 0, comps.month ?? 0, comps.day ?? 0
    )
  }
}
