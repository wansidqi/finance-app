import { hideAmountsAtom } from "@/state/privacy.state";
import { useAtom } from "jotai";
import { useCallback } from "react";

const MASK = "RM****";

// Intl formatters are expensive to construct, so keep one of each variant for
// the process lifetime instead of building them on every formatRM call.
const WHOLE_NUMBER = new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 });
const DECIMAL_NUMBER = new Intl.NumberFormat(undefined, {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/**
 * Formats a Ringgit amount, respecting the app-wide "hide amounts" toggle.
 * Pass `alwaysShow: true` for values that aren't sensitive (e.g. the Nisab
 * threshold, which is a public reference figure, not personal wealth) —
 * those stay visible even while everything else is masked.
 */
export function useFormatRM() {
  const [hideAmounts, setHideAmounts] = useAtom(hideAmountsAtom);

  const formatRM = useCallback(
    (value: number, options?: { decimals?: boolean; alwaysShow?: boolean }): string => {
      if (hideAmounts && !options?.alwaysShow) return MASK;

      // Sen are always two digits: RM24.90, never RM24.9 or RM24.905. Without
      // `decimals`, a whole amount stays short (RM25) for headline figures.
      const decimals = (options?.decimals ?? false) || Math.round(value * 100) % 100 !== 0;
      return `RM${(decimals ? DECIMAL_NUMBER : WHOLE_NUMBER).format(value)}`;
    },
    [hideAmounts],
  );

  return { formatRM, hideAmounts, setHideAmounts };
}
