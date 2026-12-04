import { palette } from "@/constants/palette";
import { View } from "react-native";

// Skeleton for the Liabilities screen, mirroring its layout: a hero-card
// block, a section heading, then one grouped card of rows (label + bar).
export function LiabilityCardSkeleton({ last = false }: { last?: boolean }) {
  return (
    <View
      className="py-3.5"
      style={last ? undefined : { borderBottomWidth: 1, borderBottomColor: palette.hairlineSoft }}
    >
      <View className="h-4 w-40 rounded-md bg-plate-hi" />
      <View className="mt-3 h-2.5 w-3/4 rounded-full bg-plate-hi" />
    </View>
  );
}

// Hero block + heading + grouped card of liability rows.
export function LiabilitySkeletonLoader() {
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
        <View className="mt-4 h-3.5 w-2/3 rounded bg-plate-hi" />
      </View>

      <View className="mb-3 mt-7 h-5 w-28 rounded bg-plate-hi" />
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
        <LiabilityCardSkeleton />
        <LiabilityCardSkeleton />
        <LiabilityCardSkeleton last />
      </View>
    </View>
  );
}
