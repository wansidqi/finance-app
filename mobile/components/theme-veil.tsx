import { veilColorAtom } from "@/state/theme.state";
import { useAtomValue } from "jotai";
import { Animated, StyleSheet } from "react-native";

/** Shared opacity of the veil; driven by `transitionTheme`. */
export const veilOpacity = new Animated.Value(0);

/** Full-screen cover that fades in/out around a theme change so the remount isn't visible. */
export function ThemeVeil() {
  const color = useAtomValue(veilColorAtom);
  return (
    <Animated.View
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, { backgroundColor: color, opacity: veilOpacity }]}
    />
  );
}
