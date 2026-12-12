import { Android, iOS } from 'nitro-core'
import type { View } from 'nitro-ui-renderer/hybrids'

export * from '#nitro/PdfViewer'

/**
 * Native PDF view: renders every page of the PDF at `uri` (a `file://`
 * path) as a vertically scrollable stack. Size comes from the `layout`
 * prop (the native layout node has no intrinsic measure), so callers
 * should give it an explicit height.
 */
@Android({
  language: 'kotlin',
  implementation: { className: 'HybridPdfViewer' },
})
@iOS({
  language: 'swift',
  implementation: { className: 'HybridPdfViewer' },
})
export declare class PdfViewer extends View {
  public constructor()
  /** `file://` URI (or plain path / `content://` on Android) of the PDF to show. */
  uri?: string
}
