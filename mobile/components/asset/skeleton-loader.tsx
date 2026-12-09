import { SKELETON_RULE, SkeletonLine, SkeletonPlate } from "@/components/silver/skeleton";
import { CONTENT_INSET, palette } from "@/constants/palette";
import { useWindowDimensions, View } from "react-native";
import { CARD_H, STEP } from "./account-carousel";

// Skeleton for the Home (assets) screen, mirroring the loaded layout:
//   hero plate (heading + page dots, figure, Assets | Debt split)
//   "Accounts" heading with the card/list toggle
//   one account card + the stack's page dots
//   the account's activity (heading, three rows, "View all" footer)
// Heights are taken from the real elements (line heights, CARD_H, ROW_H).

const SHADOW_PAD = 12; // matches AccountCarousel
const HERO_BODY_H = 164; // tallest hero page (distribution: 12 bar + 8 + 4 rows of 36)
const ACTIVITY_ROW_H = 62; // ROW_H in account-activity

function HeroSkeleton() {
  return (
    <SkeletonPlate>
      <View className="mb-1 flex-row items-center justify-between" style={{ height: 20 }}>
        <SkeletonLine width={96} lineHeight={20} barHeight={14} />
        <View className="flex-row items-center gap-1.5">
          <View style={{ height: 6, width: 18, borderRadius: 3, backgroundColor: palette.plateHi }} />
          <View style={{ height: 6, width: 6, borderRadius: 3, backgroundColor: palette.plateHi }} />
          <View style={{ height: 6, width: 6, borderRadius: 3, backgroundColor: palette.plateHi }} />
        </View>
      </View>
      <View style={{ height: HERO_BODY_H, justifyContent: "center" }}>
        <SkeletonLine width={176} lineHeight={36} barHeight={28} radius={8} />
        <View className="mt-4 flex-row" style={{ borderTopWidth: 1, borderTopColor: palette.hairlineSoft }}>
          <View className="flex-1 pt-3">
            <SkeletonLine width={48} lineHeight={16} barHeight={10} />
            <SkeletonLine width={88} lineHeight={20} barHeight={13} style={{ marginTop: 2 }} />
          </View>
          <View style={{ width: 1, backgroundColor: palette.hairlineSoft, marginVertical: 8 }} />
          <View className="flex-1 pl-4 pt-3">
            <SkeletonLine width={40} lineHeight={16} barHeight={10} />
            <SkeletonLine width={80} lineHeight={20} barHeight={13} style={{ marginTop: 2 }} />
          </View>
        </View>
      </View>
    </SkeletonPlate>
  );
}

function AccountCardSkeleton({ width }: { width: number }) {
  return (
    <View
      style={{
        width,
        height: CARD_H,
        borderRadius: 20,
        backgroundColor: palette.plate,
        borderWidth: 1,
        borderColor: palette.hairlineSoft,
        paddingHorizontal: 17,
        paddingTop: 15,
        paddingBottom: 13,
        justifyContent: "space-between",
      }}
    >
      <View className="flex-row items-center">
        <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: palette.plateHi }} />
        <View className="ml-3 flex-1">
          <SkeletonLine width={140} lineHeight={24} barHeight={16} />
          <SkeletonLine width={90} lineHeight={20} barHeight={12} />
        </View>
      </View>
      <View className="my-2">
        <SkeletonLine width={176} lineHeight={36} barHeight={28} radius={8} />
        <SkeletonLine width={120} lineHeight={16} barHeight={10} style={{ marginTop: 6 }} />
      </View>
      <View className="flex-row pt-3">
        <View className="flex-1">
          <SkeletonLine width={64} lineHeight={16} barHeight={10} />
          <SkeletonLine width={88} lineHeight={20} barHeight={13} style={{ marginTop: 2 }} />
        </View>
        <View style={{ width: 1, backgroundColor: palette.hairlineSoft, marginVertical: 2 }} />
        <View className="flex-1 pl-4">
          <SkeletonLine width={72} lineHeight={16} barHeight={10} />
          <SkeletonLine width={80} lineHeight={20} barHeight={13} style={{ marginTop: 2 }} />
        </View>
      </View>
    </View>
  );
}

function ActivityRowSkeleton({ last = false }: { last?: boolean }) {
  return (
    <View
      className="flex-row items-center py-2.5"
      style={[{ minHeight: ACTIVITY_ROW_H }, last ? null : SKELETON_RULE]}
    >
      <View className="flex-1 pr-4">
        <SkeletonLine width={150} lineHeight={20} barHeight={13} />
        <SkeletonLine width={110} lineHeight={20} barHeight={11} style={{ marginTop: 2 }} />
      </View>
      <SkeletonLine width={76} lineHeight={20} barHeight={13} />
    </View>
  );
}

export function AssetSkeletonLoader() {
  const { width } = useWindowDimensions();
  const pageW = width - CONTENT_INSET * 2;
  const cardW = pageW - STEP * 2;

  return (
    <View>
      <HeroSkeleton />

      {/* "Accounts" heading + card/list toggle */}
      <View className="mb-2 mt-7 flex-row items-center justify-between" style={{ height: 30 }}>
        <SkeletonLine width={96} lineHeight={24} barHeight={16} />
        <View
          style={{ width: 86, height: 30, borderRadius: 15, borderWidth: 1, borderColor: palette.hairline }}
        />
      </View>

      {/* Card stack: one card, then the page dots */}
      <View style={{ height: CARD_H + SHADOW_PAD * 2, paddingTop: SHADOW_PAD }}>
        <AccountCardSkeleton width={cardW} />
      </View>
      <View className="mt-1 flex-row items-center justify-center gap-2" style={{ minHeight: 44 }}>
        <View style={{ height: 8, width: 26, borderRadius: 4, backgroundColor: palette.plateHi }} />
        <View style={{ height: 8, width: 8, borderRadius: 4, backgroundColor: palette.plateHi }} />
        <View style={{ height: 8, width: 8, borderRadius: 4, backgroundColor: palette.plateHi }} />
      </View>

      {/* Activity of the front account */}
      <View className="mt-5">
        <View className="mb-2 flex-row items-center justify-between">
          <SkeletonLine width={120} lineHeight={24} barHeight={16} />
          <SkeletonLine width={92} lineHeight={20} barHeight={12} />
        </View>
        <SkeletonPlate>
          <ActivityRowSkeleton />
          <ActivityRowSkeleton />
          <ActivityRowSkeleton last />
          <View
            className="mt-2 items-center justify-center"
            style={{ minHeight: 44, borderTopWidth: 1, borderTopColor: palette.hairlineSoft }}
          >
            <SkeletonLine width={150} lineHeight={20} barHeight={12} />
          </View>
        </SkeletonPlate>
      </View>
    </View>
  );
}
