import type { ReactNode } from "react";
import { View, type StyleProps, type ViewProps } from "nitro-ui-renderer";
import { palette } from "../../constants/palette";

type Props = {
  children: ReactNode;
  /** Renderer style props (nitro-ui-renderer), merged over the plate defaults. */
  style?: StyleProps;
  layout?: ViewProps["layout"];
  /** Accepted for mobile API parity; ignored until nitrowind is wired (future codemod). */
  className?: string;
  /** Default inner padding (18 / 16). Pass false to lay out edge to edge. */
  padded?: boolean;
  radius?: number;
};

/**
 * A raised plate of blackened metal: a subtle vertical tonal gradient, a 1px
 * inner top highlight, a 1px silver hairline border and a soft offset shadow.
 * Depth is tonal, never glow. Do not nest plates.
 *
 * Port note: expo-linear-gradient + the RN shadow/elevation props become the
 * renderer's gradient `background`, `borderWidth/borderColor` and `boxShadow`.
 */
export function Plate({ children, style, layout, padded = true, radius = 20 }: Props) {
  return (
    <View
      layout={{ borderWidth: 1, ...layout }}
      style={{
        cornerRadius: radius,
        background: {
          type: "linear-gradient",
          colors: [palette.plateHi, palette.plate],
          start: { x: 0, y: 0 },
          end: { x: 0, y: 1 },
        },
        borderColor: palette.hairlineSoft,
        boxShadow: [{ offsetX: 0, offsetY: 8, blurRadius: 18, color: "rgba(0,0,0,0.35)" }],
        ...style,
      }}
    >
      <View layout={{ overflow: "hidden" }} style={{ cornerRadius: radius }}>
        <View
          isUserInteractionEnabled={false}
          layout={{ position: "absolute", top: 0, left: 0, right: 0, height: 1 }}
          style={{ background: palette.highlight }}
        />
        <View layout={padded ? { paddingHorizontal: 18, paddingVertical: 16 } : undefined}>{children}</View>
      </View>
    </View>
  );
}
