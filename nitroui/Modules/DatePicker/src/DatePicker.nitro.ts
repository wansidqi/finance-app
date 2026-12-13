import { Android, iOS, type HybridObject } from 'nitro-core'
import type { DatePickerOptions } from './types/DatePickerOptions'

export * from '#nitro/DatePicker'

/**
 * System date picker (DatePickerDialog on Android, UIDatePicker in an
 * action sheet on iOS), mirroring mobile's
 * `@react-native-community/datetimepicker` usage via its DateField.
 *
 * Static like DocumentPicker/AppLifecycle: there is no per-instance
 * state — at most one picker can be open at a time, process-wide.
 */
@iOS({ language: 'swift', implementation: { className: 'HybridDatePicker' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridDatePicker' } })
export declare class DatePicker extends HybridObject {
  /**
   * Presents the native date picker seeded with `options.initialDateISO`
   * (YYYY-MM-DD; today when omitted/invalid) and resolves with the
   * picked date as YYYY-MM-DD, or `null` when the user cancels.
   * Rejects if a picker is already open or no screen is available.
   */
  static presentDatePicker(options: DatePickerOptions): Promise<string | null>
}
