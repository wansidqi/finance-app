internal import UIKit

/// Tracks the latest colour picked in the `UIColorPickerViewController`
/// and forwards it when the picker finishes (its Done button calls
/// `colorPickerViewControllerDidFinish`). Kept in its own file and
/// retained by `HybridColorPicker` for the picker's lifetime — UIKit
/// holds the delegate weakly.
final class ColorPickerDelegate: NSObject, UIColorPickerViewControllerDelegate {
  private(set) var latestColor: UIColor
  private let onFinish: (UIColor) -> Void

  init(initialColor: UIColor, onFinish: @escaping (UIColor) -> Void) {
    self.latestColor = initialColor
    self.onFinish = onFinish
    super.init()
  }

  func colorPickerViewController(_ viewController: UIColorPickerViewController, didSelect color: UIColor, continuously: Bool) {
    latestColor = color
  }

  func colorPickerViewControllerDidFinish(_ viewController: UIColorPickerViewController) {
    // Belt-and-braces: the picker's own selected colour is authoritative
    // at finish time even if a selection callback raced the Done tap.
    latestColor = viewController.selectedColor
    onFinish(latestColor)
  }
}
