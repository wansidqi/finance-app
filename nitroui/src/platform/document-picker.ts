import { DocumentPicker, type DocumentPickerOptions, type PickedDocument } from "app-documentpicker";

/**
 * expo-document-picker-shaped subset over the app-documentpicker Nitro
 * module, matching what the mobile vault screens call:
 *
 *   const result = await getDocumentAsync({ type: "*\/*" });
 *   if (result.canceled || !result.assets[0]) return;
 *   const asset = result.assets[0]; // { uri, name, mimeType, size? }
 *
 * `type` accepts expo's `string | string[]` and is normalized to the
 * native `string[]`. The native side resolves `null` on cancel; this
 * wrapper maps that to expo's `{ canceled: true, assets: [] }`.
 * Picked files are copied into the app cache directory by default
 * (`copyToCacheDirectory`), so `uri` is a `file://` URI whose bytes
 * outlive the system picker's grant.
 */
export type { PickedDocument };

export interface GetDocumentOptions {
  /** MIME type or types to offer, e.g. "*\/*", "application/pdf", or ["image/*", "application/pdf"]. */
  type?: string | string[];
  /** Copy the pick into the app cache (default true). */
  copyToCacheDirectory?: boolean;
  /** Allow picking more than one document (default false). */
  multiple?: boolean;
}

export type GetDocumentResult =
  | { canceled: true; assets: [] }
  | { canceled: false; assets: PickedDocument[] };

export async function getDocumentAsync(
  options: GetDocumentOptions = {},
): Promise<GetDocumentResult> {
  const type = options.type === undefined
    ? undefined
    : Array.isArray(options.type)
      ? options.type
      : [options.type];
  const nativeOptions: DocumentPickerOptions = {
    type,
    copyToCacheDirectory: options.copyToCacheDirectory,
    multiple: options.multiple,
  };
  const picked = await DocumentPicker.pickDocument(nativeOptions);
  if (picked === null || picked.length === 0) {
    return { canceled: true, assets: [] };
  }
  return { canceled: false, assets: picked };
}
