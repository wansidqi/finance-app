export interface ColorPickerOptions {
  /**
   * Initial colour to show, as #RRGGBB. Defaults to black when omitted
   * or invalid. The struct itself stays required (Nitro dislikes
   * all-optional params in other shapes); only this field is optional.
   */
  initialHex?: string
}
