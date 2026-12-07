import { RollingFigure } from "@/components/rolling-figure";
import { fonts, palette } from "@/constants/palette";
import { Text, View } from "react-native";

type Props = {
  /** Already-formatted amount from useFormatRM (e.g. "RM797.50", or the mask "RM****"), or a plain count. */
  amount: string;
  /** 54 for the screen verdict (digits roll in); 28 for a secondary figure (plain text). */
  size?: number;
  /** Small unit before the figure. Default "RM"; pass null for a bare count. */
  unit?: string | null;
  /** Override the figure / unit colours (e.g. white on a coloured card). Plain-text size only. */
  color?: string;
  unitColor?: string;
};

/**
 * The large figure: a small unit and a Bodoni Moda numeral. At verdict size the
 * digits roll in; at secondary size it is plain text, which is robust inside
 * auto-width rows. Bodoni is for figures only. Fixed against system font
 * scaling (it is sized as a graphic); the value is read via accessibilityLabel.
 */
export function VerdictFigure({ amount, size = 54, unit = "RM", color, unitColor }: Props) {
  const numeric = unit ? amount.replace(new RegExp(`^${unit}\\s?`), "") : amount;
  const lineHeight = Math.round(size * 1.12);
  const unitEl = unit ? (
    <Text
      allowFontScaling={false}
      importantForAccessibility="no"
      style={{
        fontFamily: fonts.display,
        fontSize: Math.round(size * 0.4),
        lineHeight: Math.round(size * 0.5),
        color: palette.inkSoft,
        marginRight: 6,
        marginTop: Math.round(size * 0.14),
      }}
    >
      {unit}
    </Text>
  ) : null;

  if (size < 40) {
    return (
      <View
        accessible
        accessibilityRole="text"
        accessibilityLabel={amount}
        className="flex-row items-baseline"
      >
        {unit ? (
          <Text
            allowFontScaling={false}
            importantForAccessibility="no"
            style={{ fontFamily: fonts.display, fontSize: 14, color: unitColor ?? palette.inkSoft, marginRight: 4 }}
          >
            {unit}
          </Text>
        ) : null}
        <Text
          allowFontScaling={false}
          importantForAccessibility="no"
          style={{
            fontFamily: fonts.display,
            fontSize: size,
            lineHeight,
            color: color ?? palette.inkBright,
            fontVariant: ["tabular-nums"],
          }}
        >
          {numeric}
        </Text>
      </View>
    );
  }

  return (
    <View accessible accessibilityRole="text" accessibilityLabel={amount} className="flex-row">
      {unitEl}
      <View className="flex-1">
        <RollingFigure
          text={numeric}
          fontFamily={fonts.display}
          fontSize={size}
          lineHeight={lineHeight}
          color={palette.inkBright}
        />
      </View>
    </View>
  );
}
