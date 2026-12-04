import { duration, easeOut } from "@/constants/motion";
import { useEffect, useState } from "react";
import { LayoutChangeEvent, Text, TextStyle, View } from "react-native";
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
} from "react-native-reanimated";

const DIGITS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
const STAGGER_MS = 35;
const MAX_STAGGER_STEPS = 8;

type Props = {
  /** Already-formatted text, e.g. "RM12,345.67". Digits roll; everything else is static. */
  text: string;
  fontFamily: string;
  fontSize: number;
  lineHeight: number;
  color: string;
};

/**
 * Odometer-style figure: each digit is a column of 0-9 that slides to its value
 * on the UI thread. Rolls from 0 on first mount, and from the previous value
 * when the number changes (unchanged digits stay put). Reduced motion shows the
 * final value with no roll. Masked values ("RM****") have no digits, so they
 * render as plain static text.
 */
export function RollingFigure({
  text,
  fontFamily,
  fontSize,
  lineHeight,
  color,
}: Props) {
  const reduced = useReducedMotion();
  const [containerW, setContainerW] = useState(0);
  const [contentW, setContentW] = useState(0);

  const textStyle: TextStyle = {
    fontFamily,
    fontSize,
    lineHeight,
    color,
    fontVariant: ["tabular-nums"],
  };

  // Keep a long figure on one line, like adjustsFontSizeToFit did.
  const scale = containerW > 0 && contentW > containerW ? containerW / contentW : 1;

  const chars = Array.from(text);

  return (
    <View
      onLayout={(e: LayoutChangeEvent) => setContainerW(e.nativeEvent.layout.width)}
      accessible
      accessibilityRole="text"
      accessibilityLabel={text}
      style={{ height: lineHeight }}
    >
      <View
        onLayout={(e: LayoutChangeEvent) => setContentW(e.nativeEvent.layout.width)}
        importantForAccessibility="no-hide-descendants"
        accessibilityElementsHidden
        style={{
          flexDirection: "row",
          alignSelf: "flex-start",
          transform: [{ scale }],
          transformOrigin: "left center",
        }}
      >
        {chars.map((c, i) => {
          const key = `${chars.length - i}`;
          if (!/\d/.test(c)) {
            return (
              <Text key={key} style={textStyle} allowFontScaling={false}>
                {c}
              </Text>
            );
          }
          const rank = chars.length - 1 - i; // distance from the last character
          return (
            <Digit
              key={key}
              value={Number(c)}
              rank={Math.min(rank, MAX_STAGGER_STEPS)}
              reduced={reduced}
              textStyle={textStyle}
              lineHeight={lineHeight}
            />
          );
        })}
      </View>
    </View>
  );
}

function Digit({
  value,
  rank,
  reduced,
  textStyle,
  lineHeight,
}: {
  value: number;
  rank: number;
  reduced: boolean;
  textStyle: TextStyle;
  lineHeight: number;
}) {
  const position = useSharedValue(reduced ? value : 0);

  useEffect(() => {
    if (reduced) {
      position.value = value;
      return;
    }
    position.value = withDelay(
      rank * STAGGER_MS,
      withTiming(value, { duration: duration.focal, easing: easeOut }),
    );
  }, [value, rank, reduced, position]);

  const columnStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: -position.value * lineHeight }],
  }));

  return (
    <View style={{ height: lineHeight, overflow: "hidden" }}>
      {/* Invisible copy of the target digit sets the column's width. */}
      <Text style={[textStyle, { opacity: 0 }]} allowFontScaling={false}>{value}</Text>
      <Animated.View style={[{ position: "absolute", left: 0, top: 0 }, columnStyle]}>
        {DIGITS.map((d) => (
          <Text key={d} style={[textStyle, { height: lineHeight }]} allowFontScaling={false}>
            {d}
          </Text>
        ))}
      </Animated.View>
    </View>
  );
}
