import { cubicBezier } from "nitro-motion";
import { Haptics } from "nitro-ui-haptics";

// Motion tokens. Ledger motion: fast, decelerating, never bouncy.
export const duration = {
  /** press feedback, toggles */
  fast: 140,
  /** routine state change */
  base: 240,
  /** sheets, layout changes */
  slow: 400,
  /** the one authored moment per screen (bars filling, figure settling) */
  focal: 700,
} as const;

/** Confident arrival: cubic-bezier(0.16, 1, 0.3, 1). nitro-motion's cubicBezier
 * returns an EasingFunction, the same shape reanimated's Easing.bezier did. */
export const easeOut = cubicBezier(0.16, 1, 0.3, 1);
/** Exits are faster and simpler than entrances. */
export const easeIn = cubicBezier(0.4, 0, 1, 1);
/** Constant speed (spinners): cubic-bezier(0, 0, 1, 1) is linear. */
export const linear = cubicBezier(0, 0, 1, 1);

/** Pressed-state opacity for tappable rows and text actions. */
export const PRESSED_OPACITY = 0.6;

// Haptics: fire-and-forget, never throw, never block the action.
// nitro-ui-haptics is synchronous (Haptics.selection/notification), unlike
// expo-haptics' promise-returning API, so there is nothing to catch beyond
// a synchronous throw from a missing native module.
export const haptic = {
  /** selection change: toggles, chips */
  select: () => {
    try {
      Haptics.selection();
    } catch {}
  },
  /** a completed, meaningful action: saved, marked paid */
  success: () => {
    try {
      Haptics.notification("success");
    } catch {}
  },
  /** a blocked or failed action */
  error: () => {
    try {
      Haptics.notification("error");
    } catch {}
  },
};
