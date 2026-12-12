import { veilColorAtom } from "@/state/theme.state";
import { getDefaultStore } from "jotai";
import { motionValue, type EasingFunction } from "nitro-motion";

/**
 * Shared opacity of the theme veil, driven by `transitionTheme` below.
 *
 * The Expo version owned this in components/theme-veil.tsx as an
 * Animated.Value. NitroUI has no Animated/native-driver opacity, so the
 * value lives here as a nitro-motion MotionValue; the (future) ThemeVeil
 * component binds its opacity to this value (via motionStyle / subscribe)
 * and reads its colour from `veilColorAtom`. That inverts the Expo import
 * (theme-transition -> theme-veil) into theme-transition owning the value,
 * with no component import needed here.
 */
export const veilOpacity = motionValue(0);

// RN Easing.out(Easing.quad) / Easing.inOut(Easing.quad), as plain functions.
const easeOutQuad: EasingFunction = (t) => {
  const u = Math.min(1, Math.max(0, t));
  return 1 - (1 - u) * (1 - u);
};
const easeInOutQuad: EasingFunction = (t) => {
  const u = Math.min(1, Math.max(0, t));
  return u < 0.5 ? 2 * u * u : 1 - ((-2 * u + 2) ** 2) / 2;
};

let running = false;

/** True while a theme transition is in flight (re-entrant calls are dropped). */
export function isThemeTransitionRunning(): boolean {
  return running;
}

function animateVeil(to: number, durationMs: number, easing: EasingFunction): Promise<void> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(fallback);
      resolve();
    };
    // Fallback timer: guarantees `apply` runs even if the animation
    // scheduler never ticks (e.g. no rAF in a test/headless context).
    const fallback = setTimeout(() => {
      veilOpacity.set(to);
      finish();
    }, durationMs + 100);
    try {
      void veilOpacity
        .animateTo(to, { durationMs, easing })
        .finished.then(finish, finish);
    } catch {
      veilOpacity.set(to);
      finish();
    }
  });
}

/**
 * Fades a veil (in the incoming theme's background colour) over the app, runs
 * `apply` (which swaps and remounts the tree) while it is opaque, then fades it
 * away. `apply` must update the palette before the remount.
 *
 * Native gap: exact cover timing depends on the future ThemeVeil render;
 * until it is ported this drives only the shared opacity MotionValue.
 */
export function transitionTheme(veilColor: string, apply: () => void): void {
  if (running) return;
  running = true;
  getDefaultStore().set(veilColorAtom, veilColor);
  void animateVeil(1, 180, easeOutQuad).then(async () => {
    try {
      apply();
    } catch (err) {
      console.warn("Failed to apply theme during transition", err);
    }
    // Hold the opaque veil while the remount settles, as before.
    await new Promise((r) => setTimeout(r, 300));
    try {
      await animateVeil(0, 380, easeInOutQuad);
    } finally {
      running = false;
    }
  });
}
