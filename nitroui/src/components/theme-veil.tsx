import { MotionView } from "nitro-motion/react";
import { useAtomValue } from "jotai";
import { veilOpacity } from "../constants/theme-transition";
import { veilColorAtom } from "../state/theme.state";

/**
 * Full-screen cover that fades in/out around a theme change so the remount
 * isn't visible. Port of mobile/components/theme-veil.tsx.
 *
 * Binding: `veilOpacity` is a nitro-motion MotionValue owned by
 * constants/theme-transition.ts (driven by `transitionTheme`). Passed via
 * `motionStyle`, MotionView subscribes to it and mutates the native view's
 * opacity synchronously on every tick (and applies the current value on
 * mount / every commit) — zero React re-renders, same contract as mobile's
 * Animated.View with opacity: veilOpacity. The colour is read reactively
 * from `veilColorAtom`, which `transitionTheme` sets before fading in.
 *
 * Always mounted (like mobile): at idle the opacity is 0, so it renders
 * nothing visible and, with `isUserInteractionEnabled={false}`, never
 * intercepts touches. Mount once at the app root (after/above the
 * navigator) so it survives the tree remount it covers.
 */
export function ThemeVeil() {
  const color = useAtomValue(veilColorAtom);
  return (
    <MotionView
      isUserInteractionEnabled={false}
      layout={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}
      style={{ background: color, opacity: 0 }}
      motionStyle={{ opacity: veilOpacity }}
    />
  );
}
