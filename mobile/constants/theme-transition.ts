import { veilOpacity } from "@/components/theme-veil";
import { getDefaultStore } from "jotai";
import { veilColorAtom } from "@/state/theme.state";
import { Animated, Easing } from "react-native";

let running = false;

/**
 * Fades a veil (in the incoming theme's background colour) over the app, runs
 * `apply` (which swaps and remounts the tree) while it is opaque, then fades it
 * away. `apply` must update the palette and CSS variables before the remount.
 */
export function transitionTheme(veilColor: string, apply: () => void): void {
  if (running) return;
  running = true;
  getDefaultStore().set(veilColorAtom, veilColor);
  Animated.timing(veilOpacity, { toValue: 1, duration: 180, easing: Easing.out(Easing.quad), useNativeDriver: true }).start(() => {
    apply();
    setTimeout(() => {
      Animated.timing(veilOpacity, { toValue: 0, duration: 380, easing: Easing.inOut(Easing.quad), useNativeDriver: true }).start(() => {
        running = false;
      });
    }, 300);
  });
}
