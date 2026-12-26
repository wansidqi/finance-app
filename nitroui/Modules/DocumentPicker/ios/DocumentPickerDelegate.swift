internal import Foundation
internal import NitroModules
internal import NitroModulesCxx
internal import UIKit

/// Receives the `UIDocumentPickerViewController` callbacks. Copying runs
/// off the main thread; the completion hops back before settling, so the
/// promise resolves on the main queue like the presentation did.
final class DocumentPickerDelegate: NSObject, UIDocumentPickerDelegate {
  private let copyToCacheDirectory: Bool
  private let completion: (Result<Variant_NullType__PickedDocument_, Error>) -> Void

  init(copyToCacheDirectory: Bool, completion: @escaping (Result<Variant_NullType__PickedDocument_, Error>) -> Void) {
    self.copyToCacheDirectory = copyToCacheDirectory
    self.completion = completion
  }

  func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
    completion(.success(.first(NullType.null)))
  }

  func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
    let copy = copyToCacheDirectory
    let completion = self.completion
    DispatchQueue.global(qos: .userInitiated).async {
      let result: Result<Variant_NullType__PickedDocument_, Error>
      do {
        let documents = try urls.map { try PickerFiles.describe($0, copyToCacheDirectory: copy) }
        result = .success(.second(documents))
      } catch {
        result = .failure(error)
      }
      DispatchQueue.main.async {
        completion(result)
      }
    }
  }
}
