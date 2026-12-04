import { palette } from "@/constants/palette";
import { View } from "react-native";

// Skeleton for the Assets screen, mirroring its layout: a hero-card block, a
// section heading, then one grouped card of rows split by hairlines. Static,
// so there is nothing looping to honour Reduce Motion for.
export function AssetCardSkeleton({ last = false }: { last?: boolean }) {
  return (
    <View
      className="flex-row items-center justify-between py-4"
      style={last ? undefined : { borderBottomWidth: 1, borderBottomColor: palette.hairlineSoft }}
    >
      <View className="gap-2">
        <View className="h-4 w-32 rounded bg-plate-hi" />
        <View className="h-3 w-20 rounded bg-plate-hi" />
      </View>
      <View className="h-5 w-24 rounded bg-plate-hi" />
    </View>
  );
}

// Hero block + heading + grouped card of asset rows.
export function AssetSkeletonLoader() {
  return (
    <View>
      <View
        className="bg-plate"
        style={{
          borderRadius: 28,
          paddingHorizontal: 22,
          paddingVertical: 22,
          borderWidth: 1,
          borderColor: palette.hairlineSoft,
        }}
      >
        <View className="h-3.5 w-24 rounded bg-plate-hi" />
        <View className="mt-3 h-10 w-48 rounded-lg bg-plate-hi" />
        <View className="mt-4 h-3.5 w-3/4 rounded bg-plate-hi" />
      </View>

      <View className="mb-3 mt-7 h-5 w-32 rounded bg-plate-hi" />
      <View
        className="bg-plate"
        style={{
          borderRadius: 20,
          paddingHorizontal: 18,
          paddingVertical: 4,
          borderWidth: 1,
          borderColor: palette.hairlineSoft,
        }}
      >
        <AssetCardSkeleton />
        <AssetCardSkeleton />
        <AssetCardSkeleton />
        <AssetCardSkeleton last />
      </View>
    </View>
  );
}
