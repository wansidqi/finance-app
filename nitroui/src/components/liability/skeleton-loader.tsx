import { View } from "nitro-ui-renderer";
import { palette } from "../../constants/palette";
import { SkeletonLine, SkeletonPlate } from "../silver/skeleton";

// Port of mobile/components/liability/skeleton-loader.tsx for the
// Liabilities screen, mirroring the loaded layout:
//   hero card (label, 54pt figure, summary line)
//   "Debts" heading with its total, one plate of rows
//   "Commitments" heading with its monthly total, one plate of rows
// Each row is a MeasureRow (name/amount, status/distance, 10px bar) plus the
// 44px "Make payment" link, inside LiabilityListItem's py-1.5 and hairline.
// Port note: the row's bottom hairline (mobile SKELETON_RULE borderBottom)
// is a 1px divider View — the renderer has no per-edge border widths.

function LiabilityCardSkeleton() {
  return (
    <View layout={{ paddingVertical: 6 }}>
      <View layout={{ paddingVertical: 8 }}>
        <View layout={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
          <SkeletonLine width={150} lineHeight={20} barHeight={14} />
          <SkeletonLine width={84} lineHeight={20} barHeight={13} />
        </View>
        <View layout={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12, marginTop: 2, marginBottom: 8 }}>
          <SkeletonLine width={120} lineHeight={16} barHeight={10} />
          <SkeletonLine width={72} lineHeight={16} barHeight={10} />
        </View>
        <View layout={{ height: 10 }} style={{ background: palette.plateHi, cornerRadius: 5 }} />
      </View>
      <View layout={{ minHeight: 44, alignItems: "flex-start", justifyContent: "center" }}>
        <SkeletonLine width={92} lineHeight={20} barHeight={13} />
      </View>
      <View layout={{ height: 1 }} style={{ background: palette.hairlineSoft }} />
    </View>
  );
}

function SectionSkeleton({ titleWidth, totalWidth, rows }: { titleWidth: number; totalWidth: number; rows: number }) {
  return (
    <View>
      <View layout={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 8, marginTop: 28 }}>
        <SkeletonLine width={titleWidth} lineHeight={24} barHeight={16} />
        <SkeletonLine width={totalWidth} lineHeight={20} barHeight={12} />
      </View>
      <SkeletonPlate>
        {Array.from({ length: rows }, (_, i) => (
          <LiabilityCardSkeleton key={i} />
        ))}
      </SkeletonPlate>
    </View>
  );
}

export function LiabilitySkeletonLoader() {
  return (
    <View>
      {/* HeroCard stand-in: radius 28, padding 21, border 1 (VaultHeroSkeleton pattern) */}
      <View
        layout={{ paddingHorizontal: 21, paddingVertical: 21, borderWidth: 1 }}
        style={{ background: palette.plate, borderColor: palette.hairline, cornerRadius: 28 }}
      >
        <SkeletonLine width={80} lineHeight={20} barHeight={14} />
        <SkeletonLine width={200} lineHeight={60} barHeight={44} radius={10} layout={{ marginTop: 4 }} />
        <SkeletonLine width="70%" lineHeight={20} barHeight={13} layout={{ marginTop: 12 }} />
      </View>

      <SectionSkeleton titleWidth={64} totalWidth={84} rows={2} />
      <SectionSkeleton titleWidth={112} totalWidth={104} rows={1} />
    </View>
  );
}
