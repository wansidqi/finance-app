import { SKELETON_RULE, SkeletonLine, SkeletonPlate } from "@/components/silver/skeleton";
import { palette } from "@/constants/palette";
import { View } from "react-native";

// Skeleton for the Liabilities screen, mirroring the loaded layout:
//   hero card (label, 54pt figure, summary line)
//   "Debts" heading with its total, one plate of rows
//   "Commitments" heading with its monthly total, one plate of rows
// Each row is a MeasureRow (name/amount, status/distance, 10px bar) plus the
// 44px "Make payment" link, inside LiabilityListItem's py-1.5 and hairline.
export function LiabilityCardSkeleton() {
  return (
    <View className="py-1.5" style={SKELETON_RULE}>
      <View className="py-2">
        <View className="flex-row items-center justify-between gap-3">
          <SkeletonLine width={150} lineHeight={20} barHeight={14} />
          <SkeletonLine width={84} lineHeight={20} barHeight={13} />
        </View>
        <View className="mb-2 mt-0.5 flex-row items-center justify-between gap-3">
          <SkeletonLine width={120} lineHeight={16} barHeight={10} />
          <SkeletonLine width={72} lineHeight={16} barHeight={10} />
        </View>
        <View style={{ height: 10, borderRadius: 5, backgroundColor: palette.plateHi }} />
      </View>
      <View className="min-h-11 items-start justify-center">
        <SkeletonLine width={92} lineHeight={20} barHeight={13} />
      </View>
    </View>
  );
}

function SectionSkeleton({ titleWidth, totalWidth, rows }: { titleWidth: number; totalWidth: number; rows: number }) {
  return (
    <View>
      <View className="mb-2 mt-7 flex-row items-center justify-between">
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
      {/* HeroCard: radius 28, padding 22, teal gradient with a gold hairline */}
      <View
        style={{
          borderRadius: 28,
          backgroundColor: palette.plate,
          paddingHorizontal: 21,
          paddingVertical: 21,
          borderWidth: 1,
          borderColor: palette.hairline,
        }}
      >
        <SkeletonLine width={80} lineHeight={20} barHeight={14} />
        <SkeletonLine width={200} lineHeight={60} barHeight={44} radius={10} style={{ marginTop: 4 }} />
        <SkeletonLine width="70%" lineHeight={20} barHeight={13} style={{ marginTop: 12 }} />
      </View>

      <SectionSkeleton titleWidth={64} totalWidth={84} rows={2} />
      <SectionSkeleton titleWidth={112} totalWidth={104} rows={1} />
    </View>
  );
}
