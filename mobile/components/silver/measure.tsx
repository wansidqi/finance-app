import { duration, easeOut } from "@/constants/motion";
import { palette } from "@/constants/palette";
import { createContext, ReactNode, useContext, useEffect, useState } from "react";
import { LayoutChangeEvent, Text, View } from "react-native";
import Animated, {
  SharedValue,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
} from "react-native-reanimated";
import { LinearGradient } from "expo-linear-gradient";
import Svg, { Line } from "react-native-svg";
import { EngravedBar } from "./engraved-bar";

type Ctx = {
  width: number;
  max: number;
  /** x of the dashed marker; null when the marker is hidden. */
  nisabX: number | null;
  /** x of the threshold on the shared scale, regardless of the marker. */
  thresholdX: number | null;
  fade: SharedValue<number> | null;
};
const MeasureCtx = createContext<Ctx>({ width: 0, max: 1, nisabX: null, thresholdX: null, fade: null });

/**
 * Wraps a group of MeasureRows on one shared scale. Each row draws the dashed
 * nisab marker over its own bar track only (never over the label text), at the
 * same x in every row so the threshold still lines up from row to row.
 */
export function MeasureList({
  max,
  nisab,
  showMarker = true,
  children,
}: {
  max: number;
  /** Threshold marked by the dashed line. Omit when no nisab is known. */
  nisab?: number | null;
  /** Draw the dashed threshold line. Off when the bar itself turns gold at the threshold. */
  showMarker?: boolean;
  children: ReactNode;
}) {
  const reduced = useReducedMotion();
  const [width, setWidth] = useState(0);
  const fade = useSharedValue(reduced ? 1 : 0);
  useEffect(() => {
    fade.value = reduced ? 1 : withDelay(500, withTiming(1, { duration: duration.base, easing: easeOut }));
  }, [reduced, fade]);

  const thresholdX = nisab != null && width > 0 && max > 0 ? width * Math.min(1, nisab / max) : null;

  return (
    <MeasureCtx.Provider
      value={{ width, max, nisabX: showMarker ? thresholdX : null, thresholdX, fade }}
    >
      <View onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}>{children}</View>
    </MeasureCtx.Provider>
  );
}

const BLEND = 14; // px of teal-to-gold blend on each side of the threshold
const MARK_H = 10; // same as the bar track height

/** Dashed nisab tick, kept exactly within the bar track so it never pokes past the bar. */
function NisabMark({ x, fade }: { x: number; fade: SharedValue<number> | null }) {
  const style = useAnimatedStyle(() => ({ opacity: fade ? fade.value : 1 }));
  return (
    <Animated.View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[{ position: "absolute", top: 0, left: x - 1, width: 2, height: MARK_H }, style]}
    >
      <Svg width={2} height={MARK_H}>
        <Line
          x1={1}
          y1={0}
          x2={1}
          y2={MARK_H}
          stroke={palette.gold}
          strokeWidth={2}
          strokeDasharray="2 1.5"
          opacity={0.85}
        />
      </Svg>
    </Animated.View>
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
  tone?: "ok" | "plain" | "gold";
  /** Position in the list, for the staggered measure-out. */
  index?: number;
};

/**
 * One engraved bar measured out from the ruler, with its signed distance at the
 * bar's end (or on the label line when it would not fit).
 */
export function MeasureRow({ label, status, value, amount, distance, tone = "plain", index = 0 }: RowProps) {
  const { width, max, nisabX, thresholdX, fade } = useContext(MeasureCtx);
  const reduced = useReducedMotion();
  const barW = width > 0 && max > 0 ? Math.max(0, Math.min(width, width * (value / max))) : 0;

  const progress = useSharedValue(reduced ? 1 : 0);
  useEffect(() => {
    progress.value = reduced
      ? 1
      : withDelay(index * 90, withTiming(1, { duration: duration.focal, easing: easeOut }));
  }, [reduced, index, progress]);
  const clip = useAnimatedStyle(() => ({ width: barW * progress.value }));

  const distanceColor = tone === "gold" ? palette.gold : tone === "ok" ? palette.verdigrisLt : palette.inkSoft;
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
          {barW > 0 && tone === "gold" && thresholdX != null ? (
            // Up to the threshold stays teal; whatever goes beyond it is gold.
            // The colours blend over BLEND px either side of the threshold so there is no hard seam.
            <>
              <EngravedBar width={Math.min(barW, thresholdX + BLEND)} height={10} tone="ok" />
              {barW > thresholdX && (
                <LinearGradient
                  colors={["rgba(95,208,200,0)", palette.goldDeep, palette.gold] as const}
                  locations={[0, Math.min(1, (thresholdX + BLEND - Math.max(0, thresholdX - BLEND)) / (barW - Math.max(0, thresholdX - BLEND))), 1] as const}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 0 }}
                  style={{
                    position: "absolute",
                    top: 0,
                    bottom: 0,
                    left: Math.max(0, thresholdX - BLEND),
                    width: barW - Math.max(0, thresholdX - BLEND),
                  }}
                />
              )}
            </>
          ) : barW > 0 ? (
            <EngravedBar width={barW} height={10} tone={tone} />
          ) : null}
        </Animated.View>
        {nisabX != null && <NisabMark x={nisabX} fade={fade} />}
      </View>
    </View>
  );
}
