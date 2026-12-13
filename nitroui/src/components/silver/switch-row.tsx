import { useMemo, useRef } from "react";
import {
  AnimationCurve,
  GestureRecognizerState,
  LongPressGestureRecognizer,
  TapGestureRecognizer,
  Text,
  View,
  type ViewRef,
} from "nitro-ui-renderer";
import { palette } from "../../constants/palette";
import { fontSansMedium, fontSansRegular } from "../../theme/fonts";

type Props = {
  title: string;
  description: string;
  value: boolean;
  onValueChange: (v: boolean) => void;
  disabled?: boolean;
};

const TRACK_W = 51;
const TRACK_H = 31;
const THUMB = 27;
const THUMB_TRAVEL = TRACK_W - THUMB - 4; // 20

/**
 * A labelled on/off row for sheets. The whole row is the tap target.
 *
 * Port note: RN `Switch` has no renderer equivalent, so the switch is rebuilt
 * from Views — a pill track with a circular thumb. A TapGestureRecognizer on
 * the row toggles; a LongPressGestureRecognizer (minimumPressDuration 0)
 * drives the pressed opacity via view.animate, and the thumb slide is
 * animated with the thumb's ref.animate (setTranslation) on tap. Value
 * changes that do not come through a tap snap instantly (style translateX
 * follows `value`). accessibilityRole/Label/Hint/State from mobile have no
 * renderer props and are dropped (title/description stay visible text).
 */
export function SwitchRow({ title, description, value, onValueChange, disabled }: Props) {
  const thumbRef = useRef<ViewRef>(null);
  const latest = useRef({ value, onValueChange, disabled });
  latest.current = { value, onValueChange, disabled };

  const tap = useMemo(() => {
    const recognizer = new TapGestureRecognizer();
    recognizer.onTap = () => {
      const { value: v, onValueChange: cb, disabled: d } = latest.current;
      if (d) return;
      const next = !v;
      const thumb = thumbRef.current;
      if (thumb) {
        thumb.animate(0.14, AnimationCurve.EaseOut, () => {
          thumb.setTranslation(next ? THUMB_TRAVEL : 0, 0, 0);
        }).startAnimation();
      }
      cb(next);
    };
    return recognizer;
  }, []);

  const press = useMemo(() => {
    const recognizer = new LongPressGestureRecognizer();
    recognizer.minimumPressDuration = 0;
    recognizer.onLongPress = (gesture, view) => {
      if (latest.current.disabled) return;
      let opacity: number | undefined;
      if (gesture.state === GestureRecognizerState.Began) opacity = 0.7;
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
      layout={{
        minHeight: 56,
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        borderWidth: 1,
        paddingHorizontal: 16,
        paddingVertical: 12,
      }}
      style={{
        background: palette.groundHi,
        borderColor: value ? palette.verdigrisLt : palette.verdigrisDeep,
        cornerRadius: 16,
        opacity: disabled ? 0.5 : 1,
      }}
      gestureRecognizers={[tap, press]}
    >
      <View layout={{ flex: 1, paddingRight: 12 }}>
        <Text font={fontSansMedium} fontSize={14} lineHeight={20} color={palette.ink}>
          {title}
        </Text>
        <Text font={fontSansRegular} fontSize={13} lineHeight={18} color={palette.inkSoft} layout={{ marginTop: 2 }}>
          {description}
        </Text>
      </View>
      <View
        layout={{ width: TRACK_W, height: TRACK_H, borderWidth: 1 }}
        style={{
          background: value ? palette.verdigris : palette.trackOff,
          borderColor: "transparent",
          cornerRadius: TRACK_H / 2,
        }}
      >
        <View
          ref={thumbRef}
          layout={{ position: "absolute", left: 2, top: 1, width: THUMB, height: THUMB }}
          style={{ background: palette.ink, cornerRadius: THUMB / 2, translateX: value ? THUMB_TRAVEL : 0 }}
        />
      </View>
    </View>
  );
}
