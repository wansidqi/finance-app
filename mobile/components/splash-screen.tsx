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

const BAR_W = 200;
const BAR_H = 10;

/**
 * Launch screen, drawn in code: blackened ground, gold veins across
 * the marbled ground, and the wordmark over an engraved bar measuring out to its
 * full width. One fade-in and one measure-out, no loops.
 */
export function SplashScreen() {
  const reduced = useReducedMotion();
  const opacity = useSharedValue(reduced ? 1 : 0);
  const measure = useSharedValue(reduced ? 1 : 0);

  useEffect(() => {
    if (reduced) return;
    opacity.value = withTiming(1, { duration: duration.slow, easing: easeOut });
    measure.value = withDelay(120, withTiming(1, { duration: duration.focal, easing: easeOut }));
  }, [reduced, opacity, measure]);

  const fade = useAnimatedStyle(() => ({ opacity: opacity.value }));
  const clip = useAnimatedStyle(() => ({ width: BAR_W * measure.value }));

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
            <LinearGradient
              colors={[palette.barOkFrom, palette.verdigrisLt, palette.gold]}
              locations={[0, 0.55, 1]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 0 }}
              style={{ width: BAR_W, height: BAR_H, borderRadius: BAR_H / 2 }}
            />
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
