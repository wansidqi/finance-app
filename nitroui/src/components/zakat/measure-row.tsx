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
 * - Mobile's gold split (teal EngravedBar + gold gradient overlay blending
 *   over BLEND=14px either side of the threshold) is one gradient fill here:
 *   colour stops at the threshold ± the blend zone, whose width is a
 *   percentage of the track (`blendPercent`, from the caller's measured
 *   width; estimated from a 320pt track when the caller passes none).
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
  /** Teal-to-gold blend width either side of the threshold, as a percentage of the track (mobile: BLEND=14px). */
  blendPercent?: number;
};

/** 0–100 clamped, rounded so percent strings stay short ("33.33%"). */
function percentOf(value: number, max: number): number {
  if (!Number.isFinite(value) || !Number.isFinite(max) || max <= 0) return 0;
  return Math.round(Math.max(0, Math.min(100, (value / max) * 100)) * 100) / 100;
}

export function MeasureRow({ label, status, value, amount, distance, tone = "plain", index, max, nisab, blendPercent }: Props) {
  void index;
  const percent = percentOf(value, max);
  const thresholdPercent = nisab != null && nisab > 0 ? percentOf(nisab, max) : null;
  const distanceColor = tone === "gold" ? palette.gold : tone === "ok" ? palette.verdigrisLt : palette.inkSoft;
  const goldSplit = tone === "gold" && thresholdPercent != null && percent > thresholdPercent;

  // One gradient fill for the split: teal up to the threshold, goldDeep at
  // the far edge of the blend zone, gold at the end (mobile's teal bar +
  // gold overlay, as colour stops). Locations are fill fractions.
  const blendTrackPct = blendPercent ?? (14 / 320) * 100;
  const blendFill = percent > 0 ? blendTrackPct / percent : 0;
  const thresholdFrac = percent > 0 && thresholdPercent != null ? thresholdPercent / percent : 0;
  const blendStart = Math.max(0, thresholdFrac - blendFill);
  const blendEnd = Math.min(1, thresholdFrac + blendFill);
  const splitGradient = {
    type: "linear-gradient" as const,
    colors: [palette.barOkFrom, palette.verdigrisLt, palette.goldDeep, palette.gold],
    locations: [0, blendStart, blendEnd, 1],
    start: { x: 0, y: 0 },
    end: { x: 1, y: 0 },
  };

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
          <View
            layout={{ position: "absolute", top: 0, left: 0, width: `${percent}%`, height: 10, overflow: "hidden" }}
            style={{ cornerRadius: 5, background: splitGradient }}
          >
            <View
              isUserInteractionEnabled={false}
              layout={{ position: "absolute", top: 0, left: 0, right: 0, height: 1 }}
              style={{ background: palette.highlight }}
            />
          </View>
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
