import { mix } from "@/constants/color-utils";
import { palette } from "@/constants/palette";
import { LinearGradient } from "expo-linear-gradient";
import { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { Veins } from "./veins";

/**
 * The one feature card per screen: a rich teal gradient with gold veins
 * running through it and a fine gold border. Holds a screen's headline figure.
 */
export function HeroCard({ children }: { children: ReactNode }) {
  return (
    <View
      style={{
        borderRadius: 28,
        shadowColor: "#000",
        shadowOpacity: 0.4,
        shadowRadius: 22,
        shadowOffset: { width: 0, height: 12 },
        elevation: 6,
      }}
    >
      <View style={{ borderRadius: 28, overflow: "hidden" }}>
        <LinearGradient
          colors={[mix(palette.verdigrisDeep, palette.ground, 0.25), palette.verdigrisDeep, palette.plate]}
          start={{ x: 0.1, y: 0 }}
          end={{ x: 0.9, y: 1 }}
          style={StyleSheet.absoluteFill}
        />
        <Veins height={360} strength={0.9} />
        <View style={{ paddingHorizontal: 22, paddingVertical: 22 }}>{children}</View>
        <View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, { borderRadius: 28, borderWidth: 1, borderColor: palette.hairline }]}
        />
      </View>
    </View>
  );
}
