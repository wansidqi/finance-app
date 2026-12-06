import { HeroCard } from "@/components/silver/hero-card";
import { IconButton } from "@/components/silver/icon-button";
import { MeasureList, MeasureRow } from "@/components/silver/measure";
import { Plate } from "@/components/silver/plate";
import { DOCK_CLEARANCE, ScreenFrame } from "@/components/silver/screen-frame";
import { Seal } from "@/components/silver/seal";
import { SilverButton } from "@/components/silver/silver-button";
import { VerdictFigure } from "@/components/silver/verdict-figure";
import { NisabSourceBanner } from "@/components/zakat/nisab-source-banner";
import { StateNisabListModal } from "@/components/zakat/state-nisab-list-modal";
import { duration, PRESSED_OPACITY } from "@/constants/motion";
import { CONTENT_INSET, palette } from "@/constants/palette";
import { useFormatRM } from "@/hooks/use-format-rm";
import { AssetCategory } from "@/interface/asset";
import { ZakatTrackerDto } from "@/interface/zakat";
import { useGetAssets } from "@/services/asset";
import { useGetLiabilities } from "@/services/liability";
import {
  useDetectLocation,
  useGetAllStateNisabRates,
  useGetDetectedLocation,
} from "@/services/state-location";
import { useGetReliefSummary } from "@/services/tax-relief";
import { useGetZakatCategories } from "@/services/zakat";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useMemo, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, Text, View } from "react-native";
import Animated, { FadeIn, LinearTransition, useReducedMotion } from "react-native-reanimated";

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

const titleCase = (k: string) =>
  k
    .replace(/[_-]+/g, " ")
    .replace(/w/g, (c) => c.toUpperCase());

const isDue = (z: ZakatTrackerDto) => z.haul_status === "DUE" || z.haul_status === "OVERDUE";

export default function DashboardScreen() {
  const router = useRouter();
  const reduced = useReducedMotion();
  const { formatRM, hideAmounts, setHideAmounts } = useFormatRM();
  const { data: assets, isLoading: assetsLoading } = useGetAssets();
  const { data: liabilities, isLoading: liabilitiesLoading } = useGetLiabilities();
  const { data: zakatCategories, isLoading: zakatLoading } = useGetZakatCategories();
  const detectLocation = useDetectLocation();
  const { data: detectedLocation } = useGetDetectedLocation();
  const { data: stateNisabRates, isLoading: isLoadingStateRates } = useGetAllStateNisabRates();
  const [showStateList, setShowStateList] = useState(false);
  const reliefYear = new Date().getFullYear();
  const { data: relief = [] } = useGetReliefSummary(reliefYear);
  const reliefClaimed = relief.reduce((sum, r) => sum + r.claimed, 0);
  const reliefCap = relief.reduce((sum, r) => sum + r.cap, 0);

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
  const nisabSource = zakatCategories?.[0]?.nisab_source;
  const sourceText =
    nisabSource?.kind === "state"
      ? `${titleCase(nisabSource.state)} authority`
      : nisabSource?.kind === "ai_fallback"
        ? `${titleCase(nisabSource.state)}, AI-assisted estimate`
        : nisabSource?.kind === "ppz_fallback"
          ? "PPZ fallback"
          : null;
  const sealDate = formatDate(earliestDue(dueCats), true);
  const sealLabel = dueCats.some((z) => z.haul_status === "OVERDUE")
    ? "Overdue"
    : `Due${sealDate ? ` ${sealDate}` : ""}`;

  // One scale for every bar so the nisab line crosses them at the same x.
  const max = Math.max(nisab ?? 0, ...rows.map((r) => Math.max(r.value, r.nisab ?? 0)), 1) * 1.15;

  if (isLoading) {
    return (
      <View className="flex-1 items-center justify-center bg-ground">
        <ActivityIndicator color={palette.verdigrisLt} />
      </View>
    );
  }

  const statusOf = (r: ZakatTrackerDto) => {
    if (r.nisab == null || r.nisab <= 0) return "Nisab unavailable";
    if (isDue(r)) return r.haul_status === "OVERDUE" ? "Overdue" : "Haul complete";
    return r.nisab_reached ? "Reached, haul in progress" : "Not reached";
  };
  const distanceOf = (r: ZakatTrackerDto) => {
    if (r.nisab == null || r.nisab <= 0) return null;
    const diff = r.value - r.nisab;
    return `${diff >= 0 ? "+" : "-"}${formatRM(Math.abs(diff), { decimals: true })}`;
  };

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
          <IconButton icon="notifications-outline" label="Reminders" onPress={() => router.push("/reminders")} />
          <IconButton icon="lock-closed-outline" label="Document vault" onPress={() => router.push("/document-vault")} />
          <IconButton icon="settings-outline" label="Backup and settings" onPress={() => router.push("/backup")} />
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

        {/* Every category against the nisab threshold, in one grouped card. */}
        <View className="mb-2 mt-7 flex-row items-baseline justify-between">
          <Text className="font-sans-semibold text-[17px] leading-6 text-ink-bright">Against nisab</Text>
          <Text className="font-sans-semibold text-[13px] leading-5 text-verdigris-lt" style={{ fontVariant: ["tabular-nums"] }}>
            {nisab != null ? formatRM(nisab, { decimals: true, alwaysShow: true }) : "Unavailable"}
          </Text>
        </View>
        {nisab != null && sourceText ? (
          <Text className="mb-3 font-sans text-[12px] leading-4 text-ink-soft">{sourceText}</Text>
        ) : null}

        {nisab == null && rows.length > 0 ? (
          <Text className="mb-3 font-sans text-[14px] leading-5 text-ink-soft">
            Nisab isn&rsquo;t available for your state right now, so we can&rsquo;t say whether you&rsquo;ve
            reached it. Your holdings are listed below.
          </Text>
        ) : null}

        {rows.length === 0 ? (
          <Plate>
            <Text className="font-sans text-[15px] leading-[22px] text-ink-soft">
              Add an asset to see how it measures against nisab.
            </Text>
            <View className="mt-3">
              <SilverButton label="Add an asset" variant="secondary" onPress={() => router.push("/(tabs)/asset")} />
            </View>
          </Plate>
        ) : (
          <Plate>
            <MeasureList max={max} nisab={nisab}>
              {rows.map((r, i) => (
                <Animated.View
                  key={r.category}
                  layout={reduced ? undefined : LinearTransition.duration(duration.slow)}
                  entering={reduced || i > 5 ? undefined : FadeIn.delay(i * 60).duration(duration.base)}
                >
                  <MeasureRow
                    label={labelOf(r.category)}
                    status={statusOf(r)}
                    value={r.value}
                    amount={formatRM(r.value, { decimals: true })}
                    distance={distanceOf(r)}
                    tone={r.nisab_reached ? "ok" : "plain"}
                    index={i}
                  />
                </Animated.View>
              ))}
            </MeasureList>
            <Text
              className="mt-2 font-sans text-[12px] leading-4 text-ink-faint"
              style={{ fontVariant: ["tabular-nums"] }}
            >
              The dashed gold line is nisab. The figure beside each bar is the distance from it.
            </Text>
          </Plate>
        )}

        <View className="mt-4">
          <SilverButton
            label="Open zakat tracker"
            variant="primary"
            full
            onPress={() => router.push("/(tabs)/zakat-tracker")}
          />
        </View>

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

        {/* Tax relief has no destination in the dock, so it keeps a card here. */}
        <Pressable
          onPress={() => router.push("/tax-relief")}
          accessibilityRole="link"
          accessibilityLabel={`Tax relief YA${reliefYear}`}
          style={({ pressed }) => ({ opacity: pressed ? PRESSED_OPACITY : 1 })}
          className="mt-3"
        >
          <Plate>
            <View className="flex-row items-center justify-between">
              <Text className="font-sans-semibold text-[16px] leading-6 text-ink-bright">
                Tax relief YA{reliefYear}
              </Text>
              <Ionicons name="chevron-forward" size={18} color={palette.gold} />
            </View>
            {reliefCap > 0 ? (
              <>
                <Text
                  className="mt-1 font-sans text-[13px] leading-[18px] text-ink-soft"
                  style={{ fontVariant: ["tabular-nums"] }}
                >
                  <Text className="font-sans-semibold text-ink">
                    {formatRM(reliefClaimed, { decimals: true })}
                  </Text>
                  {" claimed of "}
                  {formatRM(reliefCap, { decimals: true, alwaysShow: true })}
                </Text>
                <MeasureList max={reliefCap}>
                  <MeasureRow
                    label="Claimed"
                    status="across all categories"
                    value={reliefClaimed}
                    distance={`${Math.round((reliefClaimed / reliefCap) * 100)}%`}
                    tone={reliefClaimed > 0 ? "ok" : "plain"}
                  />
                </MeasureList>
              </>
            ) : (
              <Text className="mt-1 font-sans text-[13px] leading-[18px] text-ink-soft">
                Open to set your relief caps.
              </Text>
            )}
          </Plate>
        </Pressable>

        {/* Where the nisab figure came from. */}
        <View className="mt-6">
          <NisabSourceBanner
            source={zakatCategories?.[0]?.nisab_source}
            detectedLocation={detectedLocation ?? null}
            onDetect={() => detectLocation.mutate()}
            isDetecting={detectLocation.isPending}
            onShowStateList={() => setShowStateList(true)}
          />
        </View>
      </ScrollView>

      <StateNisabListModal
        visible={showStateList}
        onClose={() => setShowStateList(false)}
        rates={stateNisabRates}
        isLoading={isLoadingStateRates}
      />
    </ScreenFrame>
  );
}
