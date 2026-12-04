import { EngravedBar } from "@/components/silver/engraved-bar";
import { Veins } from "@/components/silver/veins";
import { duration, easeOut } from "@/constants/motion";
import { palette } from "@/constants/palette";
import { LinearGradient } from "expo-linear-gradient";
import { useEffect } from "react";
import { StyleSheet, Text, View } from "react-native";
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
} from "react-native-reanimated";
import Svg, { Line } from "react-native-svg";

const BAR_W = 200;
const BAR_H = 10;
const NISAB_X = Math.round(BAR_W * 0.72);

/**
 * Launch screen, drawn in code: blackened ground, gold veins across
 * the marbled ground, and the wordmark over an engraved bar measuring out to its
 * nisab line. One fade-in and one measure-out, no loops.
 */
export function SplashScreen() {
  const reduced = useReducedMotion();
  const opacity = useSharedValue(reduced ? 1 : 0);
  const measure = useSharedValue(reduced ? 1 : 0);
  const line = useSharedValue(reduced ? 1 : 0);

  useEffect(() => {
    if (reduced) return;
    opacity.value = withTiming(1, { duration: duration.slow, easing: easeOut });
    measure.value = withDelay(120, withTiming(1, { duration: duration.focal, easing: easeOut }));
    line.value = withDelay(120 + duration.focal, withTiming(1, { duration: duration.base, easing: easeOut }));
  }, [reduced, opacity, measure, line]);

  const fade = useAnimatedStyle(() => ({ opacity: opacity.value }));
  const clip = useAnimatedStyle(() => ({ width: BAR_W * measure.value }));
  const lineStyle = useAnimatedStyle(() => ({ opacity: line.value }));

  return (
    <View className="flex-1 items-center justify-center bg-ground">
      <LinearGradient
        colors={[palette.groundHi, palette.ground]}
        style={[StyleSheet.absoluteFill, { height: "45%" }]}
      />
      <Veins height={900} />
      <Animated.View style={fade} className="items-center">
        <Text
          allowFontScaling={false}
          className="font-sans-semibold text-[24px] leading-8 text-ink-bright"
        >
          Zakat Tracker
        </Text>
        <View style={{ width: BAR_W, height: BAR_H, marginTop: 20 }}>
          <Animated.View style={[{ height: BAR_H, overflow: "hidden" }, clip]}>
            <EngravedBar width={BAR_W} height={BAR_H} tone="ok" />
          </Animated.View>
          <Animated.View
            pointerEvents="none"
            style={[{ position: "absolute", left: NISAB_X, top: -6 }, lineStyle]}
          >
            <Svg width={2} height={BAR_H + 12}>
              <Line
                x1={1}
                y1={0}
                x2={1}
                y2={BAR_H + 12}
                stroke={palette.gold}
                strokeWidth={1}
                strokeDasharray="3 3"
              />
            </Svg>
          </Animated.View>
        </View>
        <Text
          className="mt-5 font-sans text-[14px] leading-5 text-ink-soft"
          maxFontSizeMultiplier={1.3}
        >
          Opening your records
        </Text>
      </Animated.View>
    </View>
  );
}
