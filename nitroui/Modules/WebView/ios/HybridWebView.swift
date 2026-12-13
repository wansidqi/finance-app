internal import Foundation
internal import NitroModules
internal import NitroUIRenderer
internal import UIKit
internal import WebKit

/// Host view for the WebView spec: a plain container owning a `WKWebView`
/// that fills it. Follows HybridNavigationStack's pattern — own the UIKit
/// view, `LayoutNode`, `parentReference` and stored gesture recognizers;
/// size comes from the layout prop, so the node needs no measure function.
final class HybridWebView: HybridWebViewSpec {
  typealias AllowedChildrenType = Never

  let view = UIView()
  let layoutNode = LayoutNode()
  var parentReference: (any HybridViewSpec)?
  var gestureRecognizers: [any HybridGestureRecognizerSpec] = []

  private let webView = WKWebView()

  override init() throws {
    try super.init()
    webView.frame = view.bounds
    webView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    view.addSubview(webView)
  }

  deinit {
    webView.stopLoading()
  }

  var url: String? {
    get { storedUrl }
    set {
      guard storedUrl != newValue else { return }
      storedUrl = newValue
      loadContent()
    }
  }

  var html: String? {
    get { storedHtml }
    set {
      guard storedHtml != newValue else { return }
      storedHtml = newValue
      loadContent()
    }
  }

  private var storedUrl: String?
  private var storedHtml: String?

  /// `html` wins over `url` when both are set; clearing one reloads the other.
  private func loadContent() {
    if let storedHtml, !storedHtml.isEmpty {
      webView.loadHTMLString(storedHtml, baseURL: nil)
      return
    }
    webView.stopLoading()
    webView.loadHTMLString("", baseURL: nil)
    guard let storedUrl, !storedUrl.isEmpty else { return }
    let url: URL
    if storedUrl.hasPrefix("file://") {
      guard let fileUrl = URL(string: storedUrl) else { return }
      url = fileUrl
    } else if storedUrl.hasPrefix("http://") || storedUrl.hasPrefix("https://") {
      guard let webUrl = URL(string: storedUrl) else { return }
      url = webUrl
    } else {
      url = URL(fileURLWithPath: storedUrl)
    }
    webView.load(URLRequest(url: url))
  }
}
