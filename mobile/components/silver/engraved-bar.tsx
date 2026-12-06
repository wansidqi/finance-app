import { palette } from "@/constants/palette";
import { LinearGradient } from "expo-linear-gradient";
import { StyleSheet, View } from "react-native";

type Props = {
  /** Final width in px. Animate by clipping this in a growing wrapper. */
  width: number;
  height?: number;
  /** ok = aqua; plain = not reached (muted teal); gold = threshold reached/exceeded. */
  tone?: "ok" | "plain" | "gold";
};

/** A smooth pill progress bar: a teal gradient with a soft top highlight. */
export function EngravedBar({ width, height = 10, tone = "plain" }: Props) {
  const colors =
    tone === "gold"
      ? ([palette.goldDeep, palette.gold] as const)
      : tone === "ok"
        ? ([palette.barOkFrom, palette.verdigrisLt] as const)
        : ([palette.barPlainFrom, palette.barPlainTo] as const);
  return (
    <View style={{ width, height, borderRadius: height / 2, overflow: "hidden" }}>
      <LinearGradient
        colors={colors}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 0 }}
        style={StyleSheet.absoluteFill}
      />
      <View
        pointerEvents="none"
        style={{ position: "absolute", top: 0, left: 0, right: 0, height: 1, backgroundColor: palette.highlight }}
      />
    </View>
  );
}
