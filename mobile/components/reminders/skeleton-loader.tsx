import { SKELETON_RULE, SkeletonLine, SkeletonPlate } from "@/components/silver/skeleton";
import { View } from "react-native";

// Skeleton for the Reminders screen. The screen keeps its real header, the
// "Next due" label, the "Your reminders" heading and the tabs while loading, so
// only the data-driven parts are drawn here, one `part` each:
//   hero   - body under "Next due": name (28 line) + date/count line (20 line),
//            inside HeroCard's mt-2 gap-3. (The urgent Seal is data-conditional: omitted.)
//   timing - NotificationTimingCard: title row (44 tall, for the Edit button) with
//            hairline, then the 20 line summary at mt-3.
//   list   - one plate of ReminderListItem rows. (The optional note line and the
//            empty state are data-conditional: omitted.)

type Part = "hero" | "timing" | "list";

function HeroBody() {
  return (
    <View className="mt-2 gap-3">
      <SkeletonLine width="60%" lineHeight={28} barHeight={20} />
      <SkeletonLine width="75%" lineHeight={20} barHeight={13} />
    </View>
  );
}

function TimingCard() {
  return (
    <SkeletonPlate>
      <View className="min-h-11 flex-row items-center justify-between pb-3" style={SKELETON_RULE}>
        <SkeletonLine width={150} lineHeight={24} barHeight={16} />
        <SkeletonLine width={28} lineHeight={20} barHeight={13} />
      </View>
      <SkeletonLine width="80%" lineHeight={20} barHeight={13} style={{ marginTop: 12 }} />
    </SkeletonPlate>
  );
}

function ReminderRow({ index, isLast }: { index: number; isLast: boolean }) {
  return (
    <View
      className={`${index === 0 ? "pb-[14px]" : "py-[14px]"} ${isLast ? "pb-0" : ""}`}
      style={isLast ? undefined : SKELETON_RULE}
    >
      <View className="flex-row items-start justify-between gap-3">
        <SkeletonLine width={150} lineHeight={20} barHeight={14} />
        <SkeletonLine width={44} lineHeight={20} barHeight={13} />
      </View>
      <SkeletonLine width={210} lineHeight={20} barHeight={13} style={{ marginTop: 4 }} />
      <View className="mt-1 min-h-11 flex-row items-center gap-6">
        <SkeletonLine width={44} lineHeight={20} barHeight={13} />
        <SkeletonLine width={56} lineHeight={20} barHeight={13} />
      </View>
    </View>
  );
}

function List({ rows = 3 }: { rows?: number }) {
  return (
    <SkeletonPlate>
      {Array.from({ length: rows }, (_, i) => (
        <ReminderRow key={i} index={i} isLast={i === rows - 1} />
      ))}
    </SkeletonPlate>
  );
}

export function RemindersSkeletonLoader({ part }: { part: Part }) {
  if (part === "hero") return <HeroBody />;
  if (part === "timing") return <TimingCard />;
  return <List />;
}
