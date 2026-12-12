import { Text, View } from "nitro-ui-renderer";

type Props = {
  /** Already-formatted text, e.g. "RM12,345.67". */
  text: string;
  /** Ignored in the port: the renderer Text has no custom-font prop without a bundled font asset (system semibold is used). */
  fontFamily: string;
  fontSize: number;
  lineHeight: number;
  color: string;
};

/**
 * SIMPLIFIED port — no rolling digits.
 *
 * The Expo original measured its container/content with onLayout, rendered a
 * 0–9 column per digit and slid each column with Reanimated (staggered,
 * reduced-motion aware, auto-shrinking long figures). None of that maps to
 * the foundational renderer primitives, so this port renders a single
 * one-line Text of the formatted value, updated whenever `text` changes.
 * The props API is unchanged, so callers (VerdictFigure) adopt it as-is;
 * a rolling odometer can be reintroduced later with view.animate if needed.
 * accessibilityLabel/Role from mobile are dropped (no renderer a11y props);
 * the value is plain visible text.
 */
export function RollingFigure({ text, fontFamily, fontSize, lineHeight, color }: Props) {
  void fontFamily;
  return (
    <View layout={{ height: lineHeight, justifyContent: "center" }}>
      <Text fontSize={fontSize} lineHeight={lineHeight} fontWeight="semibold" color={color} numberOfLines={1} ellipsizeMode="clip" iosRenderer="core-text">
        {text}
      </Text>
    </View>
  );
}
