package com.margelo.nitro.app.webview

import android.view.ViewGroup
import android.webkit.WebView
import android.widget.FrameLayout
import com.margelo.nitro.renderer.AndroidHost
import com.margelo.nitro.renderer.NativeView
import com.margelo.nitro.renderer.ViewOperations
import com.margelo.nitro.renderer.ViewState

/**
 * Host view for the WebView spec: a [FrameLayout] container owning a
 * [WebView] that fills it. Size comes from the layout prop (no intrinsic
 * measure, like HybridNavigationStack's ViewState without a Measure).
 * JavaScript is enabled; DOM storage is disabled.
 */
class HybridWebView
private constructor(
  private val container: FrameLayout,
  private val webView: WebView,
  override val nativeState: ViewState,
) : HybridWebViewSpec(), NativeView, ViewOperations by nativeState {

  init {
    nativeState.bind(this)
  }

  override var url: String? = null
    set(value) {
      if (field == value) return
      field = value
      loadContent()
    }

  override var html: String? = null
    set(value) {
      if (field == value) return
      field = value
      loadContent()
    }

  /** `html` wins over `url` when both are set; clearing one reloads the other. */
  private fun loadContent() {
    val markup = html
    if (!markup.isNullOrEmpty()) {
      webView.loadDataWithBaseURL(null, markup, "text/html", "utf-8", null)
      return
    }
    val target = url
    if (target.isNullOrEmpty()) {
      webView.loadDataWithBaseURL(null, "", "text/html", "utf-8", null)
      return
    }
    webView.loadUrl(target)
  }

  companion object : HybridWebViewSpec.Companion {
    override fun constructor(): HybridWebView {
      val context = AndroidHost.context
      val container = FrameLayout(context)
      val webView = WebView(context).apply {
        layoutParams = FrameLayout.LayoutParams(
          ViewGroup.LayoutParams.MATCH_PARENT,
          ViewGroup.LayoutParams.MATCH_PARENT,
        )
        settings.javaScriptEnabled = true
        settings.domStorageEnabled = false
        // Vault previews load a staged file:// .html document.
        @Suppress("DEPRECATION")
        settings.allowFileAccess = true
      }
      container.addView(webView)
      return HybridWebView(container, webView, ViewState(container))
    }
  }
}
