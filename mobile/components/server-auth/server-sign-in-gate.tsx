import { HeroCard } from "@/components/silver/hero-card";
import { Veins } from "@/components/silver/veins";
import { duration, easeOut } from "@/constants/motion";
import { CONTENT_INSET, palette } from "@/constants/palette";
import { getServerUrl } from "@/local/data-source";
import { LinearGradient } from "expo-linear-gradient";
import { useEffect, useState } from "react";
import { Text, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { SignInForm } from "./sign-in-form";

const BAR_W = 200;
const BAR_H = 10;

/**
 * Covers the app while no one is signed in: the app is server-first always,
 * so every screen needs a session. This phone's own (mirror) data is not
 * affected by signing in.
 */
export function ServerSignInGate() {
  const insets = useSafeAreaInsets();
  const [url, setUrl] = useState<string | null>(null);
  const reduced = useReducedMotion();
  const opacity = useSharedValue(reduced ? 1 : 0);
  const measure = useSharedValue(reduced ? 1 : 0);

  useEffect(() => {
    getServerUrl().then(setUrl).catch(() => {});
  }, []);

  // One authored moment, borrowed from the splash/homepage vocabulary:
  // content fades in while the engraved bar measures out. Reduced motion
  // lands on the settled state immediately.
  useEffect(() => {
    if (reduced) return;
    opacity.value = withTiming(1, { duration: duration.slow, easing: easeOut });
    measure.value = withDelay(120, withTiming(1, { duration: duration.focal, easing: easeOut }));
  }, [reduced, opacity, measure]);

  const fade = useAnimatedStyle(() => ({ opacity: opacity.value }));
  const clip = useAnimatedStyle(() => ({ width: BAR_W * measure.value }));

  return (
    <View
      style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: palette.ground }}
      accessibilityViewIsModal
    >
      {/* Same ground lift as ScreenFrame (homepage), then the kintsugi veins
          turned up past homepage strength (0.7-1.0 there, 1.0 on splash):
          this is the first screen a signed-out user meets, and its content
          is sparse enough for the veins to carry the first impression. */}
      <LinearGradient
        pointerEvents="none"
        colors={[palette.groundHi, palette.ground]}
        style={{ position: "absolute", top: 0, left: 0, right: 0, height: 440 }}
      />
      <Veins strength={1.5} />
      <KeyboardAwareScrollView
        contentContainerStyle={{
          paddingHorizontal: CONTENT_INSET,
          paddingTop: insets.top + 32,
          paddingBottom: insets.bottom + 40,
        }}
        keyboardShouldPersistTaps="handled"
        bottomOffset={24}
      >
        <Animated.View style={fade}>
          <Text className="font-sans-semibold text-[24px] leading-8 text-ink-bright" accessibilityRole="header">
            Data server
          </Text>
          <Text className="mt-2 font-sans text-[15px] leading-6 text-ink-soft">
            Your data comes from the data server{url ? ` (${url.replace(/^https?:\/\//, "")})` : ""}. Sign in to see
            it. This phone&apos;s own data is not affected.
          </Text>

          <View
            pointerEvents="none"
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={{ width: BAR_W, height: BAR_H, marginTop: 20 }}
          >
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

          {/* The homepage feature card: rich teal gradient with its own gold
              veins, so the sign-in sits inside the vein field, not on a flat plate. */}
          <View className="mt-6">
            <HeroCard>
              <SignInForm />
            </HeroCard>
          </View>
        </Animated.View>
      </KeyboardAwareScrollView>
    </View>
  );
}
