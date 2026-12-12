import type { ReactNode } from "react";
import { View, type LayoutLength, type StyleProps, type ViewProps } from "nitro-ui-renderer";
import { palette } from "../../constants/palette";

/**
 * Building blocks for loading skeletons. Each one reserves the same box as the
 * real element it stands for (its line height, not just the glyph height), so
 * the screen does not jump when the content arrives. Static, so there is
 * nothing looping to honour Reduce Motion for.
 *
 * Port note: RN DimensionValue/StyleProp<ViewStyle> become the renderer's
 * LayoutLength and StyleProps; layout (size/spacing) is passed via `layout`.
 */

/** A bar sitting in a line box of `lineHeight`, like a line of text. */
export function SkeletonLine({
  width,
  lineHeight,
  barHeight,
  radius = 6,
  layout,
  style,
}: {
  width: LayoutLength;
  /** Height of the text line it stands for. */
  lineHeight: number;
  /** Height of the visible bar; defaults to about 70% of the line. */
  barHeight?: number;
  radius?: number;
  layout?: ViewProps["layout"];
  style?: StyleProps;
}) {
  return (
    <View layout={{ height: lineHeight, justifyContent: "center", ...layout }} style={style}>
      <View layout={{ width, height: barHeight ?? Math.round(lineHeight * 0.7) }} style={{ background: palette.plateHi, cornerRadius: radius }} />
    </View>
  );
}

/** Flat stand-in for a Plate: same radius, padding and hairline border. */
export function SkeletonPlate({
  children,
  radius = 20,
  paddingHorizontal = 18,
  paddingVertical = 16,
  layout,
  style,
}: {
  children: ReactNode;
  radius?: number;
  paddingHorizontal?: number;
  paddingVertical?: number;
  layout?: ViewProps["layout"];
  style?: StyleProps;
}) {
  return (
    <View
      layout={{
        borderWidth: 1,
        // Plate draws its border as an overlay (no layout space); a real border takes 1px, so take it off the padding.
        paddingHorizontal: paddingHorizontal - 1,
        paddingVertical: paddingVertical - 1,
        ...layout,
      }}
      style={{ background: palette.plate, borderColor: palette.hairlineSoft, cornerRadius: radius, ...style }}
    >
      {children}
    </View>
  );
}

/**
 * Hairline rule. Shape changed from mobile's RN style object
 * ({borderBottomWidth, borderBottomColor}) because the renderer has a single
 * all-edges borderWidth and no per-edge widths; spread as layout/style props:
 * `<View layout={SKELETON_RULE.layout} style={SKELETON_RULE.style}>`.
 */
export const SKELETON_RULE = {
  layout: { borderWidth: 1 },
  style: { borderColor: palette.hairlineSoft },
} as const;
