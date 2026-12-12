internal import Foundation
internal import NitroModules
internal import NitroUIRenderer
internal import PDFKit
internal import UIKit

/// Host view for the PdfViewer spec: a plain container owning a `PDFView`
/// (PDFKit) that fills it. Follows HybridNavigationStack's pattern — own the
/// UIKit view, `LayoutNode`, `parentReference` and stored gesture recognizers;
/// size comes from the layout prop, so the node needs no measure function.
final class HybridPdfViewer: HybridPdfViewerSpec {
  typealias AllowedChildrenType = Never

  let view = UIView()
  let layoutNode = LayoutNode()
  var parentReference: (any HybridViewSpec)?
  var gestureRecognizers: [any HybridGestureRecognizerSpec] = []

  private let pdfView = PDFView()

  override init() throws {
    try super.init()
    pdfView.displayMode = .singlePageContinuous
    pdfView.autoScales = true
    pdfView.backgroundColor = .clear
    pdfView.frame = view.bounds
    pdfView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    view.addSubview(pdfView)
  }

  var uri: String? {
    get { storedUri }
    set {
      guard storedUri != newValue else { return }
      storedUri = newValue
      loadDocument()
    }
  }

  private var storedUri: String?

  private func loadDocument() {
    pdfView.document = nil
    guard let storedUri, !storedUri.isEmpty else { return }
    let url: URL
    if storedUri.hasPrefix("file://") {
      guard let fileUrl = URL(string: storedUri) else { return }
      url = fileUrl
    } else {
      url = URL(fileURLWithPath: storedUri)
    }
    pdfView.document = PDFDocument(url: url)
  }
}
