/**
 * One document the user picked.
 *
 * `uri` is a `file://` URI into the app cache directory: the picker copies
 * the picked file there (expo-document-picker's `copyToCacheDirectory`
 * behavior) so its bytes outlive the system picker's temporary grant.
 * Pass `copyToCacheDirectory: false` to get the provider's own URI instead
 * (a `content://` URI on Android).
 */
export interface PickedDocument {
  /** `file://` URI of the cached copy (or the provider URI when not copied). */
  uri: string
  /** Display name of the picked file, e.g. "MyKad front.pdf". */
  name: string
  /** Size in bytes when the platform could report it. */
  size?: number
  /** MIME type when the platform could determine it. */
  mimeType?: string
}
