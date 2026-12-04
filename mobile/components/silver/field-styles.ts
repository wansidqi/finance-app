/**
 * Shared class strings for form controls, so every sheet and modal reads the
 * same: rounded-2xl teal-outlined fields on a raised teal ground, light
 * verdigris for the selected state (gold is reserved for due/overdue).
 * Use with `className`.
 */

/** Field label, above a control. */
export const labelClass = "mb-1.5 font-sans-semibold text-[13px] leading-4 text-ink-soft";

/** A text input. */
export const fieldClass =
  "min-h-[52px] rounded-2xl border border-verdigris-deep bg-ground-hi px-4 font-sans text-[16px] leading-[22px] text-ink";

/** A non-text control box (date, time, picker trigger) laid out as a row. */
export const boxClass =
  "min-h-[52px] flex-row items-center rounded-2xl border border-verdigris-deep bg-ground-hi px-4";

/** Pill chip / segmented option. Pair with chipTextClass. */
export const chipClass = (selected: boolean) =>
  `min-h-[44px] flex-1 items-center justify-center rounded-full border px-4 ${
    selected ? "border-verdigris-lt bg-verdigris-deep" : "border-verdigris-deep"
  }`;

export const chipTextClass = (selected: boolean) =>
  `text-center text-[14px] leading-5 ${
    selected ? "font-sans-semibold text-ink-bright" : "font-sans text-ink"
  }`;

/** Helper / error text under a control. */
export const hintClass = "mt-1.5 font-sans text-[12px] leading-4 text-ink-soft";
