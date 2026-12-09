import { SKELETON_RULE, SkeletonLine, SkeletonPlate } from "@/components/silver/skeleton";
import { palette } from "@/constants/palette";
import { TAX_RELIEF_CATEGORIES } from "@/interface/tax-relief";
import { View } from "react-native";

// Skeleton for the data-dependent parts of the Tax relief screen, mirroring the loaded layout:
//   "hero": HeroCard (label, 54pt figure, "of RM x across all categories" line)
//   "categories": one plate of category rows (one per relief category). Each is a
//     MeasureRow (name/amount, cap/remaining, 10px bar) inside py-1 and a hairline.
// The year selector, export button, LHDN check, and the "Relief categories" heading and
// caption are static, so the screen keeps rendering them for real.
// Omitted (data-conditional): the "Over cap" line under a row, and the LHDN error/diff rows.

function HeroSkeleton() {
  return (
    // HeroCard: radius 28, padding 22, teal gradient with a gold hairline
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
      <SkeletonLine width={96} lineHeight={20} barHeight={14} />
      <SkeletonLine width={200} lineHeight={60} barHeight={44} radius={10} style={{ marginTop: 4 }} />
      <SkeletonLine width="70%" lineHeight={20} barHeight={13} style={{ marginTop: 12 }} />
    </View>
  );
}

function CategoryRowSkeleton({ last }: { last: boolean }) {
  return (
    <View className="py-1" style={last ? undefined : SKELETON_RULE}>
      <View className="py-2">
        <View className="flex-row items-center justify-between gap-3">
          <SkeletonLine width={170} lineHeight={20} barHeight={14} />
          <SkeletonLine width={84} lineHeight={20} barHeight={13} />
        </View>
        <View className="mb-2 mt-0.5 flex-row items-center justify-between gap-3">
          <SkeletonLine width={92} lineHeight={16} barHeight={10} />
          <SkeletonLine width={72} lineHeight={16} barHeight={10} />
        </View>
        <View style={{ height: 10, borderRadius: 5, backgroundColor: palette.plateHi }} />
      </View>
    </View>
  );
}

function CategoriesSkeleton() {
  return (
    <SkeletonPlate>
      {TAX_RELIEF_CATEGORIES.map((key, i) => (
        <CategoryRowSkeleton key={key} last={i === TAX_RELIEF_CATEGORIES.length - 1} />
      ))}
    </SkeletonPlate>
  );
}

export function TaxReliefSkeletonLoader({ part }: { part: "hero" | "categories" }) {
  return part === "hero" ? <HeroSkeleton /> : <CategoriesSkeleton />;
}
