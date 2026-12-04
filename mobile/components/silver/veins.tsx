import { palette } from "@/constants/palette";
import { StyleSheet, View } from "react-native";
import Svg, { Defs, Ellipse, Path, RadialGradient, Stop } from "react-native-svg";

type Props = {
  /** Limit the marbled area to this height from the top. Omit to cover the whole screen. */
  height?: number;
  /** 0..1 multiplier for vein strength. Keep low behind dense content. */
  strength?: number;
};

// Branching gold cracks, authored once in a 360x440 box. Main veins first,
// then fine branches. Strokes only: no fills, no glow.
const MAIN = [
  "M-10 70 C 40 60, 70 110, 120 100 S 190 40, 230 70 S 300 130, 370 96",
  "M120 100 C 135 150, 120 190, 160 228 S 210 300, 196 360 S 230 420, 250 450",
  "M230 70 C 250 30, 280 20, 300 -10",
  "M160 228 C 110 240, 70 280, 20 270 S -10 300, -20 330",
];
const FINE = [
  "M40 62 C 46 40, 36 22, 44 0",
  "M120 100 C 100 120, 96 148, 70 160",
  "M190 54 C 200 36, 214 30, 226 8",
  "M300 118 C 312 150, 338 160, 356 190",
  "M196 330 C 224 322, 250 330, 272 312",
  "M160 228 C 176 214, 200 214, 214 192",
  "M70 160 C 50 170, 40 190, 22 196",
  "M250 100 C 262 124, 258 146, 276 160",
  "M120 100 C 150 84, 150 62, 176 56",
  "M96 240 C 90 262, 96 284, 86 304",
  // Lower half, so the cracks run the length of the screen.
  "M250 450 C 272 480, 262 508, 290 530",
  "M300 560 C 280 580, 284 604, 262 622",
  "M40 520 C 62 540, 58 566, 84 580",
  "M180 640 C 160 660, 164 690, 140 706",
  "M110 760 C 132 774, 130 796, 156 806",
  "M300 700 C 322 716, 318 744, 344 758",
];
// Second set of main veins in the lower half of the screen (viewBox y 440-900).
const LOWER = [
  "M-10 470 C 50 500, 90 470, 140 520 S 220 560, 262 600 S 330 660, 372 640",
  "M140 520 C 120 570, 150 610, 120 660 S 70 730, 96 790 S 130 850, 120 910",
  "M262 600 C 290 650, 276 700, 310 740 S 350 800, 340 860",
  "M-10 700 C 30 690, 60 720, 96 700",
];

/**
 * The kintsugi ground: soft marbled teal light and a few thin gold veins.
 * Purely decorative; hidden from assistive tech. Sits behind all content.
 */
export function Veins({ height, strength = 1 }: Props) {
  // Default: cover the whole screen, not just the top strip.
  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={height != null ? [StyleSheet.absoluteFill, { bottom: undefined, height }] : StyleSheet.absoluteFill}
    >
      <Svg width="100%" height="100%" viewBox="0 0 360 900" preserveAspectRatio="xMidYMin slice">
        <Defs>
          <RadialGradient id="marbleA" cx="50%" cy="50%" r="50%">
            <Stop offset="0" stopColor={palette.verdigrisLt} stopOpacity={0.22 * strength} />
            <Stop offset="1" stopColor={palette.verdigrisLt} stopOpacity={0} />
          </RadialGradient>
          <RadialGradient id="marbleB" cx="50%" cy="50%" r="50%">
            <Stop offset="0" stopColor={palette.verdigris} stopOpacity={0.28 * strength} />
            <Stop offset="1" stopColor={palette.verdigris} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Ellipse cx={250} cy={60} rx={190} ry={140} fill="url(#marbleA)" />
        <Ellipse cx={60} cy={250} rx={170} ry={150} fill="url(#marbleB)" />
        <Ellipse cx={290} cy={620} rx={170} ry={150} fill="url(#marbleA)" />
        <Ellipse cx={40} cy={800} rx={170} ry={150} fill="url(#marbleB)" />
        {[...MAIN, ...LOWER].map((d, i) => (
          <Path
            key={`m${i}`}
            d={d}
            fill="none"
            stroke={palette.gold}
            strokeWidth={1.4}
            strokeLinecap="round"
            opacity={0.5 * strength}
          />
        ))}
        {FINE.map((d, i) => (
          <Path
            key={`f${i}`}
            d={d}
            fill="none"
            stroke={palette.goldDeep}
            strokeWidth={0.8}
            strokeLinecap="round"
            opacity={0.55 * strength}
          />
        ))}
      </Svg>
    </View>
  );
}
