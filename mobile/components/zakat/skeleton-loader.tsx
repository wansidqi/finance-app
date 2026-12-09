import { SKELETON_RULE, SkeletonLine, SkeletonPlate } from "@/components/silver/skeleton";
import { palette } from "@/constants/palette";
import { View } from "react-native";

// Skeleton for the Zakat Tracker screen, mirroring the loaded layout:
//   hero card (label, 54pt figure, calculation note)
//   "Nisab and haul" heading, one plate (page title + dots, 4 MeasureRows, note)
//   "Total zakatable" plate
//   "Nisab source" heading + banner plate (title, subtitle, two action cells)
// Left out because they depend on data: the due Seal in the hero, the paid
// note, the expanded row details, and the "Pay zakat now" buttons.

// Each row mirrors MeasureRow (py-2: name/amount 20, status/distance 16 + mt-0.5 + mb-2,
// 10px bar) inside the Animated.View that draws border-b on all but the last row.
function RowSkeleton({ last }: { last: boolean }) {
  return (
    <View style={last ? undefined : SKELETON_RULE}>
      <View className="py-2">
        <View className="flex-row items-center justify-between gap-3">
          <SkeletonLine width={110} lineHeight={20} barHeight={14} />
          <SkeletonLine width={84} lineHeight={20} barHeight={13} />
        </View>
        <View className="mb-2 mt-0.5 flex-row items-center justify-between gap-3">
          <SkeletonLine width={96} lineHeight={16} barHeight={10} />
          <SkeletonLine width={64} lineHeight={16} barHeight={10} />
        </View>
        <View style={{ height: 10, borderRadius: 5, backgroundColor: palette.plateHi }} />
      </View>
    </View>
  );
}

const ROWS = 4;

export function ZakatSkeletonLoader() {
  return (
    <View>
      {/* HeroCard: radius 28, padding 22, gold hairline */}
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
        <SkeletonLine width={110} lineHeight={20} barHeight={14} />
        <SkeletonLine width={200} lineHeight={60} barHeight={44} radius={10} style={{ marginTop: 4 }} />
        <SkeletonLine width="75%" lineHeight={20} barHeight={13} style={{ marginTop: 12 }} />
      </View>

      {/* "Nisab and haul" heading (mb-3 mt-7, 17/24) */}
      <SkeletonLine width={120} lineHeight={24} barHeight={16} style={{ marginTop: 28, marginBottom: 12 }} />
      <SkeletonPlate>
        {/* Page title (15/20) and the pager dots */}
        <View className="mb-1 flex-row items-center justify-between">
          <SkeletonLine width={116} lineHeight={20} barHeight={14} />
          <View className="flex-row items-center gap-1.5">
            <View style={{ height: 6, width: 18, borderRadius: 3, backgroundColor: palette.plateHi }} />
            <View style={{ height: 6, width: 6, borderRadius: 3, backgroundColor: palette.plateHi }} />
          </View>
        </View>
        {Array.from({ length: ROWS }, (_, i) => (
          <RowSkeleton key={i} last={i === ROWS - 1} />
        ))}
        {/* Page note, mt-2, two lines of 12/16 */}
        <View className="mt-2">
          <SkeletonLine width="100%" lineHeight={16} barHeight={10} />
          <SkeletonLine width="62%" lineHeight={16} barHeight={10} />
        </View>
      </SkeletonPlate>

      {/* Total zakatable plate (mt-3): title 16/24 + two-line caption, amount on the right */}
      <SkeletonPlate style={{ marginTop: 12 }}>
        <View className="flex-row items-center justify-between gap-3">
          <View className="flex-1">
            <SkeletonLine width={116} lineHeight={24} barHeight={16} />
            <SkeletonLine width="100%" lineHeight={16} barHeight={10} style={{ marginTop: 2 }} />
            <SkeletonLine width="70%" lineHeight={16} barHeight={10} />
          </View>
          <SkeletonLine width={84} lineHeight={24} barHeight={16} />
        </View>
      </SkeletonPlate>

      {/* NisabSourceBanner (mt-4): heading 17/24 mb-2, then a plate */}
      <View className="mt-4">
        <SkeletonLine width={104} lineHeight={24} barHeight={16} style={{ marginBottom: 8 }} />
        <SkeletonPlate>
          <SkeletonLine width="80%" lineHeight={20} barHeight={14} />
          <SkeletonLine width={110} lineHeight={20} barHeight={13} style={{ marginTop: 2 }} />
          {/* Action row: mt-3, top hairline, two min-h-44 cells split by a 1x24 rule */}
          <View className="mt-3 flex-row items-center" style={{ borderTopWidth: 1, borderTopColor: palette.hairlineSoft }}>
            <View className="min-h-[44px] flex-1 items-center justify-center">
              <SkeletonLine width={110} lineHeight={20} barHeight={13} />
            </View>
            <View style={{ width: 1, height: 24, backgroundColor: palette.hairlineSoft }} />
            <View className="min-h-[44px] flex-1 items-center justify-center">
              <SkeletonLine width={96} lineHeight={20} barHeight={13} />
            </View>
          </View>
        </SkeletonPlate>
      </View>
    </View>
  );
}
