import { AllDevTools } from "@/components/dev/all-dev-tools";
import { DevTools } from "@/components/dev/dev-tools";
import { ZakatSkeletonLoader } from "@/components/zakat/skeleton-loader";
import { HeroCard } from "@/components/silver/hero-card";
import { IconButton } from "@/components/silver/icon-button";
import { MeasureList, MeasureRow } from "@/components/silver/measure";
import { Plate } from "@/components/silver/plate";
import { ScreenFrame } from "@/components/silver/screen-frame";
import { Seal } from "@/components/silver/seal";
import { SilverButton } from "@/components/silver/silver-button";
import { VerdictFigure } from "@/components/silver/verdict-figure";
import { NisabSourceBanner } from "@/components/zakat/nisab-source-banner";
import { StateNisabListModal } from "@/components/zakat/state-nisab-list-modal";
import { duration, haptic, PRESSED_OPACITY } from "@/constants/motion";
import { CONTENT_INSET, palette } from "@/constants/palette";
import { useFormatRM } from "@/hooks/use-format-rm";
import { ZakatTrackerDto } from "@/interface/zakat";
import {
  useDetectLocation,
  useGetAllStateNisabRates,
  useGetDetectedLocation,
} from "@/services/state-location";
import { useGetZakatCategories, useSetHaulStart, useUpdateZakatTracker } from "@/services/zakat";
import { Ionicons } from "@expo/vector-icons";
import { useDestinationNav } from "@/hooks/use-destination-nav";
import { useMemo, useState } from "react";
import Animated, { FadeIn, LinearTransition, useReducedMotion } from "react-native-reanimated";
import { EditPaidDateModal } from "./edit-paid-date-modal";
import {
  LayoutAnimation,
  LayoutChangeEvent,
  NativeScrollEvent,
  NativeSyntheticEvent,
  Platform,
  Pressable,
  ScrollView,
  Text,
  UIManager,
  View,
} from "react-native";

if (
  Platform.OS === "android" &&
  UIManager.setLayoutAnimationEnabledExperimental
) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

// Labels match the Dashboard's nisab section, keyed by AssetCategory.
const CATEGORY_LABELS: Record<string, string> = {
  CASH: "Cash & Savings",
  GOLD: "Gold",
  CRYPTO: "Crypto",
  STOCK: "Stock",
};

// Hijri year in days, matching addHijriYear in local/hijri.ts.
const HAUL_DAYS = 354;

const PAGES = [
  {
    mode: "nisab" as const,
    title: "Against nisab",
    note: "Teal is up to nisab; gold is the amount beyond it. The figure beside each bar is the distance from nisab.",
  },
  {
    mode: "haul" as const,
    title: "Haul progress",
    note: "Each bar is the days elapsed in that category's haul year, once nisab is reached.",
  },
];

const haulDays = (c: ZakatTrackerDto): number | null => {
  if (!c.haul_start_date) return null;
  const ms = Date.now() - new Date(c.haul_start_date).getTime();
  return Math.max(0, Math.floor(ms / 86400000));
};

const isDueCat = (c: ZakatTrackerDto) =>
  c.haul_status === "DUE" || c.haul_status === "OVERDUE";

export function ZakatTrackerScreen() {
  const nav = useDestinationNav();
  const { formatRM, hideAmounts, setHideAmounts } = useFormatRM();
  const { data: zakatData, isLoading, isError } = useGetZakatCategories();
  const updateTracker = useUpdateZakatTracker();
  const setHaulStart = useSetHaulStart();
  const detectLocation = useDetectLocation();
  const { data: detectedLocation } = useGetDetectedLocation();
  const { data: stateNisabRates, isLoading: isLoadingStateRates } = useGetAllStateNisabRates();
  const [showStateList, setShowStateList] = useState(false);
  const [pagerW, setPagerW] = useState(0);
  const [page, setPage] = useState(0);
  const reducedMotion = useReducedMotion();
  const [expandedCategory, setExpandedCategory] = useState<string | null>(
    null,
  );
  const [editingHaul, setEditingHaul] = useState<ZakatTrackerDto | null>(null);
  const [paidNote, setPaidNote] = useState<string | null>(null);
  const [previewSkeleton, setPreviewSkeleton] = useState(false);

  /* ===========================
     Helpers
  ============================ */

  const confirmPaid = (category: string, iso: string) => {
    haptic.success();
    const when = new Date(iso).toLocaleDateString("en-MY", {
      day: "numeric",
      month: "short",
      year: "numeric",
    });
    setPaidNote(
      `${CATEGORY_LABELS[category] ?? category} zakat marked as paid on ${when}.`,
    );
  };

  // "Pay Zakat Now" pays as of today directly — no manual date entry needed.
  // The pencil icon on "Last Paid Date" remains for backdating/correcting it.
  const payNow = (category: ZakatTrackerDto) => {
    const iso = new Date().toISOString();
    updateTracker.mutate(
      {
        category: category.category,
        status: "ACTIVE",
        last_paid_date: iso,
      },
      {
        onSuccess: () => confirmPaid(category.category, iso),
        onError: () => haptic.error(),
      },
    );
  };

  const saveHaulStart = (isoDate: string) => {
    if (!editingHaul) return;
    const cat = editingHaul.category;
    setHaulStart.mutate(
      { category: cat, isoDate },
      {
        onSuccess: () => {
          haptic.success();
          setEditingHaul(null);
        },
        onError: () => haptic.error(),
      },
    );
  };

  const toggleExpand = (id: string) => {
    haptic.select();
    if (!reducedMotion) {
      LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    }
    setExpandedCategory(expandedCategory === id ? null : id);
  };

  const formatNisab = (nisab: number | null) =>
    nisab != null ? formatRM(nisab, { alwaysShow: true }) : "—";

  const formatDay = (iso: string | null) =>
    iso
      ? new Date(iso).toLocaleDateString("en-GB", {
          day: "numeric",
          month: "short",
          year: "numeric",
        })
      : null;

  /* ===========================
     Calculations
  ============================ */

  const totalZakatDue = useMemo(() => {
    if (!zakatData) return 0;
    return zakatData.reduce((sum, cat) => {
      if (cat.haul_status === "DUE" || cat.haul_status === "OVERDUE") {
        return sum + cat.zakat_due;
      }
      return sum;
    }, 0);
  }, [zakatData]);

  // Categories already holding nisab, regardless of whether their haul year
  // has completed — lets the user see what they'd owe today even before
  // it's formally due, distinct from totalZakatDue which only counts
  // haul-completed categories.
  const totalZakatable = useMemo(() => {
    if (!zakatData) return 0;
    return zakatData.reduce((sum, cat) => {
      return cat.nisab_reached ? sum + cat.zakat_due : sum;
    }, 0);
  }, [zakatData]);

  // Due categories first; otherwise the data's own order.
  const ordered = useMemo(
    () => [...(zakatData ?? [])].sort((a, b) => Number(isDueCat(b)) - Number(isDueCat(a))),
    [zakatData],
  );

  /* ===========================
     UI
  ============================ */

  const goBack = nav.back;

  const headerRight = (
    <>
      <IconButton
        icon={hideAmounts ? "eye-off-outline" : "eye-outline"}
        label={hideAmounts ? "Show amounts" : "Hide amounts"}
        onPress={() => setHideAmounts(!hideAmounts)}
      />
      <DevTools>
        <AllDevTools skeleton={{ active: previewSkeleton, onToggle: () => setPreviewSkeleton((v) => !v) }} />
      </DevTools>
    </>
  );

  if (isLoading || previewSkeleton) {
    return (
      <ScreenFrame title="Zakat Tracker" onBack={goBack} dock={false} right={headerRight}>
        <ScrollView
          contentContainerStyle={{
            paddingHorizontal: CONTENT_INSET,
            paddingTop: 8,
            paddingBottom: 40,
          }}
          showsVerticalScrollIndicator={false}
        >
          <ZakatSkeletonLoader />
        </ScrollView>
      </ScreenFrame>
    );
  }

  if (isError || !zakatData) {
    return (
      <View className="flex-1 items-center justify-center bg-ground px-6">
        <Text className="text-center font-sans text-[15px] leading-[22px] text-ink-soft">
          Couldn&apos;t load your zakat categories.
        </Text>
      </View>
    );
  }

  const anyNisabKnown = zakatData.some((c) => c.nisab != null && c.nisab > 0);
  const dueCats = zakatData.filter(isDueCat);
  const sealDate = formatDay(
    dueCats
      .map((c) => c.next_due_date)
      .filter((d): d is string => !!d)
      .sort()[0] ?? null,
  );
  const sealLabel = dueCats.some((c) => c.haul_status === "OVERDUE")
    ? "Overdue"
    : `Due${sealDate ? ` ${sealDate}` : ""}`;

  // One scale for every nisab bar so thresholds line up from row to row.
  const nisabMax =
    Math.max(
      ...zakatData.map((c) => Math.max(c.value, c.nisab ?? 0)),
      1,
    ) * 1.15;

  const nisabStatusOf = (c: ZakatTrackerDto) => {
    if (c.nisab == null || c.nisab <= 0 || c.nisab_reached === null) return "Nisab unavailable";
    return c.nisab_reached ? "Nisab reached" : "Nisab not reached";
  };
  const nisabDistanceOf = (c: ZakatTrackerDto) => {
    if (c.nisab == null || c.nisab <= 0) return null;
    const diff = c.value - c.nisab;
    return `${diff >= 0 ? "+" : "-"}${formatRM(Math.abs(diff), { decimals: true })}`;
  };
  const haulStatusOf = (c: ZakatTrackerDto) => {
    if (isDueCat(c)) return c.haul_status === "OVERDUE" ? "Overdue" : "Haul complete";
    return c.haul_start_date ? "In progress" : "Not started";
  };
  const distanceOf = (c: ZakatTrackerDto, days: number | null) => {
    if (isDueCat(c)) {
      const d = formatDay(c.next_due_date);
      return d ? `Due ${d}` : null;
    }
    return days != null ? `Day ${Math.min(days, HAUL_DAYS)} of ${HAUL_DAYS}` : null;
  };

  const renderRow = (c: ZakatTrackerDto, i: number, mode: "nisab" | "haul") => {
    const expanded = expandedCategory === c.category;
    const label = CATEGORY_LABELS[c.category] ?? c.category;
    const breakdown = c.platform_breakdown ?? [];
    const platformMax = Math.max(...breakdown.map((p) => p.value), 1);
    const days = haulDays(c);
    return (
      <Animated.View
        key={c.category}
        layout={reducedMotion ? undefined : LinearTransition.duration(duration.slow)}
        className={i < ordered.length - 1 ? "border-b" : undefined}
        style={{ borderBottomColor: palette.hairlineSoft }}
      >
        <Pressable
          onPress={() => toggleExpand(c.category)}
          accessibilityRole="button"
          accessibilityLabel={`${expanded ? "Hide" : "Show"} ${label} details`}
          accessibilityState={{ expanded }}
          style={({ pressed }) => ({ opacity: pressed ? PRESSED_OPACITY : 1 })}
        >
          {mode === "nisab" ? (
            <MeasureList
              max={nisabMax}
              nisab={c.nisab != null && c.nisab > 0 ? c.nisab : null}
              showMarker={false}
            >
              <MeasureRow
                label={label}
                status={nisabStatusOf(c)}
                value={c.value}
                amount={formatRM(c.value, { decimals: true })}
                distance={nisabDistanceOf(c)}
                tone={c.nisab_reached ? "gold" : "plain"}
                index={i}
              />
            </MeasureList>
          ) : (
            <MeasureList max={HAUL_DAYS}>
              <MeasureRow
                label={label}
                status={c.nisab_reached ? haulStatusOf(c) : "Nisab not reached"}
                value={c.nisab_reached ? (isDueCat(c) ? HAUL_DAYS : (days ?? 0)) : 0}
                amount={formatRM(c.value, { decimals: true })}
                distance={c.nisab_reached ? distanceOf(c, days) : null}
                tone="ok"
                index={i}
              />
            </MeasureList>
          )}
        </Pressable>

            {expanded && (
              <View
                className="mb-3 mt-1 rounded-2xl px-3.5 py-3"
                style={{ backgroundColor: "rgba(6,26,30,0.5)" }}
              >
                <DetailRow label="Zakat payable" value={formatRM(c.zakat_due)} strong />
                <DetailRow label="Nisab" value={formatNisab(c.nisab)} />
                <DetailRow
                  label="Nisab reached"
                  value={c.nisab_reached === null ? "Unknown" : c.nisab_reached ? "Yes" : "No"}
                />
                <DetailRow
                  label="Haul start"
                  value={c.haul_start_date ? (formatDay(c.haul_start_date) ?? "—") : "Not started"}
                  onEdit={c.nisab_reached ? () => setEditingHaul(c) : undefined}
                />
                <DetailRow
                  label="Due date"
                  value={c.next_due_date ? (formatDay(c.next_due_date) ?? "—") : "Awaiting nisab"}
                />
                <DetailRow label="Due date (Hijri)" value={c.next_due_date_hijri ?? "—"} />
                {breakdown.length > 0 && (
                  <View
                    className="mt-2 pt-2"
                    style={{ borderTopWidth: 1, borderTopColor: palette.hairlineSoft }}
                  >
                    <Text
                      className="mb-1 font-sans-medium text-[12px] leading-4 text-ink-soft"
                      maxFontSizeMultiplier={1.3}
                    >
                      By platform
                    </Text>
                    {breakdown.map((p) => (
                      <View key={p.platform} className="py-1.5">
                        <View className="flex-row items-baseline justify-between">
                          <Text
                            className="font-sans text-[12px] leading-4 text-ink-soft"
                            maxFontSizeMultiplier={1.3}
                          >
                            {p.platform}
                          </Text>
                          <Text
                            className="font-sans-medium text-[12px] leading-4 text-ink"
                            maxFontSizeMultiplier={1.3}
                            style={{ fontVariant: ["tabular-nums"] }}
                          >
                            {formatRM(p.value)}
                          </Text>
                        </View>
                        <View
                          className="mt-1 h-1 rounded-full"
                          style={{ backgroundColor: palette.hairlineSoft }}
                        >
                          <View
                            className="h-1 rounded-full"
                            style={{
                              width: `${Math.max(2, Math.min(100, (p.value / platformMax) * 100))}%`,
                              backgroundColor: palette.verdigris,
                            }}
                          />
                        </View>
                      </View>
                    ))}
                  </View>
                )}
              </View>
            )}
      </Animated.View>
    );
  };

  return (
    <ScreenFrame
      title="Zakat Tracker"
      onBack={goBack}
      dock={false}
      right={headerRight}
    >
      <ScrollView
        contentContainerStyle={{
          paddingHorizontal: CONTENT_INSET,
          paddingTop: 8,
          paddingBottom: 40,
        }}
        showsVerticalScrollIndicator={false}
      >
        <HeroCard>
          <Text className="font-sans-medium text-[14px] leading-5 text-ink">
            Total zakat due
          </Text>
          <View className="mt-1">
            <VerdictFigure
              amount={
                anyNisabKnown
                  ? formatRM(totalZakatDue, { decimals: true })
                  : "RM—"
              }
            />
          </View>
          <View className="mt-3 gap-3">
            {dueCats.length > 0 && <Seal label={sealLabel} />}
            <Text className="font-sans text-[14px] leading-5 text-ink">
              {anyNisabKnown
                ? "Calculated at 2.5% of eligible assets"
                : "Nisab is unavailable for your state right now."}
            </Text>
          </View>
        </HeroCard>

        {paidNote && (
          <Animated.Text
            entering={FadeIn.duration(duration.base)}
            className="mt-4 font-sans text-[14px] leading-5 text-verdigris-lt"
          >
            {paidNote}
          </Animated.Text>
        )}

        <Text className="mb-3 mt-7 font-sans-semibold text-[17px] leading-6 text-ink-bright">
          Nisab and haul
        </Text>
        <Plate>
          <View className="mb-1 flex-row items-center justify-between">
            <Text className="font-sans-semibold text-[15px] leading-5 text-ink-bright">
              {PAGES[page].title}
            </Text>
            <View className="flex-row items-center gap-1.5" accessibilityElementsHidden>
              {PAGES.map((pg, k) => (
                <View
                  key={pg.title}
                  style={{
                    height: 6,
                    width: k === page ? 18 : 6,
                    borderRadius: 3,
                    backgroundColor: k === page ? palette.gold : palette.hairline,
                  }}
                />
              ))}
            </View>
          </View>
          <View onLayout={(e: LayoutChangeEvent) => setPagerW(e.nativeEvent.layout.width)}>
            {pagerW > 0 && (
              <ScrollView
                horizontal
                pagingEnabled
                showsHorizontalScrollIndicator={false}
                onMomentumScrollEnd={(e: NativeSyntheticEvent<NativeScrollEvent>) =>
                  setPage(Math.round(e.nativeEvent.contentOffset.x / pagerW))
                }
                accessibilityLabel="Against nisab and haul progress. Swipe for more."
              >
                {PAGES.map((pg) => (
                  <View key={pg.mode} style={{ width: pagerW }}>
                    {ordered.map((c, i) => renderRow(c, i, pg.mode))}
                  </View>
                ))}
              </ScrollView>
            )}
          </View>
          <Text className="mt-2 font-sans text-[12px] leading-4 text-ink-faint">
            {PAGES[page].note}
          </Text>
        </Plate>

        <Plate className="mt-3">
          <View className="flex-row items-center justify-between gap-3">
            <View className="flex-1">
              <Text className="font-sans-semibold text-[16px] leading-6 text-ink-bright">
                Total zakatable
              </Text>
              <Text className="mt-0.5 font-sans text-[12px] leading-4 text-ink-soft">
                Categories at nisab, even before their haul year is complete
              </Text>
            </View>
            <Text
              className="font-sans-semibold text-[16px] leading-6 text-ink-bright"
              style={{ fontVariant: ["tabular-nums"] }}
            >
              {formatRM(totalZakatable, { decimals: true })}
            </Text>
          </View>
        </Plate>

        {/* Where the nisab figure came from. */}
        <View className="mt-4">
          <NisabSourceBanner
            source={zakatData[0]?.nisab_source}
            detectedLocation={detectedLocation ?? null}
            onDetect={() => detectLocation.mutate()}
            isDetecting={detectLocation.isPending}
            onShowStateList={() => setShowStateList(true)}
          />
        </View>

        {dueCats.length > 0 && (
          <View className="mt-4 gap-3">
            {dueCats.map((c, i) => (
              <SilverButton
                key={`pay-${c.category}`}
                label={
                  dueCats.length > 1
                    ? `Pay ${CATEGORY_LABELS[c.category] ?? c.category} zakat now`
                    : "Pay zakat now"
                }
                variant={i === 0 ? "primary" : "secondary"}
                full
                disabled={updateTracker.isPending}
                onPress={() => payNow(c)}
              />
            ))}
          </View>
        )}
      </ScrollView>

      <StateNisabListModal
        visible={showStateList}
        onClose={() => setShowStateList(false)}
        rates={stateNisabRates}
        isLoading={isLoadingStateRates}
      />

      <EditPaidDateModal
        visible={!!editingHaul}
        category={
          editingHaul ? (CATEGORY_LABELS[editingHaul.category] ?? editingHaul.category) : ""
        }
        initialDate={editingHaul?.haul_start_date ?? null}
        titleSuffix="haul start"
        subtitle="When did you first hold nisab? The haul year and due date are counted from this date. Paying zakat starts a new haul from the payment date."
        onCancel={() => setEditingHaul(null)}
        onConfirm={saveHaulStart}
        isLoading={setHaulStart.isPending}
      />
    </ScreenFrame>
  );
}

/* ===========================
   Small Components
=========================== */

function DetailRow({
  label,
  value,
  strong,
  onEdit,
}: {
  label: string;
  value: string;
  strong?: boolean;
  onEdit?: () => void;
}) {
  return (
    <View className="flex-row items-start justify-between gap-3 py-1.5">
      <Text className="font-sans text-[14px] leading-5 text-ink-soft">{label}</Text>
      <View className="flex-1 flex-row items-start justify-end gap-2">
        <Text
          className={`flex-1 text-right text-[14px] leading-5 text-ink ${
            strong ? "font-sans-bold" : "font-sans-semibold"
          }`}
          style={{ fontVariant: ["tabular-nums"] }}
        >
          {value}
        </Text>
        {onEdit && (
          <Pressable
            onPress={onEdit}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={`Edit ${label}`}
            style={({ pressed }) => ({ opacity: pressed ? PRESSED_OPACITY : 1 })}
            className="-my-3 -mr-3 h-11 w-11 items-center justify-center"
          >
            <Ionicons name="pencil" size={16} color={palette.gold} />
          </Pressable>
        )}
      </View>
    </View>
  );
}
