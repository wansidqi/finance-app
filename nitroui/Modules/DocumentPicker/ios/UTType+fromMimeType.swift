internal import Foundation
internal import UniformTypeIdentifiers

/// Maps expo-style MIME patterns to the `UTType`s `UIDocumentPickerViewController`
/// opens with. Best-effort: exact types go through `UTType(mimeType:)`,
/// `<type>/*` wildcards map to the matching top-level type, and anything
/// unrecognized is dropped — the caller falls back to `.data` (everything)
/// when nothing maps, so the picker still opens.
enum MimeTypeMapping {
  static func contentTypes(from mimeTypes: [String]) -> [UTType] {
    var seen = Set<String>()
    var result: [UTType] = []
    for raw in mimeTypes {
      let mime = raw.trimmingCharacters(in: .whitespaces).lowercased()
      guard let type = utType(forMime: mime), seen.insert(type.identifier).inserted else { continue }
      result.append(type)
    }
    return result.isEmpty ? [.data] : result
  }

  private static func utType(forMime mime: String) -> UTType? {
    if mime == "*/*" || mime == "*" || mime.isEmpty { return .data }
    if mime.hasSuffix("/*") {
      switch mime.dropLast(2) {
      case "image": return .image
      case "audio": return .audio
      case "video": return .movie
      case "text": return .text
      default: return .data
      }
    }
    if let exact = UTType(mimeType: mime) { return exact }
    // UTType(mimeType:) misses a few common ones on some OS versions.
    switch mime {
    case "application/pdf": return .pdf
    case "application/json": return .json
    case "text/plain": return .plainText
    case "text/html": return .html
    case "image/png": return .png
    case "image/jpeg": return .jpeg
    case "image/gif": return .gif
    default: return nil
    }
  }
}
