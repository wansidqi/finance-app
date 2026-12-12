import type { ReactNode } from "react";
import { View } from "nitro-ui-renderer";
import { mix } from "../../constants/color-utils";
import { palette } from "../../constants/palette";
import { Veins } from "./veins";

/**
 * The one feature card per screen: a rich teal gradient with gold veins
 * running through it and a fine gold border. Holds a screen's headline figure.
 */
export function HeroCard({ children }: { children: ReactNode }) {
  return (
    <View
      layout={{ borderWidth: 1 }}
      style={{
        cornerRadius: 28,
        borderColor: palette.hairline,
        background: {
          type: "linear-gradient",
          colors: [mix(palette.verdigrisDeep, palette.ground, 0.25), palette.verdigrisDeep, palette.plate],
          start: { x: 0.1, y: 0 },
          end: { x: 0.9, y: 1 },
        },
        boxShadow: [{ offsetX: 0, offsetY: 12, blurRadius: 22, color: "rgba(0,0,0,0.4)" }],
      }}
    >
      <View layout={{ overflow: "hidden" }} style={{ cornerRadius: 28 }}>
        <Veins height={360} strength={0.9} />
        <View layout={{ paddingHorizontal: 22, paddingVertical: 22 }}>{children}</View>
      </View>
    </View>
  );
}
