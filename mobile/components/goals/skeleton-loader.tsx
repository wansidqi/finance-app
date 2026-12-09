import { SKELETON_RULE, SkeletonLine, SkeletonPlate } from "@/components/silver/skeleton";
import { palette } from "@/constants/palette";
import { Text, View } from "react-native";

// Skeleton for the Goals screen, mirroring the loaded layout:
//   hero card (label, 54pt figure, "of RM... · n active goals" line)
//   "Your goals" heading + its static 3-line description (real text, it never changes)
//   one plate of goal rows: 40px icon tile, name/percent, 8px bar, amount line
// Omitted (data-conditional): the hero's ember shortfall line, a row's shortfall
// line, the "Completed" section, and the empty-state plate.

const ROWS = 3;

function GoalRowSkeleton({ index, last }: { index: number; last: boolean }) {
  // Matches renderList: first row only pads below, middle rows pad both ways, last row has no bottom pad.
  const padding = index === 0 ? { paddingBottom: 14 } : last ? { paddingTop: 14 } : { paddingVertical: 14 };
  return (
    <View style={[padding, last ? null : SKELETON_RULE]}>
      <View className="flex-row items-center gap-3">
        <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: palette.ground }} />
        <View className="flex-1">
          <View className="flex-row items-center justify-between gap-3">
            <SkeletonLine width="55%" lineHeight={20} barHeight={14} />
            <SkeletonLine width={32} lineHeight={20} barHeight={13} />
          </View>
          <View style={{ marginTop: 8, height: 8, borderRadius: 4, backgroundColor: palette.ground }} />
          <SkeletonLine width="70%" lineHeight={18} barHeight={11} style={{ marginTop: 6 }} />
        </View>
      </View>
    </View>
  );
}

export function GoalsSkeletonLoader() {
  return (
    <View>
      {/* HeroCard: radius 28, padding 22, gradient with a gold hairline */}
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
        <SkeletonLine width={150} lineHeight={20} barHeight={14} />
        <SkeletonLine width={200} lineHeight={60} barHeight={44} radius={10} style={{ marginTop: 4 }} />
        <SkeletonLine width="65%" lineHeight={20} barHeight={13} style={{ marginTop: 4 }} />
      </View>

      <Text className="mt-7 font-sans-semibold text-[17px] leading-6 text-ink-bright">Your goals</Text>
      <Text className="mb-3 mt-1 font-sans text-[13px] leading-[18px] text-ink-soft">
        Progress follows your real account balances. Listed by priority: when an account runs short, goals lower in
        this list lose their backing first.
      </Text>

      <SkeletonPlate>
        {Array.from({ length: ROWS }, (_, i) => (
          <GoalRowSkeleton key={i} index={i} last={i === ROWS - 1} />
        ))}
      </SkeletonPlate>
    </View>
  );
}
