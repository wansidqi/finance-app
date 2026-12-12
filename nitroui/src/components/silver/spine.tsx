import { View } from "nitro-ui-renderer";
import { palette, SPINE_X } from "../../constants/palette";

const MINOR = 12;
const MAJOR = 60;
// Ticks are generated past any realistic screen height and clipped by the
// container (overflow hidden), so no onLayout measuring is needed.
const TICK_COUNT = 90;

type Props = { top: number; bottom: number };

/**
 * The engraved spine: a hairline ruler down the left edge with graduated ticks.
 * Decorative.
 *
 * SIMPLIFICATION vs mobile: the Expo version measured its height (onLayout),
 * drew an SVG ruler and animated a draw-in with Reanimated. This port is a
 * static column of 1px Views (vertical line + ticks every 12px, major every
 * 60px), clipped to the top/bottom frame. No draw-in animation, no measuring.
 */
export function Spine({ top, bottom }: Props) {
  return (
    <View
      isUserInteractionEnabled={false}
      layout={{ position: "absolute", left: SPINE_X, top, bottom, width: 14, overflow: "hidden" }}
    >
      <View
        layout={{ position: "absolute", left: 1, top: 0, bottom: 0, width: 1 }}
        style={{ background: palette.gold, opacity: 0.55 }}
      />
      {Array.from({ length: TICK_COUNT }, (_, i) => {
        const y = (i + 1) * MINOR;
        const major = y % MAJOR === 0;
        return (
          <View
            key={i}
            layout={{ position: "absolute", left: 1, top: y, width: major ? 12 : 6, height: 1 }}
            style={{ background: palette.gold, opacity: major ? 0.7 : 0.4 }}
          />
        );
      })}
    </View>
  );
}
