import { SKELETON_RULE, SkeletonLine, SkeletonPlate } from "@/components/silver/skeleton";
import { palette } from "@/constants/palette";
import { View } from "react-native";

// Skeleton for the Reports content under the (real) period bar and tab strip:
//   plate: 156px donut ring + legend rows (40px each)
//   "history" heading, plate: legend keys, 164px chart, Income/Expenses/Net figures
//   "Zakat and tax" heading, plate of two link rows, footnote
// Omitted (data-conditional): empty-legend text, savings sentence, "no category" link.

const DONUT = 156;
const RING = 20;
const LEGEND_ROWS = 4;

function SectionTitleSkeleton({ width }: { width: number }) {
  // SectionTitle: mb-3 mt-7, 17/24 text
  return <SkeletonLine width={width} lineHeight={24} barHeight={16} style={{ marginTop: 28, marginBottom: 12 }} />;
}

function LegendRowSkeleton() {
  // LegendRow: min-h 40, gap-2, 10px swatch, 18 + 16 line text column, percent
  return (
    <View className="min-h-[40px] flex-row items-center gap-2">
      <View style={{ width: 10, height: 10, borderRadius: 3, backgroundColor: palette.plateHi }} />
      <View className="flex-1">
        <SkeletonLine width="60%" lineHeight={18} barHeight={11} />
        <SkeletonLine width="40%" lineHeight={16} barHeight={10} />
      </View>
      <SkeletonLine width={28} lineHeight={18} barHeight={11} />
    </View>
  );
}

function FigureSkeleton() {
  // Figure: 16 label, mt-0.5, 20 value
  return (
    <View className="flex-1">
      <SkeletonLine width={44} lineHeight={16} barHeight={10} />
      <SkeletonLine width={72} lineHeight={20} barHeight={13} style={{ marginTop: 2 }} />
    </View>
  );
}

function LinkRowSkeleton({ rule }: { rule?: boolean }) {
  // LinkRow: min-h-11, gap-3, py-3, 20px icon, 20 + 24 + 16 text lines, chevron
  return (
    <View className="min-h-11 flex-row items-center gap-3 py-3" style={rule ? SKELETON_RULE : undefined}>
      <View style={{ width: 20, height: 20, borderRadius: 10, backgroundColor: palette.plateHi }} />
      <View className="flex-1">
        <SkeletonLine width="55%" lineHeight={20} barHeight={12} />
        <SkeletonLine width={110} lineHeight={24} barHeight={16} />
        <SkeletonLine width="70%" lineHeight={16} barHeight={10} />
      </View>
      <View style={{ width: 16, height: 16, borderRadius: 4, backgroundColor: palette.plateHi }} />
    </View>
  );
}

export function ReportsSkeletonLoader() {
  return (
    <View>
      {/* Breakdown plate (mt-4) */}
      <SkeletonPlate style={{ marginTop: 16 }}>
        <View className="flex-row items-center gap-4">
          <View
            style={{
              width: DONUT,
              height: DONUT,
              borderRadius: DONUT / 2,
              borderWidth: RING,
              borderColor: palette.plateHi,
            }}
          />
          <View className="flex-1">
            {Array.from({ length: LEGEND_ROWS }, (_, i) => (
              <LegendRowSkeleton key={i} />
            ))}
          </View>
        </View>
      </SkeletonPlate>

      {/* History */}
      <SectionTitleSkeleton width={120} />
      <SkeletonPlate>
        <View className="mb-3 flex-row gap-4">
          <SkeletonLine width={64} lineHeight={20} barHeight={12} />
          <SkeletonLine width={72} lineHeight={20} barHeight={12} />
        </View>
        {/* HistoryChart: PLOT_HEIGHT 140 + 24 for axis labels */}
        <View style={{ height: 164, borderRadius: 8, backgroundColor: palette.plateHi, opacity: 0.6 }} />
        <View
          className="mt-3 flex-row justify-between"
          style={{ borderTopWidth: 1, borderTopColor: palette.hairlineSoft, paddingTop: 10 }}
        >
          <FigureSkeleton />
          <FigureSkeleton />
          <FigureSkeleton />
        </View>
      </SkeletonPlate>

      {/* Zakat and tax */}
      <SectionTitleSkeleton width={110} />
      <SkeletonPlate>
        <LinkRowSkeleton rule />
        <LinkRowSkeleton />
      </SkeletonPlate>
      <SkeletonLine width="75%" lineHeight={16} barHeight={10} style={{ marginTop: 8 }} />
    </View>
  );
}
