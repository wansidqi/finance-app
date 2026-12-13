import { Android, iOS } from 'nitro-core'
import type { View } from 'nitro-ui-renderer/hybrids'

export * from '#nitro/WebView'

/**
 * Native WebView: `WKWebView` on iOS, `android.webkit.WebView` on Android.
 * Set `url` (http(s):// or file://) or `html` (a markup string); when both
 * are set, `html` wins. Size comes from the `layout` prop (no intrinsic
 * measure), so callers should give it an explicit height. JavaScript is
 * enabled; DOM storage is disabled.
 */
@Android({
  language: 'kotlin',
  implementation: { className: 'HybridWebView' },
})
@iOS({
  language: 'swift',
  implementation: { className: 'HybridWebView' },
})
export declare class WebView extends View {
  public constructor()
  /** URL to load: `https://…`, `file://…`, or a plain file path on iOS. */
  url?: string
  /** HTML markup string to load instead of `url`. */
  html?: string
}
