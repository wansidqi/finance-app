internal import Foundation
internal import NitroModules
internal import UIKit

/// `UIColorPickerViewController` presented modally from the frontmost
/// controller — the same presentation spot DatePicker/DocumentPicker
/// use. Alpha is disabled: the contract is opaque #RRGGBB. The system
/// picker's Done button finishes via `ColorPickerDelegate`
/// (`colorPickerViewControllerDidFinish`), which resolves the latest
/// tracked colour; there is no separate cancel affordance in this
/// controller, so finishing without changing anything resolves the
/// initial colour. One picker at a time — UIKit cannot present a
/// second over a controller that is already presenting.
final class HybridColorPicker: HybridColorPickerSpec {
  private static var pending: (any Promise<Variant_NullType_String>)?
  private static var pickerDelegate: ColorPickerDelegate?

  static func presentColorPicker(options: ColorPickerOptions) throws -> any Promise<Variant_NullType_String> {
    guard pending == nil else {
      throw RuntimeError("[ERR_PICKER_BUSY] A colour picker is already open.")
    }
    guard frontmostController() != nil else {
      throw RuntimeError("[ERR_NO_SCREEN] There's no screen to show the picker over.")
    }

    let promise = Promise___ColorPicker__Variant_NullType_String_cxx.pending()
    pending = promise

    let initial = parseInitial(options.initialHex)
    let delegate = ColorPickerDelegate(initialColor: initial) { color in
      finish(.success(.second(hexString(from: color))))
    }
    pickerDelegate = delegate

    // JS entry points normally arrive on the main thread; dispatch as a guard.
    if Thread.isMainThread {
      present(initialColor: initial, delegate: delegate)
    } else {
      DispatchQueue.main.async { present(initialColor: initial, delegate: delegate) }
    }
    return promise
  }

  private static func present(initialColor: UIColor, delegate: ColorPickerDelegate) {
    guard let presenter = frontmostController() else {
      finish(.failure(RuntimeError("[ERR_NO_SCREEN] There's no screen to show the picker over.")))
      return
    }
    let picker = UIColorPickerViewController()
    picker.supportsAlpha = false
    picker.selectedColor = initialColor
    picker.delegate = delegate
    presenter.present(picker, animated: true)
  }

  private static func finish(_ result: Result<Variant_NullType_String, Error>) {
    guard let promise = pending else { return }
    pending = nil
    pickerDelegate = nil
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

  /// A valid #RRGGBB (any case) as a colour, else black.
  private static func parseInitial(_ initialHex: String?) -> UIColor {
    guard let hex = parseHex(initialHex) else { return .black }
    return UIColor(
      red: CGFloat((hex >> 16) & 0xFF) / 255,
      green: CGFloat((hex >> 8) & 0xFF) / 255,
      blue: CGFloat(hex & 0xFF) / 255,
      alpha: 1
    )
  }

  private static func parseHex(_ initialHex: String?) -> UInt32? {
    guard let trimmed = initialHex?.trimmingCharacters(in: .whitespacesAndNewlines),
          trimmed.hasPrefix("#"), trimmed.count == 7,
          let value = UInt32(trimmed.dropFirst(), radix: 16)
    else { return nil }
    return value
  }

  private static func hexString(from color: UIColor) -> String {
    var red: CGFloat = 0
    var green: CGFloat = 0
    var blue: CGFloat = 0
    var alpha: CGFloat = 0
    let resolved = color.resolvedColor(using: UITraitCollection.current)
    if !resolved.getRed(&red, green: &green, blue: &blue, alpha: &alpha) {
      // Non-RGB colours (pattern/CMYK) cannot come out of the picker in
      // practice; fall back to black rather than failing the pick.
      red = 0
      green = 0
      blue = 0
    }
    func channel(_ value: CGFloat) -> Int {
      min(255, max(0, Int((value * 255).rounded())))
    }
    return String(
      format: "#%02x%02x%02x",
      channel(red), channel(green), channel(blue)
    )
  }
}
