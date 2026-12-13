import { Text, View } from "nitro-ui-renderer";
import { fonts, palette } from "../../constants/palette";
import { fontDisplay } from "../../theme/fonts";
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
 */
export function VerdictFigure({ amount, size = 54, unit = "RM", color, unitColor }: Props) {
  const numeric = unit ? amount.replace(new RegExp(`^${unit}\\s?`), "") : amount;
  const lineHeight = Math.round(size * 1.12);
  const unitEl = unit ? (
    <Text
      font={fontDisplay}
      fontSize={Math.round(size * 0.4)}
      lineHeight={Math.round(size * 0.5)}
      color={palette.inkSoft}
      layout={{ marginRight: 6, marginTop: Math.round(size * 0.14) }}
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
        <RollingFigure text={numeric} fontFamily={fonts.display} fontSize={size} lineHeight={lineHeight} color={palette.inkBright} />
      </View>
    </View>
  );
}
