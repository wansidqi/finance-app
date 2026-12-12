import { useMemo, useRef } from "react";
import {
  AnimationCurve,
  GestureRecognizerState,
  LongPressGestureRecognizer,
  TapGestureRecognizer,
  View,
} from "nitro-ui-renderer";
import { haptic, PRESSED_OPACITY } from "../../constants/motion";
import { palette } from "../../constants/palette";
import { SilverIcon } from "./silver-icon";

type Props = {
  /**
   * Ionicons-style glyph name (e.g. "add"). Widened from
   * `keyof typeof Ionicons.glyphMap` to string: there is no icon font in
   * nitro-ui-renderer, so SilverIcon maps a few names and placeholders the rest.
   */
  icon: string;
  /** Required in mobile for the accessible name; the renderer has no a11y props, so this is accepted but not surfaced. */
  label: string;
  onPress: () => void;
  /** Skip the selection haptic for buttons that fire their own. */
  silent?: boolean;
  disabled?: boolean;
  /** A small ember dot on the plate: something behind this button needs a look. */
  alert?: boolean;
};

/**
 * Header icon button: a 34px round plate inside a 44px hit area. The single
 * implementation for every screen; do not hand-roll these.
 *
 * Port note: Pressable becomes TapGestureRecognizer (action + haptic) plus a
 * zero-duration LongPressGestureRecognizer that animates the pressed opacity
 * (view.animate) and restores it on release/cancel. accessibilityRole/Label/
 * State have no renderer equivalents and are dropped.
 */
export function IconButton({ icon, label, onPress, silent, disabled, alert }: Props) {
  void label;
  const latest = useRef({ onPress, silent, disabled });
  latest.current = { onPress, silent, disabled };

  const tap = useMemo(() => {
    const recognizer = new TapGestureRecognizer();
    recognizer.onTap = () => {
      const { onPress: cb, silent: s, disabled: d } = latest.current;
      if (d) return;
      if (!s) haptic.select();
      cb();
    };
    return recognizer;
  }, []);

  const press = useMemo(() => {
    const recognizer = new LongPressGestureRecognizer();
    recognizer.minimumPressDuration = 0;
    recognizer.onLongPress = (gesture, view) => {
      if (latest.current.disabled) return;
      let opacity: number | undefined;
      if (gesture.state === GestureRecognizerState.Began) opacity = PRESSED_OPACITY;
      else if (gesture.state === GestureRecognizerState.Ended || gesture.state === GestureRecognizerState.Cancelled) opacity = 1;
      if (opacity === undefined) return;
      view.animate(0.12, AnimationCurve.EaseOut, () => {
        view.opacity = opacity;
      }).startAnimation();
    };
    return recognizer;
  }, []);

  return (
    <View
      isUserInteractionEnabled={!disabled}
      layout={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}
      style={{ opacity: disabled ? 0.35 : 1 }}
      gestureRecognizers={[tap, press]}
    >
      <View
        layout={{ width: 34, height: 34, borderWidth: 1, alignItems: "center", justifyContent: "center" }}
        style={{ background: palette.plate, borderColor: palette.hairline, cornerRadius: 17 }}
      >
        <SilverIcon name={icon} size={18} color={palette.ink} />
        {alert && (
          <View
            layout={{ position: "absolute", top: -1, right: -1, width: 10, height: 10, borderWidth: 2 }}
            style={{ background: palette.ember, borderColor: palette.ground, cornerRadius: 5 }}
          />
        )}
      </View>
    </View>
  );
}
