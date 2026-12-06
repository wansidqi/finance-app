import { HeroCard } from "@/components/silver/hero-card";
import { IconButton } from "@/components/silver/icon-button";
import { Plate } from "@/components/silver/plate";
import { DOCK_CLEARANCE, ScreenFrame } from "@/components/silver/screen-frame";
import { Seal } from "@/components/silver/seal";
import { VerdictFigure } from "@/components/silver/verdict-figure";
import { CONTENT_INSET, palette } from "@/constants/palette";
import { useFormatRM } from "@/hooks/use-format-rm";
import { AssetCategory } from "@/interface/asset";
import { ZakatTrackerDto } from "@/interface/zakat";
import { useGetAssets } from "@/services/asset";
import { useGetLiabilities } from "@/services/liability";
import { useGetZakatCategories } from "@/services/zakat";
import { useMemo } from "react";
import { ActivityIndicator, ScrollView, Text, View } from "react-native";

const CATEGORY_ORDER: AssetCategory[] = ["CASH", "GOLD", "CRYPTO", "STOCK"];

const CATEGORY_LABEL: Record<string, string> = {
  CASH: "Cash",
  GOLD: "Gold",
  CRYPTO: "Crypto",
  STOCK: "Stocks",
};
const labelOf = (c: string) => CATEGORY_LABEL[c] ?? c;

function formatDate(iso: string | null | undefined, short = false): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString(
    "en-GB",
    short ? { day: "numeric", month: "short" } : { day: "numeric", month: "short", year: "numeric" },
  );
}

const isDue = (z: ZakatTrackerDto) => z.haul_status === "DUE" || z.haul_status === "OVERDUE";

export default function DashboardScreen() {
  const { formatRM, hideAmounts, setHideAmounts } = useFormatRM();
  const { data: assets, isLoading: assetsLoading } = useGetAssets();
  const { data: liabilities, isLoading: liabilitiesLoading } = useGetLiabilities();
  const { data: zakatCategories, isLoading: zakatLoading } = useGetZakatCategories();

  const isLoading = assetsLoading || liabilitiesLoading || zakatLoading;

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

  // Only categories whose haul year has completed (DUE/OVERDUE): the amount
  // genuinely owed right now.
  const dueCats = (zakatCategories ?? []).filter(isDue);
  const totalZakatDue = dueCats.reduce((sum, z) => sum + z.zakat_due, 0);
  const dueBase = dueCats.reduce((sum, z) => sum + z.value, 0);
  const earliestDue = (list: ZakatTrackerDto[]) =>
    list
      .map((z) => z.next_due_date)
      .filter((d): d is string => !!d)
      .sort()[0] ?? null;

  const rawNisab = zakatCategories?.[0]?.nisab ?? null;
  const nisab = rawNisab != null && rawNisab > 0 ? rawNisab : null;
  // A category that has become due moves to the top, in place, and keeps its seal.
  const rows = (zakatCategories ?? [])
    .filter((z) => z.value > 0)
    .sort((a, b) => Number(isDue(b)) - Number(isDue(a)) || b.value - a.value);
  const pendingReached = rows.filter((z) => z.nisab_reached && z.haul_status === "PENDING");

  // Verdict sentence: what the figure is made of, or why it is zero. Never
  // claims "not reached" when nisab itself is unavailable.
  let basis: string;
  if (dueCats.length > 0) {
    const date = formatDate(earliestDue(dueCats));
    const hijri = dueCats.find((z) => z.next_due_date_hijri)?.next_due_date_hijri;
    basis = `${dueCats.map((z) => labelOf(z.category)).join(" and ")}, haul complete. 2.5% of ${formatRM(
      dueBase,
      { decimals: true },
    )}${date ? `, due ${date}` : ""}${hijri ? ` (${hijri})` : ""}.`;
  } else if (nisab == null && rows.length > 0) {
    basis = "Nisab is unavailable for your state right now.";
  } else if (pendingReached.length > 0) {
    const date = formatDate(earliestDue(pendingReached));
    basis = `Nothing due yet. ${pendingReached.map((z) => labelOf(z.category)).join(" and ")} ${
      pendingReached.length > 1 ? "are" : "is"
    } in the haul year${date ? `, due ${date}` : ""}.`;
  } else {
    basis = "Nothing due. No category is at nisab yet.";
  }
  const dueUnknown = dueCats.length === 0 && nisab == null && rows.length > 0;
  const sealDate = formatDate(earliestDue(dueCats), true);
  const sealLabel = dueCats.some((z) => z.haul_status === "OVERDUE")
    ? "Overdue"
    : `Due${sealDate ? ` ${sealDate}` : ""}`;

  if (isLoading) {
    return (
      <View className="flex-1 items-center justify-center bg-ground">
        <ActivityIndicator color={palette.verdigrisLt} />
      </View>
    );
  }

  return (
    <ScreenFrame
      title="Zakat Tracker"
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
        {/* Headline: what is due, and when. */}
        <HeroCard>
          <Text className="font-sans-medium text-[14px] leading-5 text-ink">Zakat due now</Text>
          <View className="mt-1">
            <VerdictFigure amount={dueUnknown ? "RM—" : formatRM(totalZakatDue, { decimals: true })} />
          </View>
          <View className="mt-3 gap-3">
            {dueCats.length > 0 && <Seal label={sealLabel} />}
            <Text className="font-sans text-[14px] leading-5 text-ink">{basis}</Text>
          </View>
        </HeroCard>

        {/* Net worth: assets and debt side by side. */}
        <Plate className="mt-7">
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
