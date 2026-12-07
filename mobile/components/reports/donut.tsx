import { palette } from "@/constants/palette";
import { Text, View } from "react-native";
import Svg, { Circle, Path } from "react-native-svg";

export type DonutSlice = { key: string; amount: number; share: number; color: string };

type Props = {
  slices: DonutSlice[];
  /** Key of the highlighted slice; the others dim. */
  selected: string | null;
  onSelect: (key: string | null) => void;
  centerLabel: string;
  centerValue: string;
  size?: number;
  thickness?: number;
};

/** Gap between adjacent slices, in px along the ring's centre line. */
const GAP = 2;

function polar(cx: number, cy: number, r: number, angle: number) {
  // 0 rad = 12 o'clock, clockwise.
  return { x: cx + r * Math.sin(angle), y: cy - r * Math.cos(angle) };
}

function arcPath(cx: number, cy: number, r: number, start: number, end: number) {
  const a = polar(cx, cy, r, start);
  const b = polar(cx, cy, r, end);
  const large = end - start > Math.PI ? 1 : 0;
  return `M ${a.x} ${a.y} A ${r} ${r} 0 ${large} 1 ${b.x} ${b.y}`;
}

/**
 * Part-to-whole ring for at most five slices. Slices are separated by a small
 * gap; tapping one (or its legend row) highlights it and shows it in the
 * centre. Identity never rests on colour alone: the legend beside it names
 * every slice with its amount and share.
 */
export function Donut({ slices, selected, onSelect, centerLabel, centerValue, size = 156, thickness = 20 }: Props) {
  const r = (size - thickness) / 2;
  const c = size / 2;
  const gapAngle = slices.length > 1 ? GAP / r : 0;

  let angle = 0;
  const arcs = slices.map((s) => {
    const sweep = s.share * Math.PI * 2;
    const start = angle + gapAngle / 2;
    const end = angle + sweep - gapAngle / 2;
    angle += sweep;
    return { ...s, start, end };
  });

  return (
    <View style={{ width: size, height: size }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Svg width={size} height={size}>
        {/* Empty track, visible where nothing is recorded yet. */}
        <Circle cx={c} cy={c} r={r} stroke={palette.hairlineSoft} strokeWidth={thickness} fill="none" />
        {arcs.map((a) => {
          const dim = selected != null && selected !== a.key;
          const onPress = () => onSelect(selected === a.key ? null : a.key);
          if (slices.length === 1) {
            return (
              <Circle key={a.key} cx={c} cy={c} r={r} stroke={a.color} strokeWidth={thickness} fill="none" onPress={onPress} />
            );
          }
          if (a.end <= a.start) return null; // too thin to draw past its gaps
          return (
            <Path
              key={a.key}
              d={arcPath(c, c, r, a.start, a.end)}
              stroke={a.color}
              strokeOpacity={dim ? 0.3 : 1}
              strokeWidth={thickness}
              fill="none"
              onPress={onPress}
            />
          );
        })}
      </Svg>
      <View
        pointerEvents="none"
        className="items-center justify-center"
        style={{ position: "absolute", top: thickness, left: thickness, right: thickness, bottom: thickness }}
      >
        <Text numberOfLines={2} className="text-center font-sans text-[12px] leading-4 text-ink-soft" maxFontSizeMultiplier={1.2}>
          {centerLabel}
        </Text>
        <Text
          numberOfLines={1}
          adjustsFontSizeToFit
          className="mt-0.5 font-sans-semibold text-[16px] leading-6 text-ink-bright"
          style={{ fontVariant: ["tabular-nums"] }}
          maxFontSizeMultiplier={1.2}
        >
          {centerValue}
        </Text>
      </View>
    </View>
  );
}
