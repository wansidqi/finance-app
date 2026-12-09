import { SkeletonLine } from "@/components/silver/skeleton";
import { palette } from "@/constants/palette";
import { ReactNode } from "react";
import { StyleProp, View, ViewStyle } from "react-native";

// Skeleton for the Document vault, mirroring the loaded layout:
//   hero card (label, 54pt count, verdict line)          -> VaultHeroSkeleton
//   [real search field sits here]
//   "Your documents" heading + "Collapse all" link        -> VaultSkeletonLoader
//   folder plate (52px header + document rows), mb-3
//   "Unfiled" plate (52px header + document rows)
// Each document row is py-3.5 with a top hairline: name (20), mt-1, type/size
// line (20), mt-1, 44px action row. Omitted (data-conditional): the optional
// note line, the expiry seal/label, collapsed folders, the empty state and the
// "Matches" search variant.

export function VaultHeroSkeleton() {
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
      <SkeletonLine width={90} lineHeight={20} barHeight={14} />
      <SkeletonLine width={64} lineHeight={60} barHeight={44} radius={10} style={{ marginTop: 4 }} />
      <SkeletonLine width="60%" lineHeight={20} barHeight={13} style={{ marginTop: 12 }} />
    </View>
  );
}

function DocumentRowSkeleton({ nameWidth, metaWidth }: { nameWidth: number | `${number}%`; metaWidth: number }) {
  return (
    <View className="border-t px-[18px] py-3.5" style={{ borderTopColor: palette.hairlineSoft }}>
      <SkeletonLine width={nameWidth} lineHeight={20} barHeight={14} />
      <SkeletonLine width={metaWidth} lineHeight={20} barHeight={13} style={{ marginTop: 4 }} />
      <View className="mt-1 flex-row items-center gap-5" style={{ minHeight: 44 }}>
        <SkeletonLine width={48} lineHeight={20} barHeight={13} />
        <SkeletonLine width={64} lineHeight={20} barHeight={13} />
        <SkeletonLine width={28} lineHeight={20} barHeight={13} />
        <SkeletonLine width={40} lineHeight={20} barHeight={13} style={{ marginLeft: "auto" }} />
      </View>
    </View>
  );
}

// Plate with padded={false}: no padding, hairline drawn as an overlay (no layout space).
function FlatPlate({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[{ borderRadius: 20, backgroundColor: palette.plate, overflow: "hidden" }, style]}>
      {children}
      <View
        pointerEvents="none"
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          borderRadius: 20,
          borderWidth: 1,
          borderColor: palette.hairlineSoft,
        }}
      />
    </View>
  );
}

function GroupHeaderSkeleton({ titleWidth, countWidth, chevron }: { titleWidth: number; countWidth: number; chevron: boolean }) {
  return (
    <View className="min-h-[52px] flex-row items-center gap-2 px-[18px]">
      <SkeletonLine width={titleWidth} lineHeight={24} barHeight={16} />
      {chevron ? (
        <>
          <View className="flex-1">
            <SkeletonLine width={countWidth} lineHeight={16} barHeight={10} />
          </View>
          <View style={{ width: 16, height: 16, borderRadius: 8, backgroundColor: palette.plateHi }} />
        </>
      ) : null}
    </View>
  );
}

export function VaultSkeletonLoader() {
  return (
    <View className="mt-6">
      <View className="mb-3 flex-row items-center justify-between" style={{ minHeight: 44 }}>
        <SkeletonLine width={132} lineHeight={24} barHeight={16} />
        <SkeletonLine width={84} lineHeight={20} barHeight={13} />
      </View>

      <FlatPlate style={{ marginBottom: 12 }}>
        <GroupHeaderSkeleton titleWidth={96} countWidth={72} chevron />
        <DocumentRowSkeleton nameWidth={180} metaWidth={110} />
        <DocumentRowSkeleton nameWidth={140} metaWidth={130} />
      </FlatPlate>

      <FlatPlate>
        <GroupHeaderSkeleton titleWidth={64} countWidth={0} chevron={false} />
        <DocumentRowSkeleton nameWidth={160} metaWidth={100} />
      </FlatPlate>
    </View>
  );
}
