import { hexToHsv, hsvToHex, normalizeHex, type HSV } from "@/constants/color-utils";
import { palette } from "@/constants/palette";
import { LinearGradient } from "expo-linear-gradient";
import { useEffect, useRef, useState } from "react";
import { PanResponder, Text, TextInput, View } from "react-native";

const HUES = ["#ff0000", "#ffff00", "#00ff00", "#00ffff", "#0000ff", "#ff00ff", "#ff0000"] as const;

type Props = { value: string; onChange: (hex: string) => void };

/** Saturation/brightness square, hue strip and hex field. */
export function ColorPicker({ value, onChange }: Props) {
  const [hsv, setHsv] = useState<HSV>(() => hexToHsv(value));
  const [text, setText] = useState(value);
  const hsvRef = useRef(hsv);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const sq = useRef({ w: 1, h: 1 });
  const strip = useRef({ w: 1 });

  // External value changed (switching which colour is edited).
  useEffect(() => {
    if (value !== hsvToHex(hsvRef.current)) {
      const next = hexToHsv(value);
      hsvRef.current = next;
      setHsv(next);
    }
    setText(value);
  }, [value]);

  const update = (next: HSV) => {
    hsvRef.current = next;
    setHsv(next);
    const hex = hsvToHex(next);
    setText(hex);
    onChangeRef.current(hex);
  };
  const clamp = (n: number) => Math.max(0, Math.min(1, n));

  const squarePan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => move(e.nativeEvent.locationX, e.nativeEvent.locationY),
      onPanResponderMove: (e) => move(e.nativeEvent.locationX, e.nativeEvent.locationY),
    }),
  ).current;
  function move(x: number, y: number) {
    update({ ...hsvRef.current, s: clamp(x / sq.current.w), v: 1 - clamp(y / sq.current.h) });
  }

  const huePan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => moveHue(e.nativeEvent.locationX),
      onPanResponderMove: (e) => moveHue(e.nativeEvent.locationX),
    }),
  ).current;
  function moveHue(x: number) {
    update({ ...hsvRef.current, h: clamp(x / strip.current.w) * 360 });
  }

  const hueColor = hsvToHex({ h: hsv.h, s: 1, v: 1 });
  const knob = {
    position: "absolute" as const,
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: "#fff",
    marginLeft: -10,
    marginTop: -10,
  };

  return (
    <View style={{ gap: 12 }}>
      <View
        accessibilityLabel="Colour shade"
        onLayout={(e) => (sq.current = { w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
        style={{ height: 160, borderRadius: 12, overflow: "hidden" }}
        {...squarePan.panHandlers}
      >
        <LinearGradient pointerEvents="none" colors={["#ffffff", hueColor]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={{ position: "absolute", inset: 0 }} />
        <LinearGradient pointerEvents="none" colors={["rgba(0,0,0,0)", "#000000"]} start={{ x: 0, y: 0 }} end={{ x: 0, y: 1 }} style={{ position: "absolute", inset: 0 }} />
        <View
          pointerEvents="none"
          style={[knob, { left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%`, backgroundColor: hsvToHex(hsv) }]}
        />
      </View>
      <View
        accessibilityLabel="Hue"
        onLayout={(e) => (strip.current = { w: e.nativeEvent.layout.width })}
        style={{ height: 28, borderRadius: 14, justifyContent: "center" }}
        {...huePan.panHandlers}
      >
        <LinearGradient pointerEvents="none" colors={[...HUES]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={{ height: 14, borderRadius: 7 }} />
        <View pointerEvents="none" style={[knob, { left: `${(hsv.h / 360) * 100}%`, top: 14, backgroundColor: hueColor }]} />
      </View>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
        <View style={{ width: 44, height: 44, borderRadius: 12, backgroundColor: hsvToHex(hsv), borderWidth: 1, borderColor: palette.hairline }} />
        <TextInput
          value={text}
          onChangeText={(t) => {
            setText(t);
            const hex = normalizeHex(t);
            if (hex) {
              const next = hexToHsv(hex);
              hsvRef.current = next;
              setHsv(next);
              onChangeRef.current(hex);
            }
          }}
          autoCapitalize="none"
          autoCorrect={false}
          maxLength={7}
          placeholder="#rrggbb"
          placeholderTextColor={palette.inkFaint}
          accessibilityLabel="Hex colour"
          className="min-h-[44px] flex-1 rounded-xl border border-ink-soft bg-ground px-3 font-sans text-[15px] text-ink focus:border-verdigris-lt"
        />
      </View>
      <Text className="font-sans text-[12px] leading-4 text-ink-faint">Drag the square for shade, the strip for hue, or type a hex code.</Text>
    </View>
  );
}
