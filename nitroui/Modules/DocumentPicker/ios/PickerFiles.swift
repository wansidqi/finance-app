internal import Foundation
internal import NitroModules
internal import UniformTypeIdentifiers

/// Copies picked documents into Caches/picker and describes them — the
/// `copyToCacheDirectory` contract: the picker's security-scoped URL is
/// only readable inside the `startAccessingSecurityScopedResource` scope,
/// so the bytes are copied out before that scope ends.
enum PickerFiles {
  static func describe(_ url: URL, copyToCacheDirectory: Bool) throws -> PickedDocument {
    let name = url.lastPathComponent.isEmpty ? "document" : url.lastPathComponent
    let mimeType = mimeType(of: url, name: name)
    guard copyToCacheDirectory else {
      let size = (try? url.resourceValues(forKeys: [.fileSizeKey]))?.fileSize
      return PickedDocument(uri: url.absoluteString, name: name, size: size.map(Double.init), mimeType: mimeType)
    }

    let accessed = url.startAccessingSecurityScopedResource()
    defer {
      if accessed { url.stopAccessingSecurityScopedResource() }
    }
    let caches = try FileManager.default.url(
      for: .cachesDirectory,
      in: .userDomainMask,
      appropriateFor: nil,
      create: true
    )
    let dir = caches.appendingPathComponent("picker", isDirectory: true)
    try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
    let destination = dir.appendingPathComponent("\(UUID().uuidString)-\(name)")
    try FileManager.default.copyItem(at: url, to: destination)
    let size = (try? FileManager.default.attributesOfItem(atPath: destination.path)[.size] as? NSNumber)?.doubleValue
    return PickedDocument(uri: destination.absoluteString, name: name, size: size, mimeType: mimeType)
  }

  private static func mimeType(of url: URL, name: String) -> String? {
    if let identifier = (try? url.resourceValues(forKeys: [.typeIdentifierKey]))?.typeIdentifier,
       let type = UTType(typeIdentifier: identifier),
       let mime = type.preferredMIMEType {
      return mime
    }
    let ext = (name as NSString).pathExtension.lowercased()
    if !ext.isEmpty, let type = UTType(filenameExtension: ext) {
      return type.preferredMIMEType
    }
    return nil
  }
}
