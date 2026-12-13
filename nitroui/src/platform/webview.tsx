import { registerView, viewPropsSetters, type SharedViewProps } from 'nitro-ui-renderer'
import { WebView as NativeWebViewSpec } from 'app-webview'

/** Props of the native WebView host view. Size comes from `layout`/`style`. */
export interface WebViewProps extends SharedViewProps {
  /** URL to load: `https://…` or a staged `file://…` document. */
  url?: string
  /** HTML markup string to load. Wins over `url` when both are set. */
  html?: string
}

declare module 'nitro-ui-renderer' {
  interface ViewDefinitionMap {
    WebView: {
      view: InstanceType<typeof NativeWebViewSpec>
      props: WebViewProps
    }
  }
}

const NativeWebView = registerView(
  'WebView',
  () => new NativeWebViewSpec(),
  {
    ...viewPropsSetters,
    url: (view, value) => {
      view.url = value
    },
    html: (view, value) => {
      view.html = value
    },
  },
)

/**
 * Native web view (local `app-webview` module): `WKWebView` on iOS,
 * `android.webkit.WebView` on Android. JavaScript is enabled; DOM storage
 * is disabled. Give it an explicit height via `layout` (e.g.
 * `{ height: 320 }`) — it has no intrinsic size.
 */
export function WebView(props: WebViewProps) {
  return <NativeWebView {...props} />
}
