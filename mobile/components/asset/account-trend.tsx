import { haptic } from "@/constants/motion";
import { palette } from "@/constants/palette";
import { useFormatRM } from "@/hooks/use-format-rm";
import { useGetAssetHistory } from "@/services/asset";
import { useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import Svg, { Line, Path } from "react-native-svg";

const DAY = 86_400_000;
const RANGES = [
  { key: "30d", label: "30 days", days: 30 },
  { key: "6m", label: "6 months", days: 182 },
  { key: "all", label: "All", days: null },
] as const;
type RangeKey = (typeof RANGES)[number]["key"];

const PLOT_H = 72;
const PAD = 4;
/** Text on the hero is always light. */
const SOFT = "rgba(255,255,255,0.72)";

/** SQLite stamps are "YYYY-MM-DD HH:MM:SS" (UTC) or ISO; both parse to a time. */
export function parseStamp(s: string): number {
  const t = Date.parse(/Z|[+-]\d\d:?\d\d$/.test(s) ? s : s.replace(" ", "T") + "Z");
  return Number.isNaN(t) ? 0 : t;
}

const shortDate = (t: number) => new Date(t).toLocaleDateString("en-MY", { day: "numeric", month: "short" });

/**
 * How the account's total moved: a step line (the value holds until it
 * changes) over the chosen range, with the change in Ringgit and percent.
 * Built from the account's own value history; with fewer than two points it
 * says so instead of drawing anything.
 */
export function AccountTrend({ assetId, current }: { assetId: number; current: number }) {
  const { formatRM, hideAmounts } = useFormatRM();
  const { data: history } = useGetAssetHistory(assetId);
  const [range, setRange] = useState<RangeKey>("30d");
  const [width, setWidth] = useState(0);

  const view = useMemo(() => {
    const now = Date.now();
    const entries = [...(history ?? [])]
      .filter((h) => h.price !== null)
      .map((h) => ({ t: parseStamp(h.recorded_at), v: h.price as number }))
      .sort((a, b) => a.t - b.t);
    if (entries.length === 0) return null;
    const days = RANGES.find((r) => r.key === range)!.days;
    const from = days === null ? entries[0].t : now - days * DAY;
    // The value in force at the start of the range, then every change inside it, then today.
    const before = [...entries].reverse().find((e) => e.t <= from);
    const inside = entries.filter((e) => e.t > from);
    const pts = [{ t: Math.max(from, entries[0].t), v: (before ?? inside[0] ?? entries[0]).v }, ...inside];
    pts.push({ t: now, v: current });
    if (pts.length < 2 || pts[pts.length - 1].t - pts[0].t < DAY / 2) return null;
    const start = pts[0].v;
    return { pts, start, delta: current - start, percent: start > 0 ? ((current - start) / start) * 100 : null };
  }, [history, range, current]);

  const geometry = useMemo(() => {
    if (!view || width <= 0) return null;
    const { pts } = view;
    const t0 = pts[0].t;
    const t1 = pts[pts.length - 1].t;
    const vs = pts.map((p) => p.v);
    let lo = Math.min(...vs);
    let hi = Math.max(...vs);
    if (hi - lo < 1) {
      lo -= 1;
      hi += 1;
    }
    const x = (t: number) => PAD + ((t - t0) / (t1 - t0 || 1)) * (width - PAD * 2);
    const y = (v: number) => PAD + (1 - (v - lo) / (hi - lo)) * (PLOT_H - PAD * 2);
    let d = `M ${x(pts[0].t)} ${y(pts[0].v)}`;
    for (let i = 1; i < pts.length; i++) d += ` L ${x(pts[i].t)} ${y(pts[i - 1].v)} L ${x(pts[i].t)} ${y(pts[i].v)}`;
    return { d, t0, t1, endX: x(t1), endY: y(pts[pts.length - 1].v) };
  }, [view, width]);

  const up = (view?.delta ?? 0) >= 0;
  const changeText = view
    ? view.delta === 0
      ? "No change"
      : `${up ? "+" : "−"}${formatRM(Math.abs(view.delta), { decimals: true })}${
          view.percent !== null && !hideAmounts ? `  (${up ? "+" : "−"}${Math.abs(view.percent).toFixed(1)}%)` : ""
        }`
    : null;

  return (
    <View className="mt-5">
      <View className="flex-row items-center justify-between">
        <Text
          className="flex-1 font-sans-semibold text-[14px] leading-5"
          style={{ color: "#FFFFFF", fontVariant: ["tabular-nums"] }}
          numberOfLines={1}
        >
          {changeText ?? "Value over time"}
        </Text>
        <View className="flex-row" accessibilityRole="tablist">
          {RANGES.map((r) => {
            const active = r.key === range;
            return (
              <Pressable
                key={r.key}
                onPress={() => {
                  if (!active) haptic.select();
                  setRange(r.key);
                }}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                accessibilityLabel={r.label}
                hitSlop={{ top: 8, bottom: 8 }}
                className="min-h-[32px] justify-center px-2"
              >
                <Text
                  className={`text-[12px] leading-4 ${active ? "font-sans-semibold" : "font-sans"}`}
                  style={{ color: active ? "#FFFFFF" : SOFT, textDecorationLine: active ? "underline" : "none" }}
                  maxFontSizeMultiplier={1.3}
                >
                  {r.key === "all" ? "All" : r.key === "30d" ? "30d" : "6m"}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)} className="mt-1">
        {view && geometry ? (
          <>
            <Svg width={width} height={PLOT_H} accessibilityLabel={`Account value over the last ${RANGES.find((r) => r.key === range)!.label}. ${changeText}`}>
              <Line x1={0} x2={width} y1={PLOT_H - 0.5} y2={PLOT_H - 0.5} stroke="rgba(255,255,255,0.18)" strokeWidth={1} />
              <Path d={geometry.d} stroke={palette.verdigrisLt} strokeWidth={2} fill="none" strokeLinejoin="round" />
            </Svg>
            <View className="mt-1 flex-row justify-between">
              <Text className="font-sans text-[11px] leading-4" style={{ color: SOFT }} maxFontSizeMultiplier={1.3}>
                {shortDate(geometry.t0)}
              </Text>
              <Text className="font-sans text-[11px] leading-4" style={{ color: SOFT }} maxFontSizeMultiplier={1.3}>
                Today
              </Text>
            </View>
          </>
        ) : (
          <Text className="py-3 font-sans text-[13px] leading-[18px]" style={{ color: SOFT }}>
            {view === null && (history?.length ?? 0) > 0
              ? "Nothing has changed in this time yet."
              : "The trend appears once the value has changed a few times."}
          </Text>
        )}
      </View>
    </View>
  );
}
