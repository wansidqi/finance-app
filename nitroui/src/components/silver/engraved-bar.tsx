import { View } from "nitro-ui-renderer";
import { palette } from "../../constants/palette";

type Props = {
  /** Final width in px. Animate by clipping this in a growing wrapper. Ignored when widthPercent is set. */
  width?: number;
  /**
   * Percentage (0–100, clamped) of the available width: the outer View takes
   * the full width and the fill inside it takes this share, with the same
   * gradient + top-highlight layers as the px bar. For rows that cannot
   * measure their width in px (mobile's MeasureRows measure natively).
   */
  widthPercent?: number;
  height?: number;
  /** ok = aqua; plain = not reached (muted teal); gold = threshold reached/exceeded. */
  tone?: "ok" | "plain" | "gold";
  /** Corners rounded by the pill radius (default all four); split segments round only their outer end. */
  maskedCorners?: ("topLeft" | "topRight" | "bottomLeft" | "bottomRight")[];
};

/** A smooth pill progress bar: a teal gradient with a soft top highlight. */
export function EngravedBar({ width, widthPercent, height = 10, tone = "plain", maskedCorners }: Props) {
  const colors =
    tone === "gold"
      ? [palette.goldDeep, palette.gold]
      : tone === "ok"
        ? [palette.barOkFrom, palette.verdigrisLt]
        : [palette.barPlainFrom, palette.barPlainTo];
  const gradient = { type: "linear-gradient" as const, colors, start: { x: 0, y: 0 }, end: { x: 1, y: 0 } };
  const highlight = (
    <View
      isUserInteractionEnabled={false}
      layout={{ position: "absolute", top: 0, left: 0, right: 0, height: 1 }}
      style={{ background: palette.highlight }}
    />
  );

  if (widthPercent != null) {
    const percent = Number.isFinite(widthPercent) ? Math.max(0, Math.min(100, widthPercent)) : 0;
    return (
      <View layout={{ width: "100%", height, overflow: "hidden" }} style={{ cornerRadius: height / 2, maskedCorners }}>
        <View layout={{ width: `${percent}%`, height: "100%" }} style={{ background: gradient }}>
          {highlight}
        </View>
      </View>
    );
  }

  return (
    <View
      layout={{ width: width ?? 0, height, overflow: "hidden" }}
      style={{ cornerRadius: height / 2, background: gradient, maskedCorners }}
    >
      {highlight}
    </View>
  );
}
