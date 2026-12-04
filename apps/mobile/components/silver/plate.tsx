import { palette } from "@/constants/palette";
import { LinearGradient } from "expo-linear-gradient";
import { ReactNode } from "react";
import { StyleProp, StyleSheet, View, ViewStyle } from "react-native";

type Props = {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  className?: string;
  /** Default inner padding (16 / 13). Pass false to lay out edge to edge. */
  padded?: boolean;
  radius?: number;
};

/**
 * A raised plate of blackened metal: a subtle vertical tonal gradient, a 1px
 * inner top highlight, a 1px silver hairline border and a soft offset shadow.
 * Depth is tonal, never glow. Do not nest plates.
 */
export function Plate({ children, style, className, padded = true, radius = 20 }: Props) {
  return (
    <View
      className={className}
      style={[
        {
          borderRadius: radius,
          backgroundColor: palette.plate,
          shadowColor: "#000",
          shadowOpacity: 0.35,
          shadowRadius: 18,
          shadowOffset: { width: 0, height: 8 },
          elevation: 4,
        },
        style,
      ]}
    >
      <View style={{ borderRadius: radius, overflow: "hidden" }}>
        <LinearGradient colors={[palette.plateHi, palette.plate]} style={StyleSheet.absoluteFill} />
        <View
          pointerEvents="none"
          style={{ position: "absolute", top: 0, left: 0, right: 0, height: 1, backgroundColor: palette.highlight }}
        />
        <View style={padded ? { paddingHorizontal: 18, paddingVertical: 16 } : undefined}>
          {children}
        </View>
        <View
          pointerEvents="none"
          style={[
            StyleSheet.absoluteFill,
            { borderRadius: radius, borderWidth: 1, borderColor: palette.hairlineSoft },
          ]}
        />
      </View>
    </View>
  );
}
