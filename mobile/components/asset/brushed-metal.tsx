import { mix } from "@/constants/color-utils";
import { palette } from "@/constants/palette";
import { LinearGradient } from "expo-linear-gradient";
import { memo, ReactNode, useMemo } from "react";
import { StyleSheet, View } from "react-native";

const LINE_GAP = 3;

/** Deterministic pseudo-random in [0,1) so the grain is stable between renders. */
function rand(n: number) {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

type Props = {
  height: number;
  radius?: number;
  children: ReactNode;
};

/**
 * A brushed-metal card face: a diagonal tonal gradient, fine horizontal grain
 * lines of varying strength, a soft vertical sheen and a 1px top highlight.
 * Static, so it rasterises cleanly inside the animated card stack.
 */
export const BrushedMetal = memo(function BrushedMetal({ height, radius = 20, children }: Props) {
  // Same tones as the hero card, read live so the card follows the active theme.
  const hi = mix(palette.verdigrisDeep, palette.ground, 0.25);
  const base = palette.verdigrisDeep;
  const shade = palette.plate;
  const lines = useMemo(
    () =>
      Array.from({ length: Math.ceil(height / LINE_GAP) }, (_, i) => {
        const r = rand(i + 1);
        return { top: i * LINE_GAP, light: r > 0.45, alpha: 0.03 + rand(i + 91) * 0.07 };
      }),
    [height],
  );

  return (
    <View
      style={{
        borderRadius: radius,
        backgroundColor: base,
        shadowColor: "#000",
        shadowOpacity: 0.4,
        shadowRadius: 16,
        shadowOffset: { width: 0, height: 8 },
        elevation: 6,
      }}
    >
      <View style={{ borderRadius: radius, overflow: "hidden" }}>
        <LinearGradient
          colors={[hi, base, shade]}
          locations={[0, 0.5, 1]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={StyleSheet.absoluteFill}
        />
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          {lines.map((l) => (
            <View
              key={l.top}
              style={{
                position: "absolute",
                left: 0,
                right: 0,
                top: l.top,
                height: 1,
                backgroundColor: l.light ? `rgba(255,255,255,${l.alpha})` : `rgba(0,0,0,${l.alpha})`,
              }}
            />
          ))}
        </View>
        <LinearGradient
          pointerEvents="none"
          colors={["rgba(255,255,255,0)", "rgba(255,255,255,0.16)", "rgba(255,255,255,0)"]}
          locations={[0.15, 0.45, 0.8]}
          start={{ x: 0, y: 0.3 }}
          end={{ x: 1, y: 0.7 }}
          style={StyleSheet.absoluteFill}
        />
        <View
          pointerEvents="none"
          style={{ position: "absolute", top: 0, left: 0, right: 0, height: 1, backgroundColor: "rgba(255,255,255,0.35)" }}
        />
        {children}
        <View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, { borderRadius: radius, borderWidth: 1, borderColor: "rgba(255,255,255,0.12)" }]}
        />
      </View>
    </View>
  );
});
