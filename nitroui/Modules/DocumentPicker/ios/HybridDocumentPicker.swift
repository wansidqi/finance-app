internal import Foundation
internal import NitroModules
internal import UIKit
internal import UniformTypeIdentifiers

/// `UIDocumentPickerViewController` presented from the frontmost
/// controller, mirroring nitro-ui-image-picker's presentation. The
/// delegate receives security-scoped URLs; [PickerFiles] copies each
/// into Caches/picker inside the access scope unless
/// `copyToCacheDirectory` is false. One picker at a time — UIKit cannot
/// present a second over a controller that is already presenting.
final class HybridDocumentPicker: HybridDocumentPickerSpec {
  private static var pending: (any Promise<Variant_NullType__PickedDocument_>)?
  private static var delegate: NSObject?

  static func pickDocument(options: DocumentPickerOptions) throws -> any Promise<Variant_NullType__PickedDocument_> {
    let presenter = try Self.presenter(busy: pending != nil)

    let contentTypes = MimeTypeMapping.contentTypes(from: options.type ?? [])
    let picker = UIDocumentPickerViewController(forOpeningContentTypes: contentTypes)
    picker.allowsMultipleSelection = options.multiple ?? false

    let promise = Promise___DocumentPicker__Variant_NullType__PickedDocument__cxx.pending()
    let delegate = DocumentPickerDelegate(copyToCacheDirectory: options.copyToCacheDirectory ?? true) { result in
      HybridDocumentPicker.finish(result)
    }
    picker.delegate = delegate
    pending = promise
    HybridDocumentPicker.delegate = delegate
    presenter.present(picker, animated: true)
    return promise
  }

  private static func finish(_ result: Result<Variant_NullType__PickedDocument_, Error>) {
    guard let promise = pending else { return }
    pending = nil
    delegate = nil
    switch result {
    case .success(let value): promise.resolve(result: value)
    case .failure(let error): promise.reject(error: error)
    }
  }

  private static func presenter(busy: Bool) throws -> UIViewController {
    guard !busy else { throw RuntimeError("[ERR_PICKER_BUSY] A document picker is already open.") }
    guard let presenter = frontmostController() else {
      throw RuntimeError("[ERR_NO_SCREEN] There's no screen to show the picker over.")
    }
    return presenter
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
}
