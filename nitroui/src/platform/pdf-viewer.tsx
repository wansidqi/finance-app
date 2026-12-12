import { registerView, viewPropsSetters, type SharedViewProps } from 'nitro-ui-renderer'
import { PdfViewer as NativePdfViewerSpec } from 'app-pdfviewer'

/** Props of the native PdfViewer host view. Size comes from `layout`/`style`. */
export interface PdfViewerProps extends SharedViewProps {
  /** `file://` URI of the PDF to render (pages scroll vertically). */
  uri: string
}

declare module 'nitro-ui-renderer' {
  interface ViewDefinitionMap {
    PdfViewer: {
      view: InstanceType<typeof NativePdfViewerSpec>
      props: PdfViewerProps
    }
  }
}

const NativePdfViewer = registerView(
  'PdfViewer',
  () => new NativePdfViewerSpec(),
  {
    ...viewPropsSetters,
    uri: (view, value) => {
      view.uri = value
    },
  },
)

/**
 * Native PDF viewer (local `app-pdfviewer` module): PDFKit `PDFView` on
 * iOS, PdfRenderer pages in a RecyclerView on Android. Give it an explicit
 * height via `layout` (e.g. `{ height: 320 }`) — it has no intrinsic size.
 */
export function PdfViewer(props: PdfViewerProps) {
  return <NativePdfViewer {...props} />
}
