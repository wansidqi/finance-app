import { SKELETON_RULE, SkeletonLine, SkeletonPlate } from "@/components/silver/skeleton";
import { palette } from "@/constants/palette";
import { ReactNode } from "react";
import { View } from "react-native";

// Skeleton for the account details screen (app/asset/[id].tsx), mirroring the loaded layout:
//   hero card (name, figure, value-over-time header + range tabs + plot + date labels)
//   Set total button
//   "About this account" (heading, name, created / updated)
//   "Allocations" (heading + Add, two lines)
//   "Zakat" (heading + link, one category block, nisab source)
//   "Transactions" (heading + count + "+", month line, three rows, "View all" footer)
// Left out because they depend on data: profit line, category split, "belongs to others",
// Move money button, platform / note lines, allocation quantity line, "left out" zakat notes,
// the "Linked" section.

const PLATE_HI = palette.plateHi;

function Heading({ width, right }: { width: number; right?: ReactNode }) {
  return (
    <View className="mb-3 flex-row items-center justify-between" style={{ minHeight: right ? 44 : undefined }}>
      <SkeletonLine width={width} lineHeight={24} barHeight={16} />
      {right}
    </View>
  );
}

/** Light bar on the hero (the real text there is white on teal). */
function HeroBar({ width, lineHeight, barHeight }: { width: number; lineHeight: number; barHeight: number }) {
  return <SkeletonLine width={width} lineHeight={lineHeight} barHeight={barHeight} />;
}

function HeroSkeleton() {
  return (
    <SkeletonPlate radius={28} paddingHorizontal={22} paddingVertical={22}>
      <HeroBar width={140} lineHeight={20} barHeight={13} />
      <View className="mt-1" style={{ height: 60, justifyContent: "center" }}>
        <View style={{ width: 200, height: 44, borderRadius: 10, backgroundColor: PLATE_HI }} />
      </View>

      {/* AccountTrend: header row (min 32 tall), plot 72, date labels */}
      <View className="mt-5">
        <View className="flex-row items-center justify-between" style={{ minHeight: 32 }}>
          <HeroBar width={150} lineHeight={20} barHeight={13} />
          <View className="flex-row items-center gap-3">
            <View style={{ width: 24, height: 10, borderRadius: 5, backgroundColor: PLATE_HI }} />
            <View style={{ width: 20, height: 10, borderRadius: 5, backgroundColor: PLATE_HI }} />
            <View style={{ width: 16, height: 10, borderRadius: 5, backgroundColor: PLATE_HI }} />
          </View>
        </View>
        <View className="mt-1">
          <View style={{ height: 72, justifyContent: "flex-end" }}>
            <View style={{ height: 1, backgroundColor: palette.hairlineSoft }} />
          </View>
          <View className="mt-1 flex-row justify-between">
            <SkeletonLine width={36} lineHeight={16} barHeight={9} />
            <SkeletonLine width={32} lineHeight={16} barHeight={9} />
          </View>
        </View>
      </View>
    </SkeletonPlate>
  );
}

function ActionSkeleton() {
  return (
    <View className="mb-9 mt-6 flex-row gap-3">
      <View
        className="flex-1 flex-row items-center justify-center gap-2"
        style={{
          minHeight: 52,
          borderRadius: 16,
          borderWidth: 1,
          borderColor: palette.hairline,
          backgroundColor: palette.plate,
          paddingHorizontal: 16,
        }}
      >
        <View style={{ width: 20, height: 20, borderRadius: 10, backgroundColor: PLATE_HI }} />
        <SkeletonLine width={72} lineHeight={20} barHeight={13} />
      </View>
    </View>
  );
}

function InfoSkeleton() {
  return (
    <View className="mb-9">
      <Heading width={170} />
      <SkeletonPlate>
        <View className="py-1">
          <SkeletonLine width={150} lineHeight={20} barHeight={13} />
          <View className="mt-3 flex-row pt-3" style={{ borderTopWidth: 1, borderTopColor: palette.hairlineSoft }}>
            <View className="flex-1">
              <SkeletonLine width={44} lineHeight={16} barHeight={10} />
              <SkeletonLine width={84} lineHeight={18} barHeight={12} style={{ marginTop: 2 }} />
            </View>
            <View style={{ width: 1, backgroundColor: palette.hairlineSoft, marginVertical: 2 }} />
            <View className="flex-1 pl-4">
              <SkeletonLine width={52} lineHeight={16} barHeight={10} />
              <SkeletonLine width={84} lineHeight={18} barHeight={12} style={{ marginTop: 2 }} />
            </View>
          </View>
        </View>
      </SkeletonPlate>
    </View>
  );
}

function AllocationRowSkeleton({ first }: { first: boolean }) {
  return (
    <View
      className="flex-row items-center gap-3 py-2.5"
      style={[{ minHeight: 56 }, first ? null : { borderTopWidth: 1, borderTopColor: palette.hairlineSoft }]}
    >
      <View className="flex-1">
        <SkeletonLine width={130} lineHeight={20} barHeight={13} />
        {/* category tag: rounded pill, 20 tall + 1px border */}
        <View
          className="mt-1 flex-row"
          style={{ height: 22 }}
        >
          <View
            style={{ width: 76, height: 22, borderRadius: 11, borderWidth: 1, borderColor: palette.hairline }}
          />
        </View>
      </View>
      <SkeletonLine width={76} lineHeight={20} barHeight={13} />
      <View style={{ width: 16, height: 16, borderRadius: 8, backgroundColor: PLATE_HI }} />
    </View>
  );
}

function AllocationsSkeleton() {
  return (
    <View className="mb-9">
      <Heading width={110} right={<SkeletonLine width={28} lineHeight={20} barHeight={13} />} />
      <SkeletonPlate>
        <AllocationRowSkeleton first />
        <AllocationRowSkeleton first={false} />
      </SkeletonPlate>
    </View>
  );
}

function ZakatSkeleton() {
  return (
    <View className="mb-9">
      <Heading
        width={64}
        right={
          <View className="flex-row items-center gap-1">
            <SkeletonLine width={64} lineHeight={20} barHeight={13} />
            <View style={{ width: 16, height: 16, borderRadius: 8, backgroundColor: PLATE_HI }} />
          </View>
        }
      />
      <SkeletonPlate>
        {/* One category block (first: no top padding, 16 below) */}
        <View style={{ paddingBottom: 16 }}>
          <View className="flex-row items-center justify-between">
            <View className="flex-row items-center gap-2">
              <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: PLATE_HI }} />
              <SkeletonLine width={90} lineHeight={20} barHeight={13} />
            </View>
            <SkeletonLine width={84} lineHeight={18} barHeight={12} />
          </View>
          <SkeletonLine width={150} lineHeight={28} barHeight={20} style={{ marginTop: 8 }} />
          <SkeletonLine width={90} lineHeight={16} barHeight={10} />
          <View className="mt-3">
            <View style={{ height: 8, borderRadius: 4, backgroundColor: PLATE_HI }} />
            <View className="mt-1.5 flex-row justify-between">
              <SkeletonLine width={110} lineHeight={16} barHeight={10} />
              <SkeletonLine width={80} lineHeight={16} barHeight={10} />
            </View>
          </View>
          <View className="mt-4 flex-row">
            <View className="flex-1 pr-3">
              <SkeletonLine width={110} lineHeight={16} barHeight={10} />
              <SkeletonLine width={80} lineHeight={20} barHeight={13} style={{ marginTop: 2 }} />
              <SkeletonLine width={90} lineHeight={16} barHeight={10} />
            </View>
            <View style={{ width: 1, backgroundColor: palette.hairlineSoft, marginVertical: 2 }} />
            <View className="flex-1 pl-4">
              <SkeletonLine width={96} lineHeight={16} barHeight={10} />
              <SkeletonLine width={96} lineHeight={20} barHeight={13} style={{ marginTop: 2 }} />
              <SkeletonLine width={110} lineHeight={16} barHeight={10} />
            </View>
          </View>
        </View>
        <SkeletonLine width={130} lineHeight={16} barHeight={10} style={{ marginTop: 8 }} />
      </SkeletonPlate>
    </View>
  );
}

function ActivityRowSkeleton({ last = false }: { last?: boolean }) {
  return (
    <View className="flex-row items-center py-2.5" style={[{ minHeight: 62 }, last ? null : SKELETON_RULE]}>
      <View className="flex-1 pr-4">
        <SkeletonLine width={150} lineHeight={20} barHeight={13} />
        <SkeletonLine width={110} lineHeight={20} barHeight={11} style={{ marginTop: 2 }} />
      </View>
      <SkeletonLine width={76} lineHeight={20} barHeight={13} />
    </View>
  );
}

function ActivitySkeleton() {
  return (
    <View className="mb-9">
      <View className="mt-5">
        {/* heading, count, round "+" button (44 hit area, pulled 5px out) */}
        <View className="mb-1 flex-row items-center justify-between">
          <View className="mr-3 flex-1">
            <SkeletonLine width={120} lineHeight={24} barHeight={16} />
          </View>
          <SkeletonLine width={92} lineHeight={20} barHeight={12} />
          <View className="ml-1 h-11 w-11 items-center justify-center" style={{ marginRight: -5 }}>
            <View
              style={{
                width: 34,
                height: 34,
                borderRadius: 17,
                backgroundColor: palette.plate,
                borderWidth: 1,
                borderColor: palette.hairline,
              }}
            />
          </View>
        </View>
        {/* "This month: in X · out Y" */}
        <SkeletonLine width={220} lineHeight={20} barHeight={12} style={{ marginTop: -4, marginBottom: 8 }} />
        <SkeletonPlate>
          <ActivityRowSkeleton />
          <ActivityRowSkeleton />
          <ActivityRowSkeleton last />
          <View
            className="mt-2 items-center justify-center"
            style={{ minHeight: 44, borderTopWidth: 1, borderTopColor: palette.hairlineSoft }}
          >
            <SkeletonLine width={170} lineHeight={20} barHeight={12} />
          </View>
        </SkeletonPlate>
      </View>
    </View>
  );
}

export function AssetDetailSkeletonLoader() {
  return (
    <View>
      <HeroSkeleton />
      <ActionSkeleton />
      <InfoSkeleton />
      <AllocationsSkeleton />
      <ZakatSkeleton />
      <ActivitySkeleton />
    </View>
  );
}
