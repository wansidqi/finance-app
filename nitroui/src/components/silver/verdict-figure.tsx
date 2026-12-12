import { Text, View } from "nitro-ui-renderer";
import { palette } from "../../constants/palette";
import { RollingFigure } from "./rolling-figure";

type Props = {
  /** Already-formatted amount from useFormatRM (e.g. "RM797.50", or the mask "RM****"), or a plain count. */
  amount: string;
  /** 54 for the screen verdict; 28 for a secondary figure (plain text). */
  size?: number;
  /** Small unit before the figure. Default "RM"; pass null for a bare count. */
  unit?: string | null;
  /** Override the figure / unit colours (e.g. white on a coloured card). Plain-text size only. */
  color?: string;
  unitColor?: string;
};

/**
 * The large figure: a small unit and a numeral. At verdict size the mobile
 * version rolled the digits in; the port uses the simplified RollingFigure
 * (single Text, no roll — see rolling-figure.tsx). Fixed against system font
 * scaling in mobile; the renderer sizes text in points, so no equivalent
 * opt-out exists. accessibilityRole/Label are dropped (no renderer a11y props).
 */
export function VerdictFigure({ amount, size = 54, unit = "RM", color, unitColor }: Props) {
  const numeric = unit ? amount.replace(new RegExp(`^${unit}\\s?`), "") : amount;
  const lineHeight = Math.round(size * 1.12);

  if (size < 40) {
    return (
      <View layout={{ flexDirection: "row", alignItems: "baseline" }}>
        {unit ? (
          <Text fontSize={14} fontWeight="semibold" color={unitColor ?? palette.inkSoft} layout={{ marginRight: 4 }}>
            {unit}
          </Text>
        ) : null}
        <Text fontSize={size} lineHeight={lineHeight} fontWeight="semibold" color={color ?? palette.inkBright} numberOfLines={1}>
          {numeric}
        </Text>
      </View>
    );
  }

  return (
    <View layout={{ flexDirection: "row" }}>
      {unit ? (
        <Text
          fontSize={Math.round(size * 0.4)}
          lineHeight={Math.round(size * 0.5)}
          fontWeight="semibold"
          color={palette.inkSoft}
          layout={{ marginRight: 6, marginTop: Math.round(size * 0.14) }}
        >
          {unit}
        </Text>
      ) : null}
      <View layout={{ flex: 1 }}>
        <RollingFigure text={numeric} fontFamily="" fontSize={size} lineHeight={lineHeight} color={palette.inkBright} />
      </View>
    </View>
  );
}
