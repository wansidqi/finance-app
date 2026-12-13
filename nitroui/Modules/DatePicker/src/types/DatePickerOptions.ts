export interface DatePickerOptions {
  /** Initial date to show, as YYYY-MM-DD. Defaults to today when omitted or invalid. */
  initialDateISO?: string
  /**
   * Picker mode. Only "date" is supported today; kept as an optional
   * string so the struct stays required (Nitro dislikes all-optional
   * params in other shapes) while leaving room for future modes.
   */
  mode?: string
}
