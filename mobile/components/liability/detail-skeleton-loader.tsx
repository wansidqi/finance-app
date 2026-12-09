import { SkeletonLine, SkeletonPlate } from "@/components/silver/skeleton";
import { palette } from "@/constants/palette";
import { View } from "react-native";

// Skeleton for app/liability/[id].tsx (debt layout), mirroring the loaded screen:
//   hero card (label, 54pt figure, summary line)
//   pt-6, then one plate:
//     category + pencil/trash buttons (44px row), name (mb-4 mt-1)
//     repayment bar row (rule, pb-2 pt-4, MeasureRow), monthly payment | commitment columns (rule, py-4)
//     "Make payment" block (rule, pt-4): title, Pay from dropdown, amount input + Pay Now button
// Omitted (data-conditional): payment reminder row, settled message, edit-mode fields,
// and the commitment-only hero/layout (no repayment bar or months-left column).

const RULE_TOP = { borderTopWidth: 1, borderTopColor: palette.hairlineSoft } as const;

export function LiabilityDetailSkeletonLoader() {
  return (
    <View>
      {/* HeroCard: radius 28, padding 22, border 1 */}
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
        <SkeletonLine width="70%" lineHeight={20} barHeight={13} style={{ marginTop: 12 }} />
      </View>

      <View className="pt-6">
        <SkeletonPlate>
          {/* Category + edit/delete buttons (h-11 each, ml-1) */}
          <View className="flex-row items-center justify-between">
            <SkeletonLine width={56} lineHeight={20} barHeight={14} />
            <View className="flex-row">
              {[0, 1].map((i) => (
                <View key={i} className="ml-1 h-11 w-11 items-center justify-center">
                  <View style={{ width: 20, height: 20, borderRadius: 10, backgroundColor: palette.plateHi }} />
                </View>
              ))}
            </View>
          </View>

          {/* Name */}
          <View className="mb-4 mt-1">
            <SkeletonLine width={160} lineHeight={20} barHeight={14} />
          </View>

          {/* Repayment bar: MeasureRow inside pb-2 pt-4 */}
          <View className="pb-2 pt-4" style={RULE_TOP}>
            <View className="py-2">
              <View className="flex-row items-center justify-between gap-3">
                <SkeletonLine width={130} lineHeight={20} barHeight={14} />
                <SkeletonLine width={84} lineHeight={20} barHeight={13} />
              </View>
              <View className="mb-2 mt-0.5 flex-row items-center justify-between gap-3">
                <SkeletonLine width={100} lineHeight={16} barHeight={10} />
                <SkeletonLine width={60} lineHeight={16} barHeight={10} />
              </View>
              <View style={{ height: 10, borderRadius: 5, backgroundColor: palette.plateHi }} />
            </View>
          </View>

          {/* Monthly payment | payment commitment */}
          <View className="flex-row pb-4 pt-4" style={RULE_TOP}>
            <View className="flex-1">
              <SkeletonLine width={110} lineHeight={20} barHeight={13} style={{ marginBottom: 4 }} />
              <SkeletonLine width={90} lineHeight={20} barHeight={14} />
            </View>
            <View style={{ width: 1, backgroundColor: palette.hairlineSoft, marginVertical: 2 }} />
            <View className="flex-1 pl-4">
              <SkeletonLine width={130} lineHeight={20} barHeight={13} style={{ marginBottom: 4 }} />
              <SkeletonLine width={90} lineHeight={20} barHeight={14} />
              <SkeletonLine width={40} lineHeight={16} barHeight={10} style={{ marginTop: 2 }} />
            </View>
          </View>

          {/* Make payment */}
          <View className="pt-4" style={RULE_TOP}>
            <SkeletonLine width={110} lineHeight={20} barHeight={14} style={{ marginBottom: 12 }} />
            <View className="gap-2">
              <View style={{ height: 48, borderRadius: 12, backgroundColor: palette.plateHi }} />
              <View className="flex-row items-center gap-2">
                <View style={{ flex: 1, height: 48, borderRadius: 12, backgroundColor: palette.plateHi }} />
                <View style={{ width: 96, height: 48, borderRadius: 16, backgroundColor: palette.plateHi }} />
              </View>
            </View>
          </View>
        </SkeletonPlate>
      </View>
    </View>
  );
}
