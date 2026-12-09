import { SkeletonLine } from "@/components/silver/skeleton";
import { PERIOD_KINDS } from "@/components/transactions/period";
import { palette } from "@/constants/palette";
import { ReactNode } from "react";
import { View } from "react-native";

// Skeleton for the Transactions screen (tab and Activity), mirroring the loaded layout.
// Two pieces, because the loaded screen pins the period bar above the ScrollView:
//   TransactionsPeriodSkeleton (inside the pinned wrapper): Week/Month/Year/All pill (50),
//     then a 44px row: step button, title (24) + subtitle (18), step button.
//   TransactionsSkeletonLoader (inside the ScrollView, which keeps its own padding):
//     FlowSummary hero (mt-2): "Net flow", 54pt figure, 6px split bar, Came in | Went out
//     ListSwitch (mt-7, mb-2): underlined Transactions / Repeating tabs with count pills
//     day groups: heading (pt-1 first, pt-6 after; pb-2.5) + one plate of 68px rows.
// Omitted because they depend on data: DueRepeats (renders nothing unless repeats are due),
// the "Show more" button, per-row note line, and the empty / intro plates.

const ROW_H = 68; // min-h-[68px]: py-3.5 + 20 title + 2 gap + 18 subtitle
const SELECTED_KIND = 1; // the screen opens on Month

function SkeletonHero({ children }: { children: ReactNode }) {
  // HeroCard: radius 28, padding 22, drawn border overlay (no layout space), so take 1px off the padding.
  return (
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
      {children}
    </View>
  );
}

function TotalSkeleton({ labelWidth, amountWidth }: { labelWidth: number; amountWidth: number }) {
  return (
    <View className="flex-1">
      <View className="flex-row items-center gap-2">
        <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: palette.plateHi }} />
        <SkeletonLine width={labelWidth} lineHeight={18} barHeight={10} />
      </View>
      <SkeletonLine width={amountWidth} lineHeight={24} barHeight={16} style={{ marginTop: 4 }} />
    </View>
  );
}

function TabSkeleton({ labelWidth, selected }: { labelWidth: number; selected: boolean }) {
  return (
    <View
      className="min-h-[44px] flex-row items-center gap-2"
      style={{
        marginBottom: -1,
        borderBottomWidth: 2,
        borderBottomColor: selected ? palette.verdigrisLt : "transparent",
      }}
    >
      <SkeletonLine width={labelWidth} lineHeight={20} barHeight={13} />
      <View
        className="items-center justify-center rounded-full"
        style={{ minWidth: 22, height: 20, backgroundColor: selected ? palette.verdigrisDeep : palette.plate }}
      >
        <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: palette.plateHi }} />
      </View>
    </View>
  );
}

function RowSkeleton({ last, titleWidth, subtitleWidth }: { last: boolean; titleWidth: number; subtitleWidth: number }) {
  return (
    <View
      className="flex-row items-center gap-3.5 px-4 py-3.5"
      style={[{ minHeight: ROW_H }, last ? null : { borderBottomWidth: 1, borderBottomColor: palette.hairlineSoft }]}
    >
      <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: palette.plateHi }} />
      <View className="flex-1 gap-0.5">
        <SkeletonLine width={titleWidth} lineHeight={20} barHeight={14} />
        <SkeletonLine width={subtitleWidth} lineHeight={18} barHeight={11} />
      </View>
      <SkeletonLine width={64} lineHeight={20} barHeight={14} />
    </View>
  );
}

function GroupSkeleton({
  first,
  labelWidth,
  rows,
}: {
  first: boolean;
  labelWidth: number;
  rows: { title: number; subtitle: number }[];
}) {
  return (
    <>
      {/* GroupHeading (day style): px-1 pb-2.5, pt-1 for the first group else pt-6 */}
      <View className={`flex-row items-center justify-between px-1 pb-2.5 ${first ? "pt-1" : "pt-6"}`}>
        <SkeletonLine width={labelWidth} lineHeight={20} barHeight={12} />
        <SkeletonLine width={56} lineHeight={20} barHeight={12} />
      </View>
      {/* Plate padded={false} radius 16: rows edge to edge, border drawn as an overlay */}
      <View style={{ borderRadius: 16, backgroundColor: palette.plate, overflow: "hidden" }}>
        {rows.map((r, i) => (
          <RowSkeleton key={i} last={i === rows.length - 1} titleWidth={r.title} subtitleWidth={r.subtitle} />
        ))}
        <View
          pointerEvents="none"
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            borderRadius: 16,
            borderWidth: 1,
            borderColor: palette.hairlineSoft,
          }}
        />
      </View>
    </>
  );
}

/** Stands in for the pinned PeriodBar. Render it in the same padded wrapper the real bar uses. */
export function TransactionsPeriodSkeleton() {
  return (
    <View>
      <View
        className="flex-row rounded-full p-1"
        style={{ borderWidth: 1, borderColor: palette.hairlineSoft, backgroundColor: palette.plate }}
      >
        {PERIOD_KINDS.map(({ key }, i) => (
          <View
            key={key}
            className="min-h-[40px] flex-1 items-center justify-center rounded-full"
            style={i === SELECTED_KIND ? { backgroundColor: palette.verdigrisDeep } : undefined}
          >
            <SkeletonLine width={36} lineHeight={20} barHeight={13} />
          </View>
        ))}
      </View>
      <View className="mt-3 flex-row items-center">
        <View className="h-11 w-11" />
        <View className="flex-1 items-center">
          <SkeletonLine width={132} lineHeight={24} barHeight={16} />
          <SkeletonLine width={84} lineHeight={18} barHeight={11} />
        </View>
        <View className="h-11 w-11" />
      </View>
    </View>
  );
}

/** Stands in for the scroll body (flow summary, list switch, grouped rows). Render it inside the ScrollView. */
export function TransactionsSkeletonLoader() {
  return (
    <View>
      <View className="mt-2">
        <SkeletonHero>
          <SkeletonLine width={72} lineHeight={20} barHeight={14} />
          <SkeletonLine width={190} lineHeight={60} barHeight={44} radius={10} style={{ marginTop: 4 }} />
          <View className="mt-5 flex-row overflow-hidden rounded-full" style={{ height: 6, gap: 2 }}>
            <View style={{ flex: 0.6, backgroundColor: palette.plateHi }} />
            <View style={{ flex: 0.4, backgroundColor: palette.plateHi }} />
          </View>
          <View className="mt-4 flex-row">
            <TotalSkeleton labelWidth={56} amountWidth={96} />
            <View className="mx-4 w-px self-stretch" style={{ backgroundColor: palette.hairlineSoft }} />
            <TotalSkeleton labelWidth={64} amountWidth={88} />
          </View>
        </SkeletonHero>
      </View>

      <View
        className="mb-2 mt-7 flex-row gap-7"
        style={{ borderBottomWidth: 1, borderBottomColor: palette.hairlineSoft }}
      >
        <TabSkeleton labelWidth={92} selected />
        <TabSkeleton labelWidth={68} selected={false} />
      </View>

      <GroupSkeleton
        first
        labelWidth={84}
        rows={[
          { title: 140, subtitle: 104 },
          { title: 112, subtitle: 120 },
          { title: 156, subtitle: 90 },
        ]}
      />
      <GroupSkeleton
        first={false}
        labelWidth={76}
        rows={[
          { title: 128, subtitle: 110 },
          { title: 100, subtitle: 96 },
        ]}
      />
    </View>
  );
}
