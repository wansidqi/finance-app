import { haptic, PRESSED_OPACITY } from "@/constants/motion";
import { palette } from "@/constants/palette";
import { Ionicons } from "@expo/vector-icons";
import { useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";

type Glyph = keyof typeof Ionicons.glyphMap;

export type IconOption<T extends string> = { value: T; icon: Glyph; label: string };

/** Icon cell size (matches h-11 w-11). */
const ICON = 44;
/** Widest a name bubble can be. */
const BUBBLE_FRAME = 200;

/**
 * Categories as a grid of icons, like the goal icons. Tap to choose; hold
 * one to see its name in a bubble above it (gone when you let go). The chosen
 * category's name is spelled out by the field label, so the grid itself
 * never needs words.
 */
export function CategoryIconPicker<T extends string>({
  options,
  value,
  onChange,
  allowDeselect = false,
  accessibilityLabel,
}: {
  options: IconOption<T>[];
  value: T | null;
  onChange: (value: T) => void;
  /** Tapping the selected icon calls onChange again (to clear it). */
  allowDeselect?: boolean;
  accessibilityLabel: string;
}) {
  const [peek, setPeek] = useState<T | null>(null);
  const width = useRef(0);
  const xs = useRef<Partial<Record<T, number>>>({});

  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel={accessibilityLabel}
      onLayout={(e) => (width.current = e.nativeEvent.layout.width)}
      className="flex-row flex-wrap gap-2"
    >
      {options.map((o) => {
        const selected = o.value === value;
        const peeking = peek === o.value;
        // Keep the bubble on screen: hang it from the icon's near edge at the sides.
        const x = xs.current[o.value] ?? 0;
        const align = x < width.current / 3 ? "left" : x > (width.current * 2) / 3 ? "right" : "center";
        return (
          <View
            key={o.value}
            onLayout={(e) => (xs.current[o.value] = e.nativeEvent.layout.x)}
            // The bubble overlaps the row above, so it must draw over its neighbours.
            style={{ zIndex: peeking ? 10 : 0, elevation: peeking ? 10 : 0 }}
          >
            <Pressable
              onPress={() => {
                if (selected && !allowDeselect) return;
                haptic.select();
                onChange(o.value);
              }}
              onLongPress={() => {
                haptic.select();
                setPeek(o.value);
              }}
              onPressOut={() => setPeek(null)}
              delayLongPress={300}
              accessibilityRole="radio"
              accessibilityLabel={o.label}
              accessibilityState={{ selected }}
              style={({ pressed }) => ({ opacity: pressed && !peeking ? PRESSED_OPACITY : 1 })}
              className={`h-11 w-11 items-center justify-center rounded-xl border ${
                selected ? "border-verdigris-lt bg-verdigris-deep" : "border-verdigris-deep"
              }`}
            >
              <Ionicons name={o.icon} size={20} color={selected ? palette.inkBright : palette.ink} />
            </Pressable>

            {peeking && (
              <View
                pointerEvents="none"
                className="absolute"
                // A fixed-width frame (not the 44pt cell) so a long name isn't squeezed; the bubble sits in it.
                style={{
                  bottom: ICON + 6,
                  width: BUBBLE_FRAME,
                  ...(align === "left"
                    ? { left: 0, alignItems: "flex-start" }
                    : align === "right"
                      ? { right: 0, alignItems: "flex-end" }
                      : { left: ICON / 2 - BUBBLE_FRAME / 2, alignItems: "center" }),
                }}
              >
                <View
                  className="rounded-lg px-2.5 py-1.5"
                  style={{ backgroundColor: palette.plateHi, borderWidth: 1, borderColor: palette.verdigrisLt }}
                >
                  <Text
                    numberOfLines={1}
                    maxFontSizeMultiplier={1.3}
                    className="font-sans-semibold text-[13px] leading-[18px] text-ink-bright"
                  >
                    {o.label}
                  </Text>
                </View>
              </View>
            )}
          </View>
        );
      })}
    </View>
  );
}
