import { duration, easeOut } from "@/constants/motion";
import { palette, SPINE_X } from "@/constants/palette";
import { useEffect, useState } from "react";
import { LayoutChangeEvent, View } from "react-native";
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import Svg, { Line } from "react-native-svg";

const MINOR = 12;
const MAJOR = 60;

type Props = { top: number; bottom: number };

/**
 * The engraved spine: a hairline ruler down the left edge with graduated ticks.
 * It draws in once from the top. Decorative; hidden from assistive tech.
 */
export function Spine({ top, bottom }: Props) {
  const reduced = useReducedMotion();
  const [h, setH] = useState(0);
  const draw = useSharedValue(reduced ? 1 : 0);

  useEffect(() => {
    draw.value = reduced ? 1 : withTiming(1, { duration: duration.focal, easing: easeOut });
  }, [reduced, draw]);

  const style = useAnimatedStyle(() => ({
    opacity: draw.value,
    transform: [{ scaleY: draw.value }],
  }));

  const onLayout = (e: LayoutChangeEvent) => setH(e.nativeEvent.layout.height);
  const ticks = h > 0 ? Math.floor(h / MINOR) : 0;

  return (
    <View
      pointerEvents="none"
      onLayout={onLayout}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ position: "absolute", left: SPINE_X, top, bottom, width: 14 }}
    >
      <Animated.View style={[{ flex: 1, transformOrigin: "top" }, style]}>
        {h > 0 && (
          <Svg width={14} height={h}>
            <Line x1={1} y1={0} x2={1} y2={h} stroke={palette.gold} strokeWidth={1} opacity={0.55} />
            {Array.from({ length: ticks }, (_, i) => {
              const y = (i + 1) * MINOR;
              const major = y % MAJOR === 0;
              return (
                <Line
                  key={i}
                  x1={1}
                  y1={y}
                  x2={major ? 13 : 7}
                  y2={y}
                  stroke={palette.gold}
                  strokeWidth={1}
                  opacity={major ? 0.7 : 0.4}
                />
              );
            })}
          </Svg>
        )}
      </Animated.View>
    </View>
  );
}
