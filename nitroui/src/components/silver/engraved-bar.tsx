import { View } from "nitro-ui-renderer";
import { palette } from "../../constants/palette";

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
      ? [palette.goldDeep, palette.gold]
      : tone === "ok"
        ? [palette.barOkFrom, palette.verdigrisLt]
        : [palette.barPlainFrom, palette.barPlainTo];
  return (
    <View
      layout={{ width, height, overflow: "hidden" }}
      style={{
        cornerRadius: height / 2,
        background: { type: "linear-gradient", colors, start: { x: 0, y: 0 }, end: { x: 1, y: 0 } },
      }}
    >
      <View
        isUserInteractionEnabled={false}
        layout={{ position: "absolute", top: 0, left: 0, right: 0, height: 1 }}
        style={{ background: palette.highlight }}
      />
    </View>
  );
}
