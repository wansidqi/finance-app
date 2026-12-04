import * as Haptics from "expo-haptics";
import { Easing } from "react-native-reanimated";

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

/** Confident arrival: cubic-bezier(0.16, 1, 0.3, 1) */
export const easeOut = Easing.bezier(0.16, 1, 0.3, 1);
/** Exits are faster and simpler than entrances. */
export const easeIn = Easing.bezier(0.4, 0, 1, 1);

/** Pressed-state opacity for tappable rows and text actions. */
export const PRESSED_OPACITY = 0.6;

// Haptics: fire-and-forget, never throw, never block the action.
export const haptic = {
  /** selection change: toggles, chips */
  select: () => void Haptics.selectionAsync().catch(() => {}),
  /** a completed, meaningful action: saved, marked paid */
  success: () =>
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(
      () => {},
    ),
  /** a blocked or failed action */
  error: () =>
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(
      () => {},
    ),
};
