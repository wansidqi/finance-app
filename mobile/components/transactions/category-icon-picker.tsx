import { haptic, PRESSED_OPACITY } from "@/constants/motion";
import { palette } from "@/constants/palette";
import { Ionicons } from "@expo/vector-icons";
import { useRef, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";

type Glyph = keyof typeof Ionicons.glyphMap;

export type IconOption<T extends string> = { value: T; icon: Glyph; label: string };

/** Icon cell size (matches h-11 w-11). */
const ICON = 44;
/** Widest a name bubble can be. */
const BUBBLE_FRAME = 200;

/**
 * Categories as one row of icons that scrolls sideways, like the goal icons.
 * Tap to choose; hold one to see its name in a bubble above it (gone when you
 * let go). The chosen category's name is spelled out by the field label, so
 * the row itself never needs words.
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
  const scrollX = useRef(0);

  const peeked = peek === null ? null : options.find((o) => o.value === peek) ?? null;
  // Position of the peeked icon in the visible row; the bubble hangs from its near edge at the sides.
  const iconX = peeked ? (xs.current[peeked.value] ?? 0) - scrollX.current : 0;
  const align = iconX < width.current / 3 ? "left" : iconX > (width.current * 2) / 3 ? "right" : "center";
  const left = Math.min(Math.max(iconX, 0), Math.max(width.current - ICON, 0));

  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel={accessibilityLabel}
      onLayout={(e) => (width.current = e.nativeEvent.layout.width)}
      style={{ height: ICON, zIndex: 10 }}
    >
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
        scrollEventThrottle={16}
        onScroll={(e) => (scrollX.current = e.nativeEvent.contentOffset.x)}
        contentContainerStyle={{ gap: 8 }}
      >
        {options.map((o) => {
          const selected = o.value === value;
          const peeking = peek === o.value;
          return (
            <Pressable
              key={o.value}
              onLayout={(e) => (xs.current[o.value] = e.nativeEvent.layout.x)}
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
          );
        })}
      </ScrollView>

      {/* Outside the scroll view so it is never clipped, and it follows the icon's place on screen. */}
      {peeked && (
        <View
          pointerEvents="none"
          className="absolute"
          style={{
            bottom: ICON + 6,
            width: BUBBLE_FRAME,
            ...(align === "left"
              ? { left, alignItems: "flex-start" }
              : align === "right"
                ? { left: left + ICON - BUBBLE_FRAME, alignItems: "flex-end" }
                : { left: left + ICON / 2 - BUBBLE_FRAME / 2, alignItems: "center" }),
          }}
        >
          <View
            className="rounded-lg px-2.5 py-1.5"
            style={{ backgroundColor: palette.plateHi, borderWidth: 1, borderColor: palette.verdigrisLt }}
          >
            <Text numberOfLines={1} maxFontSizeMultiplier={1.3} className="font-sans-semibold text-[13px] leading-[18px] text-ink-bright">
              {peeked.label}
            </Text>
          </View>
        </View>
      )}
    </View>
  );
}
