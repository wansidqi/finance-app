import { IconButton } from "@/components/silver/icon-button";
import { Plate } from "@/components/silver/plate";
import { DOCK_CLEARANCE, ScreenFrame } from "@/components/silver/screen-frame";
import { VerdictFigure } from "@/components/silver/verdict-figure";
import { CONTENT_INSET, palette } from "@/constants/palette";
import { useFormatRM } from "@/hooks/use-format-rm";
import { AssetCategory } from "@/interface/asset";
import { useGetAssets } from "@/services/asset";
import { useGetLiabilities } from "@/services/liability";
import { useMemo } from "react";
import { ActivityIndicator, ScrollView, Text, View } from "react-native";

const CATEGORY_ORDER: AssetCategory[] = ["CASH", "GOLD", "CRYPTO", "STOCK"];

export default function DashboardScreen() {
  const { formatRM, hideAmounts, setHideAmounts } = useFormatRM();
  const { data: assets, isLoading: assetsLoading } = useGetAssets();
  const { data: liabilities, isLoading: liabilitiesLoading } = useGetLiabilities();

  const isLoading = assetsLoading || liabilitiesLoading;

  // Totals by category, counting only assets still marked "include in total":
  // assets held for someone else (toggled off) are excluded from net worth,
  // not just from zakat.
  const categoryTotals = useMemo(() => {
    const totals: Record<AssetCategory, number> = { CASH: 0, GOLD: 0, CRYPTO: 0, STOCK: 0 };
    for (const a of assets ?? []) {
      if (!a.is_calculate) continue;
      totals[a.category] = (totals[a.category] ?? 0) + (a.price ?? 0);
    }
    return totals;
  }, [assets]);

  const excludedTotal = useMemo(
    () => (assets ?? []).reduce((sum, a) => sum + (!a.is_calculate ? (a.price ?? 0) : 0), 0),
    [assets],
  );

  const totalAssets = CATEGORY_ORDER.reduce((sum, c) => sum + categoryTotals[c], 0);
  const totalLiabilities = (liabilities ?? []).reduce((sum, l) => sum + (l.total_balance ?? 0), 0);
  const netWorth = totalAssets - totalLiabilities;

  if (isLoading) {
    return (
      <View className="flex-1 items-center justify-center bg-ground">
        <ActivityIndicator color={palette.verdigrisLt} />
      </View>
    );
  }

  return (
    <ScreenFrame
      title="Home"
      right={
        <>
          <IconButton
            icon={hideAmounts ? "eye-off-outline" : "eye-outline"}
            label={hideAmounts ? "Show amounts" : "Hide amounts"}
            onPress={() => setHideAmounts(!hideAmounts)}
          />
        </>
      }
    >
      <ScrollView
        contentContainerStyle={{ paddingHorizontal: CONTENT_INSET, paddingTop: 8, paddingBottom: DOCK_CLEARANCE }}
        showsVerticalScrollIndicator={false}
      >
        {/* Net worth: assets and debt side by side. */}
        <Plate>
          <Text className="font-sans-medium text-[14px] leading-5 text-ink-soft">Net worth</Text>
          <View className="mt-1">
            <VerdictFigure amount={formatRM(netWorth, { decimals: true })} size={32} />
          </View>
          <View className="mt-4 flex-row" style={{ borderTopWidth: 1, borderTopColor: palette.hairlineSoft }}>
            <View className="flex-1 pt-3">
              <Text className="font-sans text-[12px] leading-4 text-ink-soft">Assets</Text>
              <Text className="mt-0.5 font-sans-semibold text-[15px] leading-5 text-ink" style={{ fontVariant: ["tabular-nums"] }}>
                {formatRM(totalAssets, { decimals: true })}
              </Text>
            </View>
            <View style={{ width: 1, backgroundColor: palette.hairlineSoft, marginVertical: 8 }} />
            <View className="flex-1 pl-4 pt-3">
              <Text className="font-sans text-[12px] leading-4 text-ink-soft">Debt</Text>
              <Text className="mt-0.5 font-sans-semibold text-[15px] leading-5 text-ink" style={{ fontVariant: ["tabular-nums"] }}>
                {formatRM(totalLiabilities, { decimals: true })}
              </Text>
            </View>
          </View>
          {excludedTotal > 0 && (
            <Text className="mt-3 font-sans text-[12px] leading-4 text-ink-faint" style={{ fontVariant: ["tabular-nums"] }}>
              {formatRM(excludedTotal, { decimals: true })} held for others is not counted.
            </Text>
          )}
        </Plate>
      </ScrollView>
    </ScreenFrame>
  );
}
