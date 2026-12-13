import type { ReactNode } from "react";
import { View } from "nitro-ui-renderer";
import { mix } from "../../constants/color-utils";
import { palette } from "../../constants/palette";
import { Veins } from "./veins";

/**
 * The one feature card per screen: a rich teal gradient with gold veins
 * running through it and a fine gold border. Holds a screen's headline figure.
 *
 * Geometry mirrors mobile exactly: the outer View carries only the shadow;
 * the inner View (radius 28, overflow hidden) holds the gradient, the veins
 * (height 360, strength 0.9), the 22px-padded content and finally the 1px
 * hairline border as an absolute overlay — the border takes no layout space,
 * so the content padding stays a true 22px on every side.
 */
export function HeroCard({ children }: { children: ReactNode }) {
  return (
    <View
      style={{
        cornerRadius: 28,
        boxShadow: [{ offsetX: 0, offsetY: 12, blurRadius: 22, color: "rgba(0,0,0,0.4)" }],
      }}
    >
      <View
        layout={{ overflow: "hidden" }}
        style={{
          cornerRadius: 28,
          background: {
            type: "linear-gradient",
            colors: [mix(palette.verdigrisDeep, palette.ground, 0.25), palette.verdigrisDeep, palette.plate],
            start: { x: 0.1, y: 0 },
            end: { x: 0.9, y: 1 },
          },
        }}
      >
        <Veins height={360} strength={0.9} />
        <View layout={{ paddingHorizontal: 22, paddingVertical: 22 }}>{children}</View>
        <View
          isUserInteractionEnabled={false}
          layout={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, borderWidth: 1 }}
          style={{ borderColor: palette.hairline, cornerRadius: 28 }}
        />
      </View>
    </View>
  );
}
