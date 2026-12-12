import { HeroCard } from "@/components/silver/hero-card";
import { Veins } from "@/components/silver/veins";
import { duration, easeOut } from "@/constants/motion";
import { CONTENT_INSET, palette } from "@/constants/palette";
import { LinearGradient } from "expo-linear-gradient";
import { useEffect } from "react";
import { Text, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { SignInForm } from "./sign-in-form";

/**
 * Covers the app while no one is signed in: the app is server-first always,
 * so every screen needs a session. This phone's own (mirror) data is not
 * affected by signing in.
 */
export function ServerSignInGate() {
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const opacity = useSharedValue(reduced ? 1 : 0);

  // One quiet moment, borrowed from the splash vocabulary: the block simply
  // fades in. Reduced motion lands on the settled state immediately.
  useEffect(() => {
    if (reduced) return;
    opacity.value = withTiming(1, { duration: duration.slow, easing: easeOut });
  }, [reduced, opacity]);

  const fade = useAnimatedStyle(() => ({ opacity: opacity.value }));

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
      {/* One centered column (the splash's read, without its bar): heading
          leads, the card below is the only action. Centering the block in
          the vein field reads as deliberate where a top-clinging stack left
          the lower screen empty. */}
      <KeyboardAwareScrollView
        contentContainerStyle={{
          flexGrow: 1,
          justifyContent: "center",
          paddingHorizontal: CONTENT_INSET,
          paddingTop: insets.top + 24,
          paddingBottom: insets.bottom + 24,
        }}
        keyboardShouldPersistTaps="handled"
        bottomOffset={24}
      >
        <Animated.View style={fade}>
          <Text
            className="text-center font-sans-semibold text-[24px] leading-8 text-ink-bright"
            accessibilityRole="header"
          >
            Data server
          </Text>

          {/* The homepage feature card: rich teal gradient with its own gold
              veins, so the sign-in sits inside the vein field, not on a flat plate. */}
          <View className="mt-6">
            <HeroCard>
              <SignInForm centered />
            </HeroCard>
          </View>
        </Animated.View>
      </KeyboardAwareScrollView>
    </View>
  );
}
