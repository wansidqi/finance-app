import { DatePicker } from "app-datepicker";

/**
 * Opens the system date picker (DatePickerDialog on Android, UIDatePicker
 * in an action sheet on iOS) and resolves with the picked day as
 * YYYY-MM-DD, or `null` when the user cancels. Rejects if a picker is
 * already open or no screen is available to present over.
 *
 * `initialISO` is validated here: anything that is not a real
 * YYYY-MM-DD calendar day falls back to today (the native side
 * re-validates as a backstop).
 */
export async function pickDate(initialISO?: string): Promise<string | null> {
  const initialDateISO = isValidIsoDate(initialISO) ? initialISO : undefined;
  const picked = await DatePicker.presentDatePicker({ initialDateISO, mode: "date" });
  // The native side formats from calendar components, so this should
  // always hold; treat anything unexpected as a cancel rather than
  // handing sheets a malformed date.
  return picked !== null && isValidIsoDate(picked) ? picked : null;
}

/** Strict YYYY-MM-DD check: shape plus a real calendar day (2026-02-31 fails). */
export function isValidIsoDate(value: string | null | undefined): value is string {
  if (value == null || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return (
    date.getUTCFullYear() === y && date.getUTCMonth() + 1 === m && date.getUTCDate() === d
  );
}
