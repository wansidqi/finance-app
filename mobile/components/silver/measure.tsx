import { duration, easeOut } from "@/constants/motion";
import { palette } from "@/constants/palette";
import { createContext, ReactNode, useContext, useEffect, useState } from "react";
import { LayoutChangeEvent, Text, View } from "react-native";
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
} from "react-native-reanimated";
import Svg, { Line } from "react-native-svg";
import { EngravedBar } from "./engraved-bar";

type Ctx = { width: number; max: number };
const MeasureCtx = createContext<Ctx>({ width: 0, max: 1 });

/**
 * Wraps a group of MeasureRows on one shared scale and draws the dashed nisab
 * line across all of them, so the threshold lines up from row to row.
 */
export function MeasureList({
  max,
  nisab,
  children,
}: {
  max: number;
  /** Threshold marked by the dashed line. Omit when no nisab is known. */
  nisab?: number | null;
  children: ReactNode;
}) {
  const reduced = useReducedMotion();
  const [width, setWidth] = useState(0);
  const fade = useSharedValue(reduced ? 1 : 0);
  useEffect(() => {
    fade.value = reduced ? 1 : withDelay(500, withTiming(1, { duration: duration.base, easing: easeOut }));
  }, [reduced, fade]);
  const fadeStyle = useAnimatedStyle(() => ({ opacity: fade.value }));

  const x = nisab != null && width > 0 && max > 0 ? width * Math.min(1, nisab / max) : null;

  return (
    <MeasureCtx.Provider value={{ width, max }}>
      <View onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}>
        {children}
        {x != null && (
          <Animated.View
            pointerEvents="none"
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={[{ position: "absolute", top: 0, bottom: 0, left: x - 1, width: 2 }, fadeStyle]}
          >
            <NisabDash />
          </Animated.View>
        )}
      </View>
    </MeasureCtx.Provider>
  );
}

function NisabDash() {
  const [h, setH] = useState(0);
  return (
    <View style={{ flex: 1 }} onLayout={(e) => setH(e.nativeEvent.layout.height)}>
      {h > 0 && (
        <Svg width={2} height={h}>
          <Line
            x1={1}
            y1={0}
            x2={1}
            y2={h}
            stroke={palette.gold}
            strokeWidth={1}
            strokeDasharray="4 4"
            opacity={0.6}
          />
        </Svg>
      )}
    </View>
  );
}

type RowProps = {
  label: string;
  /** Short state beside the label, e.g. "Haul complete" or "Not reached". */
  status: string;
  value: number;
  /** The held amount, formatted (e.g. "RM31,900.00"). Shown on the label line. */
  amount?: string;
  /** Signed distance text, e.g. "+RM 7,590.00" ; null when there is no nisab. */
  distance: string | null;
  tone?: "ok" | "plain";
  /** Position in the list, for the staggered measure-out. */
  index?: number;
};

/**
 * One engraved bar measured out from the ruler, with its signed distance at the
 * bar's end (or on the label line when it would not fit).
 */
export function MeasureRow({ label, status, value, amount, distance, tone = "plain", index = 0 }: RowProps) {
  const { width, max } = useContext(MeasureCtx);
  const reduced = useReducedMotion();
  const barW = width > 0 && max > 0 ? Math.max(0, Math.min(width, width * (value / max))) : 0;

  const progress = useSharedValue(reduced ? 1 : 0);
  useEffect(() => {
    progress.value = reduced
      ? 1
      : withDelay(index * 90, withTiming(1, { duration: duration.focal, easing: easeOut }));
  }, [reduced, index, progress]);
  const clip = useAnimatedStyle(() => ({ width: barW * progress.value }));

  const distanceColor = tone === "ok" ? palette.verdigrisLt : palette.inkSoft;
  const a11y = [label, status, amount, distance ? `${distance} from the threshold` : null]
    .filter(Boolean)
    .join(", ");

  return (
    <View className="py-2" accessible accessibilityLabel={a11y}>
      {/* Line 1: name left, held amount right. Neither can push the other off. */}
      <View className="flex-row items-baseline justify-between gap-3">
        <Text className="min-w-0 flex-1 font-sans-semibold text-[15px] leading-5 text-ink" numberOfLines={1}>
          {label}
        </Text>
        {amount ? (
          <Text
            className="shrink-0 font-sans-semibold text-[14px] leading-5 text-ink"
            style={{ fontVariant: ["tabular-nums"] }}
            maxFontSizeMultiplier={1.3}
          >
            {amount}
          </Text>
        ) : null}
      </View>
      {/* Line 2: state left (wraps if long), distance right. Never drawn over the bar. */}
      <View className="mb-2 mt-0.5 flex-row items-start justify-between gap-3">
        <Text className="min-w-0 flex-1 font-sans text-[12px] leading-4 text-ink-soft" maxFontSizeMultiplier={1.3}>
          {status}
        </Text>
        {distance ? (
          <Text
            className="shrink-0 font-sans-semibold text-[12px] leading-4"
            style={{ color: distanceColor, fontVariant: ["tabular-nums"] }}
            maxFontSizeMultiplier={1.3}
          >
            {distance}
          </Text>
        ) : null}
      </View>
      <View style={{ height: 10, justifyContent: "center" }}>
        <View style={{ position: "absolute", left: 0, right: 0, height: 10, borderRadius: 5, backgroundColor: "rgba(163,194,192,0.12)" }} />
        <Animated.View style={[{ height: 10, overflow: "hidden", borderRadius: 5 }, clip]}>
          {barW > 0 && <EngravedBar width={barW} height={10} tone={tone} />}
        </Animated.View>
      </View>
    </View>
  );
}
