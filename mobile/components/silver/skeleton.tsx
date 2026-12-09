import { palette } from "@/constants/palette";
import { ReactNode } from "react";
import { DimensionValue, StyleProp, View, ViewStyle } from "react-native";

/**
 * Building blocks for loading skeletons. Each one reserves the same box as the
 * real element it stands for (its line height, not just the glyph height), so
 * the screen does not jump when the content arrives. Static, so there is
 * nothing looping to honour Reduce Motion for.
 */

/** A bar sitting in a line box of `lineHeight`, like a line of text. */
export function SkeletonLine({
  width,
  lineHeight,
  barHeight,
  radius = 6,
  style,
}: {
  width: DimensionValue;
  /** Height of the text line it stands for. */
  lineHeight: number;
  /** Height of the visible bar; defaults to about 70% of the line. */
  barHeight?: number;
  radius?: number;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View style={[{ height: lineHeight, justifyContent: "center" }, style]}>
      <View
        style={{
          width,
          height: barHeight ?? Math.round(lineHeight * 0.7),
          borderRadius: radius,
          backgroundColor: palette.plateHi,
        }}
      />
    </View>
  );
}

/** Flat stand-in for a Plate: same radius, padding and hairline border. */
export function SkeletonPlate({
  children,
  radius = 20,
  paddingHorizontal = 18,
  paddingVertical = 16,
  style,
}: {
  children: ReactNode;
  radius?: number;
  paddingHorizontal?: number;
  paddingVertical?: number;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View
      style={[
        {
          borderRadius: radius,
          backgroundColor: palette.plate,
          // Plate draws its border as an overlay (no layout space); a real border takes 1px, so take it off the padding.
          paddingHorizontal: paddingHorizontal - 1,
          paddingVertical: paddingVertical - 1,
          borderWidth: 1,
          borderColor: palette.hairlineSoft,
        },
        style,
      ]}
    >
      {children}
    </View>
  );
}

export const SKELETON_RULE = { borderBottomWidth: 1, borderBottomColor: palette.hairlineSoft } as const;
