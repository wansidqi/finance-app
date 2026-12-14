import { useEffect } from "react";
import { Text, View, type FontAsset } from "nitro-ui-renderer";
import { MotionView, useMotionValue, useTransform } from "nitro-motion/react";
import { duration, easeOut } from "../../constants/motion";
import { fontDisplay, fontSansBold, fontSansMedium, fontSansRegular, fontSansSemiBold } from "../../theme/fonts";

/**
 * Face for a mobile font-family name: the renderer takes a bundled FontAsset,
 * not a family string, so the shipped names map to their bundled faces.
 * Mobile's only caller (VerdictFigure) passes fonts.display
 * ("Sora_600SemiBold"), which maps to fontDisplay; unknown names fall back to
 * it rather than silently rendering in the system font.
 */
const faceForFamily: Record<string, FontAsset> = {
  Sora_600SemiBold: fontDisplay,
  PlusJakartaSans_400Regular: fontSansRegular,
  PlusJakartaSans_500Medium: fontSansMedium,
  PlusJakartaSans_600SemiBold: fontSansSemiBold,
  PlusJakartaSans_700Bold: fontSansBold,
};

const DIGITS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
const STAGGER_MS = 35;
const MAX_STAGGER_STEPS = 8;

type Props = {
  /** Already-formatted text, e.g. "RM12,345.67". Digits roll; everything else is static. */
  text: string;
  /** Mobile font-family name (e.g. fonts.display); mapped to a bundled face above and applied via `font`. */
  fontFamily: string;
  fontSize: number;
  lineHeight: number;
  color: string;
};

/**
 * Odometer-style figure, port of mobile/components/rolling-figure.tsx: each
 * digit is a column of 0-9 sliding to its value on the UI thread via
 * nitro-motion MotionValues (no React re-renders). Rolls from 0 on mount
 * (staggered by rank from the right, capped at 8 steps) and from the
 * previous value when the text changes; unchanged digits stay put. Masked
 * values ("RM****") have no digits and render as plain static text.
 *
 * Renderer divergences from mobile: no onLayout measuring, so mobile's
 * measured auto-shrink is approximated by estimation in VerdictFigure
 * (fixed 0.62em digit columns make the estimate near-exact for digits;
 * punctuation widths are conservative factors); no tabular-nums
 * fontVariant, so each column is a fixed 0.62em slot (Sora's tabular
 * digit advance) rather than the target digit's natural width; no
 * reduced-motion hook in the renderer, so the roll always runs; a11y
 * props dropped (no renderer equivalents).
 */
export function RollingFigure({ text, fontFamily, fontSize, lineHeight, color }: Props) {
  const face = faceForFamily[fontFamily] ?? fontDisplay;
  const chars = Array.from(text);
  // Deterministic total width: digit columns 0.62em + fixed punctuation
  // slots 0.45em. The row carries an explicit width so the flex parent
  // can clip (overflow hidden in VerdictFigure) but never shrink the
  // columns into slivers when the estimate is slightly off.
  const slotW = (c: string) => fontSize * (/\d/.test(c) ? 0.62 : 0.45);
  const totalW = chars.reduce((sum, c) => sum + slotW(c), 0);
  return (
    <View layout={{ height: lineHeight, width: totalW, flexDirection: "row", alignItems: "flex-start" }}>
      {chars.map((c, i) => {
        const key = `${chars.length - i}`;
        if (!/\d/.test(c)) {
          return (
            <View key={key} layout={{ width: slotW(c), height: lineHeight, alignItems: "center", flexShrink: 0 }}>
              <Text font={face} fontSize={fontSize} lineHeight={lineHeight} color={color} numberOfLines={1} iosRenderer="core-text">
                {c}
              </Text>
            </View>
          );
        }
        const rank = Math.min(chars.length - 1 - i, MAX_STAGGER_STEPS);
        return <Digit key={key} value={Number(c)} rank={rank} font={face} fontSize={fontSize} lineHeight={lineHeight} color={color} />;
      })}
    </View>
  );
}

function Digit({
  value,
  rank,
  font,
  fontSize,
  lineHeight,
  color,
}: {
  value: number;
  rank: number;
  font: FontAsset;
  fontSize: number;
  lineHeight: number;
  color: string;
}) {
  const position = useMotionValue(0);

  useEffect(() => {
    const controls = position.animateTo(value, {
      durationMs: duration.focal,
      easing: easeOut,
      delayMs: rank * STAGGER_MS,
    });
    return () => controls.stop();
  }, [value, rank, position]);

  const yMV = useTransform(position, (v) => -v * lineHeight);

  // Fixed column width (no tabular-nums in renderer): 0.62em matches
  // Sora's tabular digit advance (mobile sizes each column by an
  // invisible widest-digit copy, the same measure), so glyphs sit at
  // natural spacing without clipping.
  const colW = fontSize * 0.62;
  return (
    <View layout={{ height: lineHeight, width: colW, minWidth: colW, overflow: "hidden", alignItems: "center", flexShrink: 0 }}>
      <MotionView isUserInteractionEnabled={false} layout={{ position: "absolute", top: 0, left: 0, width: colW, alignItems: "center" }} motionStyle={{ y: yMV }}>
        {DIGITS.map((d) => (
          <Text key={d} font={font} fontSize={fontSize} lineHeight={lineHeight} color={color} numberOfLines={1} iosRenderer="core-text" layout={{ height: lineHeight }}>
            {String(d)}
          </Text>
        ))}
      </MotionView>
    </View>
  );
}
