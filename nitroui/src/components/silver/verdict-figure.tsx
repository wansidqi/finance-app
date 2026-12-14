import { useEffect, useRef } from "react";
import { Text, View } from "nitro-ui-renderer";
import { CONTENT_INSET, palette } from "../../constants/palette";
import { fontDisplay } from "../../theme/fonts";
import { useWindowWidth } from "../../hooks/use-window-width";
import { useAnimatedNumber } from "../../hooks/use-animated-number";

type Props = {
  /** Already-formatted amount from useFormatRM (e.g. "RM797.50", or the mask "RM****"), or a plain count. */
  amount: string;
  /** 54 for the screen verdict; 28/32 for secondary figures. Plain text at every size (see port notes). */
  size?: number;
  /** Small unit before the figure. Default "RM"; pass null for a bare count. */
  unit?: string | null;
  /** Override the figure / unit colours (e.g. white on a coloured card). Plain-text size only. */
  color?: string;
  unitColor?: string;
  /**
   * Opt-in roll motion at verdict size: the raw value behind `amount`, tweened
   * with useAnimatedNumber and formatted by `animatedFormat` (full amount incl.
   * unit, e.g. "RM-1,234.00"). Ignored for masked/placeholder amounts and at
   * secondary size, matching mobile's plain secondary figures.
   */
  animatedValue?: number;
  animatedFormat?: (n: number) => string;
};

/**
 * The large figure: a small unit and a Sora numeral (mobile's shipped face is
 * fonts.display, applied here as the bundled fontDisplay). Plain text at
 * every size. The unit label sits at 40% of the figure size in inkSoft at
 * verdict size (14px at secondary size).
 *
 * Port notes: mobile rolls its digits in at verdict size (RollingFigure
 * odometer columns); the nitro port did the same until on-device builds
 * showed wide figures crushing into dots/slivers — Starlight squeezes or
 * clips the per-digit columns (flexShrink/minWidth/explicit column widths
 * did not hold on device, e.g. RM389,047.00 / RM2,112,800.00 heroes), and
 * Sora is not tabular ('0' advances 0.756em, wider than the old 0.62em
 * column, so wide glyphs clipped too). A single plain Text node renders
 * reliably at verdict size, so the per-digit roll is dropped here (the
 * ≥40 path keeps mobile's hardcoded inkBright; color prop is plain-size
 * only, as in mobile). Callers may opt back into motion with
 * animatedValue/animatedFormat: a value tween (useAnimatedNumber) easing
 * the number itself, which cannot crush like the columns. No
 * allowFontScaling opt-out — the renderer sizes text in
 * points. The accessibilityRole/Label wrapper from mobile is dropped
 * (no renderer a11y props); the value is plain visible text.
 *
 * Auto-shrink: mobile measures container/content onLayout and scales the
 * figure down (`transform: scale`) so long amounts stay on one line
 * inside the hero. The renderer has no onLayout, so the width is
 * estimated instead from the bundled Sora face's real per-glyph advances
 * (hmtx table, unitsPerEm 1000 — digits are proportional, NOT tabular),
 * and the available width is the standard hero geometry (window width
 * − screen insets − HeroCard's 22px paddings — every ≥40 caller sits
 * in a full-width HeroCard). The whole figure (unit included) scales
 * by one factor, like mobile's transform. The numeric Text also gets an
 * explicit width (estimated + slack, like the unit slot) so the layout
 * engine cannot squeeze it char-by-char when the row is tight.
 */
/** Per-glyph advance widths (em) of bundled Sora SemiBold, for the shrink estimate. */
const SORA_ADVANCE_EM: Record<string, number> = {
  "0": 0.756,
  "1": 0.425,
  "2": 0.627,
  "3": 0.626,
  "4": 0.662,
  "5": 0.637,
  "6": 0.678,
  "7": 0.596,
  "8": 0.657,
  "9": 0.678,
  ",": 0.269,
  ".": 0.269,
  "-": 0.507,
  "−": 0.594, // U+2212 minus
  "+": 0.594,
  "*": 0.569,
  R: 0.72,
  M: 0.954,
  "—": 0.909, // em dash (Zakat "RM—" placeholder)
};

function charWidthEm(c: string): number {
  return SORA_ADVANCE_EM[c] ?? 0.62;
}

function estimateWidth(text: string, fontSize: number): number {
  let w = 0;
  for (const c of text) w += charWidthEm(c) * fontSize;
  return w;
}

export function VerdictFigure({ amount, size = 54, unit = "RM", color, unitColor, animatedValue, animatedFormat }: Props) {
  const windowW = useWindowWidth();
  const numeric = unit ? amount.replace(new RegExp(`^${unit}\\s?`), "") : amount;
  // Opt-in roll motion (verdict size only; masked/placeholder amounts stay static).
  const animatedEnabled =
    size >= 40 && animatedValue != null && Number.isFinite(animatedValue) && animatedFormat != null && /\d/.test(numeric);
  const animatedNumeric = useAnimatedNumber(
    animatedValue ?? 0,
    (n) => {
      const full = animatedFormat ? animatedFormat(n) : amount;
      return unit ? full.replace(new RegExp(`^${unit}\\s?`), "") : full;
    },
    animatedEnabled,
  );
  // While tweening, shrink-estimate against the widest numeric since the
  // last settle (animated text == final text), held constant for the whole
  // tween: intermediate values can be wider than the final (e.g. counting
  // down from RM7,466.00 to RM546.56), and re-estimating per frame would
  // ellipsize them mid-animation ("549…").
  const basisRef = useRef(numeric);
  useEffect(() => {
    if (animatedNumeric === numeric) basisRef.current = numeric;
  }, [animatedNumeric, numeric]);
  const shrinkNumeric =
    animatedEnabled && estimateWidth(basisRef.current, size) > estimateWidth(numeric, size) ? basisRef.current : numeric;
  // Auto-shrink (≥40 only; plain path matches mobile, which never shrinks):
  // scale the whole figure so its estimated width fits the hero content box.
  let effSize = size;
  if (size >= 40) {
    // Fallback 360 (typical phone width) while the size listener has not
    // fired yet: shrinking slightly too much for a frame beats rendering
    // at full size and overflowing the hero. Corrected next render.
    const winW = windowW > 0 ? windowW : 360;
    const available = winW - CONTENT_INSET * 2 - 44; // screen insets + HeroCard 22px paddings
    // Rendered unit slot: fixed width (estimate × 1.18 slack + 6) + marginRight 6.
    const unitW = unit ? estimateWidth(unit, size * 0.4) * 1.18 + 12 : 0;
    const contentW = estimateWidth(shrinkNumeric, size) + unitW;
    if (available > 0 && contentW > available * 0.9) {
      // 0.9 safety: advances are exact for Sora, but platform text
      // rounding/hinting can measure a few percent wider; a figure that
      // still overflows gets clipped on device.
      effSize = Math.max(size * ((available * 0.9) / contentW), size * 0.18);
    }
  }
  const lineHeight = Math.round(effSize * 1.12);
  const unitEl = unit ? (
    <Text
      font={fontDisplay}
      fontSize={Math.round(effSize * 0.4)}
      lineHeight={Math.round(effSize * 0.5)}
      color={palette.inkSoft}
      // Fixed width (estimated + slack): flexShrink is ignored on Text
      // nodes here, and an unconstrained unit gets squeezed into
      // wrapping char-by-char when the figure beside it is wide.
      layout={{ flexShrink: 0, width: Math.ceil(estimateWidth(unit, effSize * 0.4) * 1.18) + 6, marginRight: 6, marginTop: Math.round(effSize * 0.14) }}
    >
      {unit}
    </Text>
  ) : null;

  if (size < 40) {
    return (
      <View layout={{ flexDirection: "row", alignItems: "baseline", alignSelf: "stretch" }}>
        {unit ? (
          // Fixed width like the ≥40 path: an unconstrained unit can be
          // squeezed into char-by-char wrapping in narrow rows.
          <Text font={fontDisplay} fontSize={14} color={unitColor ?? palette.inkSoft} layout={{ flexShrink: 0, width: Math.ceil(estimateWidth(unit, 14) * 1.18) + 4, marginRight: 4 }}>
            {unit}
          </Text>
        ) : null}
        <Text font={fontDisplay} fontSize={size} lineHeight={lineHeight} color={color ?? palette.inkBright} numberOfLines={1} layout={{ flexShrink: 1 }}>
          {numeric}
        </Text>
      </View>
    );
  }

  return (
    <View layout={{ flexDirection: "row", alignSelf: "stretch" }}>
      {unitEl}
      <View layout={{ flex: 1, overflow: 'hidden' }}>
        {/* Single plain Text (see port notes): explicit estimated width
            (+6% slack for platform rounding) so the layout engine cannot
            squeeze/ellipsize the figure char-by-char. */}
        <Text
          font={fontDisplay}
          fontSize={effSize}
          lineHeight={lineHeight}
          color={palette.inkBright}
          numberOfLines={1}
          iosRenderer="core-text"
          layout={{ flexShrink: 0, width: Math.ceil(estimateWidth(shrinkNumeric, effSize) * 1.06) + 2 }}
        >
          {animatedEnabled ? animatedNumeric : numeric}
        </Text>
      </View>
    </View>
  );
}
