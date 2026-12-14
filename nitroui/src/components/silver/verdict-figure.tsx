import { Text, View } from "nitro-ui-renderer";
import { CONTENT_INSET, fonts, palette } from "../../constants/palette";
import { fontDisplay } from "../../theme/fonts";
import { useWindowWidth } from "../../hooks/use-window-width";
import { RollingFigure } from "./rolling-figure";

type Props = {
  /** Already-formatted amount from useFormatRM (e.g. "RM797.50", or the mask "RM****"), or a plain count. */
  amount: string;
  /** 54 for the screen verdict (digits roll, mobile parity); 28/32 for secondary figures (plain text, mobile parity). */
  size?: number;
  /** Small unit before the figure. Default "RM"; pass null for a bare count. */
  unit?: string | null;
  /** Override the figure / unit colours (e.g. white on a coloured card). Plain-text size only. */
  color?: string;
  unitColor?: string;
};

/**
 * The large figure: a small unit and a Sora numeral (mobile's shipped face is
 * fonts.display, applied here as the bundled fontDisplay). At verdict size
 * the mobile digits roll in; at secondary size it is plain text, which is
 * robust inside auto-width rows. The unit label sits at 40% of the figure
 * size in inkSoft at verdict size (14px at secondary size).
 *
 * Port notes: digits roll via RollingFigure at verdict size only
 * (mobile parity — secondary/card figures are plain text; the earlier
 * all-sizes roll was removed per user feedback); the ≥40 path keeps
 * mobile's hardcoded inkBright (color prop is plain-size only, as in
 * mobile). No allowFontScaling opt-out — the renderer sizes text in
 * points. The accessibilityRole/Label wrapper from mobile is dropped
 * (no renderer a11y props); the value is plain visible text.
 *
 * Auto-shrink: mobile measures container/content onLayout and scales the
 * figure down (`transform: scale`) so long amounts stay on one line
 * inside the hero. The renderer has no onLayout, so the width is
 * estimated instead: digit columns are a fixed 0.68em in RollingFigure
 * (exact), punctuation/unit glyphs get conservative per-char factors,
 * and the available width is the standard hero geometry (window width
 * − screen insets − HeroCard's 22px paddings — every ≥40 caller sits
 * in a full-width HeroCard). The whole figure (unit included) scales
 * by one factor, like mobile's transform.
 */
/** Conservative per-char advance widths (em) for the shrink estimate. */
function charWidthEm(c: string): number {
  if (/\d/.test(c)) return 0.68; // RollingFigure digit columns are fixed at 0.68em
  switch (c) {
    case ",":
    case ".":
      return 0.4;
    case "-":
      return 0.55;
    case "*":
      return 0.62;
    case "R":
      return 0.66;
    case "M":
      return 0.92;
    default:
      return 0.62;
  }
}

function estimateWidth(text: string, fontSize: number): number {
  let w = 0;
  for (const c of text) w += charWidthEm(c) * fontSize;
  return w;
}

export function VerdictFigure({ amount, size = 54, unit = "RM", color, unitColor }: Props) {
  const windowW = useWindowWidth();
  const numeric = unit ? amount.replace(new RegExp(`^${unit}\\s?`), "") : amount;
  // Auto-shrink (≥40 only; plain path matches mobile, which never shrinks):
  // scale the whole figure so its estimated width fits the hero content box.
  let effSize = size;
  if (size >= 40 && windowW > 0) {
    const available = windowW - CONTENT_INSET * 2 - 44; // screen insets + HeroCard 22px paddings
    const unitW = unit ? estimateWidth(unit, size * 0.4) + 6 : 0;
    const contentW = estimateWidth(numeric, size) + unitW;
    if (available > 0 && contentW > available) {
      effSize = Math.max(size * (available / contentW), size * 0.35);
    }
  }
  const lineHeight = Math.round(effSize * 1.12);
  const unitEl = unit ? (
    <Text
      font={fontDisplay}
      fontSize={Math.round(effSize * 0.4)}
      lineHeight={Math.round(effSize * 0.5)}
      color={palette.inkSoft}
      layout={{ marginRight: 6, marginTop: Math.round(effSize * 0.14) }}
    >
      {unit}
    </Text>
  ) : null;

  if (size < 40) {
    return (
      <View layout={{ flexDirection: "row", alignItems: "baseline" }}>
        {unit ? (
          <Text font={fontDisplay} fontSize={14} color={unitColor ?? palette.inkSoft} layout={{ marginRight: 4 }}>
            {unit}
          </Text>
        ) : null}
        <Text font={fontDisplay} fontSize={size} lineHeight={lineHeight} color={color ?? palette.inkBright} numberOfLines={1}>
          {numeric}
        </Text>
      </View>
    );
  }

  return (
    <View layout={{ flexDirection: "row" }}>
      {unitEl}
      <View layout={{ flex: 1 }}>
        <RollingFigure text={numeric} fontFamily={fonts.display} fontSize={effSize} lineHeight={lineHeight} color={palette.inkBright} />
      </View>
    </View>
  );
}
