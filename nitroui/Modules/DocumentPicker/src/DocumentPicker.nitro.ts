import { Android, iOS, type HybridObject } from 'nitro-core'
import type { DocumentPickerOptions } from './types/DocumentPickerOptions'
import type { PickedDocument } from './types/PickedDocument'

export * from '#nitro/DocumentPicker'

/**
 * Presents the system document picker (SAF `OpenDocument` on Android,
 * `UIDocumentPickerViewController` on iOS) and resolves with the picked
 * documents, copied into the app cache directory so their bytes outlive
 * the picker's temporary grant (see {@linkcode PickedDocument}).
 *
 * Static like TransactionCapture: there is no per-instance state — the
 * open picker (if any) is process-wide, so only one pick can be in flight.
 * Resolves `null` when the user cancels.
 */
@iOS({ language: 'swift', implementation: { className: 'HybridDocumentPicker' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridDocumentPicker' } })
export declare class DocumentPicker extends HybridObject {
  /**
   * Opens the system picker and resolves with the picked documents, or
   * `null` if the user cancelled. Rejects if a picker is already open.
   */
  static pickDocument(options: DocumentPickerOptions): Promise<PickedDocument[] | null>
}
