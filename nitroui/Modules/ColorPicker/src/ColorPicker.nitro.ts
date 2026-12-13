import { Android, iOS, type HybridObject } from 'nitro-core'
import type { ColorPickerOptions } from './types/ColorPickerOptions'

export * from '#nitro/ColorPicker'

/**
 * System colour picker (RGB sliders in an AlertDialog on Android,
 * UIColorPickerViewController on iOS).
 *
 * Static like DatePicker: there is no per-instance state — at most one
 * picker can be open at a time, process-wide.
 */
@iOS({ language: 'swift', implementation: { className: 'HybridColorPicker' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridColorPicker' } })
export declare class ColorPicker extends HybridObject {
  /**
   * Presents the native colour picker seeded with `options.initialHex`
   * (#RRGGBB; black when omitted/invalid) and resolves with the picked
   * colour as a lowercase "#RRGGBB" string, or `null` when the user
   * cancels. Rejects if a picker is already open or no screen is
   * available.
   */
  static presentColorPicker(options: ColorPickerOptions): Promise<string | null>
}
