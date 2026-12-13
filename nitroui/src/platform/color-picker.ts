import { ColorPicker } from "app-colorpicker";

/**
 * Opens the native colour picker (RGB sliders dialog on Android,
 * UIColorPickerViewController on iOS) seeded with `initialHex` and
 * resolves with the picked colour as lowercase "#RRGGBB", or `null`
 * when the user cancels. Rejects if a picker is already open or no
 * screen is available to present over.
 *
 * `initialHex` is validated here: anything that is not a #RRGGBB
 * string shows black (the native side re-validates as a backstop),
 * and a malformed native result is treated as a cancel rather than
 * handing callers a bad colour.
 */
export async function pickColor(initialHex?: string): Promise<string | null> {
  const seeded = isValidHexColor(initialHex) ? initialHex : undefined;
  const picked = await ColorPicker.presentColorPicker({ initialHex: seeded });
  return picked !== null && isValidHexColor(picked) ? picked.toLowerCase() : null;
}

/** Strict #RRGGBB check (either case). */
export function isValidHexColor(value: string | null | undefined): value is string {
  return value != null && /^#[0-9a-fA-F]{6}$/.test(value);
}
