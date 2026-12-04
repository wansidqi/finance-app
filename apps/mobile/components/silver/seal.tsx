import { easeOut } from "@/constants/motion";
import { palette } from "@/constants/palette";
import { useEffect } from "react";
import { Text, View } from "react-native";
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
} from "react-native-reanimated";

type Props = {
  /** e.g. "Due 14 Dec". Sentence case. */
  label: string;
  /** Delay before it stamps on, so it lands after the bars. */
  delay?: number;
};

/**
 * The gold hallmark. Used only where zakat is due or overdue, and nowhere else.
 * It stamps on once: a quick fade and a 6% settle, no bounce.
 */
export function Seal({ label, delay = 700 }: Props) {
  const reduced = useReducedMotion();
  const t = useSharedValue(reduced ? 1 : 0);
  useEffect(() => {
    t.value = reduced ? 1 : withDelay(delay, withTiming(1, { duration: 240, easing: easeOut }));
  }, [reduced, delay, t]);
  const style = useAnimatedStyle(() => ({
    opacity: t.value,
    transform: [{ scale: 1.06 - 0.06 * t.value }],
  }));

  return (
    <Animated.View style={[{ alignSelf: "flex-start" }, style]}>
      <View
        style={{
          borderWidth: 1,
          borderColor: palette.gold,
          borderRadius: 6,
          padding: 2,
        }}
      >
        <View
          style={{
            borderWidth: 1,
            borderColor: "rgba(224,169,74,0.5)",
            borderRadius: 4,
            paddingHorizontal: 7,
            paddingVertical: 2,
          }}
        >
          <Text
            className="font-sans-semibold text-[12px] leading-4"
            style={{ color: palette.gold }}
            maxFontSizeMultiplier={1.3}
          >
            {label}
          </Text>
        </View>
      </View>
    </Animated.View>
  );
}
