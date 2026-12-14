import { View } from "nitro-ui-renderer";
import { palette } from "../../constants/palette";
import { AppText } from "../silver/app-text";
import { EngravedBar } from "../silver/engraved-bar";

/**
 * Zakat-local port of mobile's silver MeasureRow (mobile/components/silver/
 * measure.tsx), which has no nitro silver twin yet. Geometry is mobile's:
 * name/amount line (semibold 15/20 + 14/20), status/distance line
 * (12/16, mb-2), then a 10px engraved bar on a plateHi track.
 *
 * Adaptations (renderer limits):
 * - No native measuring (no onLayout), so the bar and the nisab threshold
 *   are percentages of the track (`EngravedBar widthPercent`, added by the
 *   silver port for exactly these rows) instead of measured px widths.
 * - `max`/`nisab` are explicit props instead of MeasureList context; the
 *   caller passes one shared `max` for the group, as mobile does.
 * - The gold-at-threshold split keeps mobile's two segments (teal up to
 *   nisab, gold beyond) but meets at a hard seam: mobile blends over
 *   BLEND=14px either side of the threshold, which needs a measured width.
 * - No measure-out animation (mobile: staggered withTiming per row);
 *   `index` is accepted for API parity and ignored, like Seal's `delay`.
 *   The dashed NisabMark is not ported: mobile's zakat rows never show it
 *   (nisab page passes showMarker={false}, haul page passes no nisab).
 */
type Props = {
  label: string;
  /** Short state beside the label, e.g. "Haul complete" or "Nisab not reached". */
  status: string;
  value: number;
  /** The held amount, formatted (e.g. "RM31,900.00"). Shown on the label line. */
  amount?: string;
  /** Signed distance text, e.g. "+RM7,590.00"; null when there is no nisab. */
  distance: string | null;
  tone?: "ok" | "plain" | "gold";
  /** Position in the list (mobile used it for the staggered measure-out). */
  index?: number;
  /** Shared scale for the group of rows. */
  max: number;
  /** Threshold on the shared scale; the bar turns gold beyond it. */
  nisab?: number | null;
};

/** 0–100 clamped, rounded so percent strings stay short ("33.33%"). */
function percentOf(value: number, max: number): number {
  if (!Number.isFinite(value) || !Number.isFinite(max) || max <= 0) return 0;
  return Math.round(Math.max(0, Math.min(100, (value / max) * 100)) * 100) / 100;
}

export function MeasureRow({ label, status, value, amount, distance, tone = "plain", index, max, nisab }: Props) {
  void index;
  const percent = percentOf(value, max);
  const thresholdPercent = nisab != null && nisab > 0 ? percentOf(nisab, max) : null;
  const distanceColor = tone === "gold" ? palette.gold : tone === "ok" ? palette.verdigrisLt : palette.inkSoft;
  const goldSplit = tone === "gold" && thresholdPercent != null && percent > thresholdPercent;

  return (
    <View layout={{ paddingVertical: 8 }}>
      {/* Line 1: name left, held amount right. Neither can push the other off. */}
      <View layout={{ flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", gap: 12 }}>
        <AppText
          color={palette.ink}
          fontWeight="semibold"
          fontSize={15}
          lineHeight={20}
          numberOfLines={1}
          ellipsizeMode="tail"
          iosRenderer="core-text"
          layout={{ flex: 1, minWidth: 0 }}
        >
          {label}
        </AppText>
        {amount ? (
          <AppText color={palette.ink} fontWeight="semibold" fontSize={14} lineHeight={20} numberOfLines={1} iosRenderer="core-text" layout={{ flexShrink: 0 }}>
            {amount}
          </AppText>
        ) : null}
      </View>
      {/* Line 2: state left (wraps if long), distance right. Never drawn over the bar. */}
      <View layout={{ flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: 12, marginTop: 2, marginBottom: 8 }}>
        <AppText color={palette.inkSoft} fontSize={12} lineHeight={16} layout={{ flex: 1, minWidth: 0 }}>
          {status}
        </AppText>
        {distance ? (
          <AppText color={distanceColor} fontWeight="semibold" fontSize={12} lineHeight={16} numberOfLines={1} iosRenderer="core-text" layout={{ flexShrink: 0 }}>
            {distance}
          </AppText>
        ) : null}
      </View>
      {/* Bar: plateHi track, engraved fill clipped to its share of `max`. */}
      <View layout={{ height: 10, width: "100%", justifyContent: "center" }}>
        <View
          layout={{ position: "absolute", top: 0, left: 0, right: 0, height: 10 }}
          style={{ background: palette.plateHi, cornerRadius: 5 }}
        />
        {goldSplit ? (
          <>
            {/* Up to the threshold stays teal; whatever goes beyond it is gold. */}
            <View
              layout={{ position: "absolute", top: 0, left: 0, width: `${thresholdPercent}%`, height: 10, overflow: "hidden" }}
              style={{ cornerRadius: 5, maskedCorners: ["topRight", "bottomRight"] }}
            >
              <EngravedBar widthPercent={100} height={10} tone="ok" />
            </View>
            <View
              layout={{
                position: "absolute",
                top: 0,
                left: `${thresholdPercent}%`,
                width: `${Math.round((percent - thresholdPercent) * 100) / 100}%`,
                height: 10,
                overflow: "hidden",
              }}
              style={{ cornerRadius: 5, maskedCorners: ["topLeft", "bottomLeft"] }}
            >
              <EngravedBar widthPercent={100} height={10} tone="gold" />
            </View>
          </>
        ) : percent > 0 ? (
          <View
            layout={{ position: "absolute", top: 0, left: 0, width: `${percent}%`, height: 10, overflow: "hidden" }}
            style={{ cornerRadius: 5 }}
          >
            <EngravedBar widthPercent={100} height={10} tone={tone} />
          </View>
        ) : null}
      </View>
    </View>
  );
}
