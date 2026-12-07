import { haptic } from "@/constants/motion";
import { palette } from "@/constants/palette";
import { HistoryPoint, sameMonth, YearMonth } from "@/local/report";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import Svg, { Line, Path } from "react-native-svg";

type Props = {
  points: HistoryPoint[];
  selected: YearMonth;
  onSelect: (ym: YearMonth) => void;
  incomeColor: string;
  expenseColor: string;
  /** Hide the axis figures (app-wide "hide amounts"). */
  hideAmounts: boolean;
};

const PLOT_HEIGHT = 140;
const AXIS_WIDTH = 44;
const BAR_GAP = 2;
const RADIUS = 4;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** A round axis maximum at or above `value`: 1, 2, 2.5 or 5 times a power of ten. */
export function niceMax(value: number): number {
  if (value <= 0) return 100;
  const pow = 10 ** Math.floor(Math.log10(value));
  for (const step of [1, 2, 2.5, 5, 10]) if (step * pow >= value) return step * pow;
  return 10 * pow;
}

function compact(n: number): string {
  if (n >= 1_000_000) return `${+(n / 1_000_000).toFixed(1)}m`;
  if (n >= 1000) return `${+(n / 1000).toFixed(1)}k`;
  return String(Math.round(n));
}

/** A bar with rounded top corners, anchored square to the baseline. */
function barPath(x: number, w: number, top: number, bottom: number) {
  const h = bottom - top;
  if (h <= 0) return "";
  const r = Math.min(RADIUS, w / 2, h);
  return `M ${x} ${bottom} L ${x} ${top + r} Q ${x} ${top} ${x + r} ${top} L ${x + w - r} ${top} Q ${x + w} ${top} ${x + w} ${top + r} L ${x + w} ${bottom} Z`;
}

/**
 * Income beside expenses for each of the last few months, on one shared axis.
 * Tapping a month selects it for the whole screen; the selected month stays at
 * full strength while the others recede.
 */
export function HistoryChart({ points, selected, onSelect, incomeColor, expenseColor, hideAmounts }: Props) {
  const [width, setWidth] = useState(0);
  const max = niceMax(Math.max(...points.map((p) => Math.max(p.income, p.expenses)), 0));
  const ticks = [0, max / 2, max];

  const plotWidth = Math.max(0, width - AXIS_WIDTH);
  const groupWidth = points.length ? plotWidth / points.length : 0;
  const barWidth = Math.max(4, Math.min(18, (groupWidth - 12) / 2));
  const y = (v: number) => PLOT_HEIGHT - (v / max) * PLOT_HEIGHT;

  return (
    <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      {width > 0 && (
        <View style={{ height: PLOT_HEIGHT + 24 }}>
          <Svg width={width} height={PLOT_HEIGHT + 1} style={{ position: "absolute", top: 0, left: 0 }}>
            {ticks.map((t) => (
              <Line
                key={t}
                x1={AXIS_WIDTH}
                x2={width}
                y1={y(t) + 0.5}
                y2={y(t) + 0.5}
                stroke={t === 0 ? palette.hairline : palette.hairlineSoft}
                strokeWidth={1}
              />
            ))}
            {points.map((p, i) => {
              const cx = AXIS_WIDTH + groupWidth * i + groupWidth / 2;
              const dim = !sameMonth(p, selected);
              const opacity = dim ? 0.4 : 1;
              return [
                <Path
                  key={`i${i}`}
                  d={barPath(cx - barWidth - BAR_GAP / 2, barWidth, y(p.income), PLOT_HEIGHT)}
                  fill={incomeColor}
                  fillOpacity={opacity}
                />,
                <Path
                  key={`e${i}`}
                  d={barPath(cx + BAR_GAP / 2, barWidth, y(p.expenses), PLOT_HEIGHT)}
                  fill={expenseColor}
                  fillOpacity={opacity}
                />,
              ];
            })}
          </Svg>

          {/* Axis figures. */}
          {!hideAmounts &&
            ticks.map((t) => (
              <Text
                key={t}
                className="font-sans text-[11px] leading-4 text-ink-faint"
                maxFontSizeMultiplier={1.2}
                style={{ position: "absolute", left: 0, width: AXIS_WIDTH - 6, top: y(t) - 8, textAlign: "right", fontVariant: ["tabular-nums"] }}
              >
                {compact(t)}
              </Text>
            ))}

          {/* One tap target per month: the full column plus its label. */}
          {points.map((p, i) => {
            const isSelected = sameMonth(p, selected);
            return (
              <Pressable
                key={`${p.year}-${p.month}`}
                onPress={() => {
                  if (isSelected) return;
                  haptic.select();
                  onSelect({ year: p.year, month: p.month });
                }}
                accessibilityRole="button"
                accessibilityState={{ selected: isSelected }}
                accessibilityLabel={`${MONTHS[p.month]} ${p.year}`}
                style={{ position: "absolute", top: 0, bottom: 0, left: AXIS_WIDTH + groupWidth * i, width: groupWidth }}
                className="items-center justify-end"
              >
                <Text
                  maxFontSizeMultiplier={1.2}
                  className={`text-[12px] leading-4 ${isSelected ? "font-sans-semibold text-ink-bright" : "font-sans text-ink-faint"}`}
                >
                  {MONTHS[p.month]}
                </Text>
              </Pressable>
            );
          })}
        </View>
      )}
    </View>
  );
}
