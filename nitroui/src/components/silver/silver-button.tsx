import { useMemo, useRef } from "react";
import {
  AnimationCurve,
  GestureRecognizerState,
  LongPressGestureRecognizer,
  TapGestureRecognizer,
  Text,
  View,
} from "nitro-ui-renderer";
import { haptic, PRESSED_OPACITY } from "../../constants/motion";
import { palette } from "../../constants/palette";
import { fontSansBold } from "../../theme/fonts";
import type { StyleProps } from "nitro-ui-renderer";

type Variant =
  /** The main action: light verdigris fill, ground text. One per screen or sheet. */
  | "primary"
  /** Secondary: silver outline. */
  | "secondary"
  /** Destructive: ember outline and text. */
  | "danger"
  /** Quiet action: silver text, no container. (Mobile also underlined it; the renderer Text has no underline prop.) */
  | "text";

type Props = {
  label: string;
  onPress: () => void;
  variant?: Variant;
  disabled?: boolean;
  loading?: boolean;
  /** Stretch to the container's width. */
  full?: boolean;
  /** Accepted for API parity; renderer has no a11y label prop, so it is not surfaced. */
  accessibilityLabel?: string;
};

/**
 * Port note: Pressable becomes Tap + zero-duration LongPress recognizers
 * (pressed opacity via view.animate, restored on release/cancel). There is
 * no ActivityIndicator/spinner in nitro-ui-renderer, so `loading` shows the
 * label with a single trailing ellipsis and blocks presses instead of
 * showing a spinner. Any trailing dots/ellipsis the caller already put on
 * the label ("Backing up...", "Keeping…") are stripped first, so the
 * loading label never ends in "..…" or "……".
 */
export function SilverButton({ label, onPress, variant = "primary", disabled, loading, full, accessibilityLabel }: Props) {
  void accessibilityLabel;
  const inactive = !!(disabled || loading);
  const latest = useRef({ onPress, inactive });
  latest.current = { onPress, inactive };

  const tap = useMemo(() => {
    const recognizer = new TapGestureRecognizer();
    recognizer.onTap = () => {
      if (latest.current.inactive) return;
      haptic.select();
      latest.current.onPress();
    };
    return recognizer;
  }, []);

  const press = useMemo(() => {
    const recognizer = new LongPressGestureRecognizer();
    recognizer.minimumPressDuration = 0;
    recognizer.onLongPress = (gesture, view) => {
      if (latest.current.inactive) return;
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

  const box: StyleProps =
    variant === "primary"
      ? { background: palette.gold, borderColor: palette.gold }
      : variant === "secondary"
        ? { borderColor: palette.gold }
        : variant === "danger"
          ? { borderColor: palette.ember }
          : { borderColor: "transparent" };
  const labelColor =
    variant === "primary" ? palette.ground : variant === "danger" ? palette.ember : palette.ink;

  return (
    <View
      isUserInteractionEnabled={!inactive}
      layout={{
        minHeight: 48,
        alignItems: "center",
        justifyContent: "center",
        borderWidth: 1,
        paddingHorizontal: 20,
        alignSelf: full ? "stretch" : "flex-start",
        width: full ? "100%" : undefined,
      }}
      style={{ ...box, cornerRadius: 16, opacity: inactive ? 0.4 : 1 }}
      gestureRecognizers={[tap, press]}
    >
      <Text font={fontSansBold} fontSize={15} lineHeight={20} color={loading && variant === "primary" ? palette.ground : labelColor} numberOfLines={1}>
        {loading ? `${label.replace(/[\s.…]+$/, "")}…` : label}
      </Text>
    </View>
  );
}
