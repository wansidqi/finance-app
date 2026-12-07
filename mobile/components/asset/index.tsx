import { AddAssetModal } from "@/components/asset/add-asset";
import { AllocationList } from "@/components/asset/allocation-list";
import { AllocationSheet } from "@/components/asset/allocation-sheet";
import { SeedButton } from "@/components/dev/seed-button";
import { IconButton } from "@/components/silver/icon-button";
import { MeasureList, MeasureRow } from "@/components/silver/measure";
import { Plate } from "@/components/silver/plate";
import { DOCK_CLEARANCE, ScreenFrame } from "@/components/silver/screen-frame";
import { SilverButton } from "@/components/silver/silver-button";
import { VerdictFigure } from "@/components/silver/verdict-figure";
import { duration, easeOut, haptic, PRESSED_OPACITY } from "@/constants/motion";
import { categoryColor, CONTENT_INSET, palette } from "@/constants/palette";
import { useFormatRM } from "@/hooks/use-format-rm";
import { AssetAllocation, AssetCategory } from "@/interface/asset";
import { useGetAllAllocations, useGetAssets } from "@/services/asset";
import { useGetLiabilities } from "@/services/liability";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import {
  LayoutChangeEvent,
  NativeScrollEvent,
  NativeSyntheticEvent,
  Pressable,
  ScrollView,
  Text,
  TextStyle,
  TouchableOpacity,
  View,
} from "react-native";
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { AssetSkeletonLoader } from "./skeleton-loader";

type AllocationRow = AssetAllocation & { account_name: string; account_platform: string | null };

type AccountCardData = {
  assetId: number;
  name: string;
  platform: string | null;
  /** Value of the account's is_mine allocations in this category. */
  total: number;
  zakatableTotal: number;
  notMineTotal: number;
  profitPercent: number | null;
  allocations: AllocationRow[];
};

type CategorySection = {
  category: AssetCategory;
  total: number;
  zakatableTotal: number;
  count: number;
  cards: AccountCardData[];
};

const CATEGORY_DIST_ORDER: AssetCategory[] = ["CASH", "GOLD", "CRYPTO", "STOCK"];
// Category data colour (palette) + label; colour is always paired with text.
const CATEGORY_DIST_META: Record<AssetCategory, { label: string; color: string }> = {
  CASH: { label: "Cash & Savings", color: categoryColor("CASH") },
  GOLD: { label: "Gold", color: categoryColor("GOLD") },
  CRYPTO: { label: "Crypto", color: categoryColor("CRYPTO") },
  STOCK: { label: "Stocks", color: categoryColor("STOCK") },
};

const TABULAR: TextStyle = { fontVariant: ["tabular-nums"] };
const RULE = { borderBottomWidth: 1, borderBottomColor: palette.hairlineSoft } as const;
const BAR_H = 12;
const HERO_PAGES = ["Net worth", "Total assets"];

// One pill split bar: segments per category, measured out once on mount
// (and again if the split changes).
function DistributionBar({ percents }: { percents: Record<AssetCategory, number> }) {
  const reduced = useReducedMotion();
  const progress = useSharedValue(reduced ? 1 : 0);
  const signature = CATEGORY_DIST_ORDER.map((c) => percents[c].toFixed(1)).join("|");

  useEffect(() => {
    if (reduced) {
      progress.value = 1;
      return;
    }
    progress.value = 0;
    progress.value = withTiming(1, { duration: duration.focal, easing: easeOut });
  }, [signature, reduced, progress]);

  const visible = CATEGORY_DIST_ORDER.filter((c) => percents[c] > 0);

  return (
    <View
      style={{
        height: BAR_H,
        borderRadius: BAR_H / 2,
        overflow: "hidden",
        backgroundColor: palette.plateHi,
      }}
      accessible
      accessibilityLabel={visible
        .map((c) => `${CATEGORY_DIST_META[c].label} ${percents[c].toFixed(1)} percent`)
        .join(", ")}
    >
      <View style={{ flexDirection: "row", height: BAR_H }}>
        {visible.map((category, index) => (
          <DistributionSegment
            key={category}
            percent={percents[category]}
            color={CATEGORY_DIST_META[category].color}
            progress={progress}
            gap={index < visible.length - 1}
          />
        ))}
      </View>
      <View
        pointerEvents="none"
        style={{ position: "absolute", top: 0, left: 0, right: 0, height: 1, backgroundColor: palette.highlight }}
      />
      <View
        pointerEvents="none"
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          borderRadius: BAR_H / 2,
          borderWidth: 1,
          borderColor: palette.hairline,
        }}
      />
    </View>
  );
}

function DistributionSegment({
  percent,
  color,
  progress,
  gap,
}: {
  percent: number;
  color: string;
  progress: { value: number };
  gap: boolean;
}) {
  const style = useAnimatedStyle(() => ({
    width: `${percent * progress.value}%`,
  }));
  return (
    <Animated.View
      style={[
        style,
        {
          backgroundColor: color,
          height: BAR_H,
          borderRightWidth: gap ? 2 : 0,
          borderRightColor: palette.ground,
        },
      ]}
    />
  );
}


const EMPTY_TOTALS = (): Record<AssetCategory, number> => ({ CASH: 0, GOLD: 0, CRYPTO: 0, STOCK: 0 });

export function Asset() {
  const { formatRM, hideAmounts, setHideAmounts } = useFormatRM();
  const { data: assets, isLoading } = useGetAssets();
  const { data: allocationRows, isLoading: allocationsLoading } = useGetAllAllocations();
  const { data: liabilities } = useGetLiabilities();
  const [heroW, setHeroW] = useState(0);
  const [heroPage, setHeroPage] = useState(0);
  const [modalVisible, setModalVisible] = useState(false);
  const [allocTarget, setAllocTarget] = useState<{
    id: number;
    name: string;
    category?: AssetCategory;
  } | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [collapsedCategories, setCollapsedCategories] = useState<Set<AssetCategory>>(new Set());
  const router = useRouter();

  const openAddModal = () => setModalVisible(true);

  const toggleExpanded = (key: string) => {
    haptic.select();
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const sections = useMemo<CategorySection[]>(() => {
    const rows: AllocationRow[] = allocationRows ?? [];
    const byCategory = new Map<AssetCategory, Map<number, AllocationRow[]>>();
    for (const row of rows) {
      let accounts = byCategory.get(row.category);
      if (!accounts) {
        accounts = new Map();
        byCategory.set(row.category, accounts);
      }
      const list = accounts.get(row.asset_id);
      if (list) list.push(row);
      else accounts.set(row.asset_id, [row]);
    }

    const result: CategorySection[] = [];
    for (const [category, accounts] of byCategory) {
      const cards: AccountCardData[] = [];
      for (const [assetId, list] of accounts) {
        const mine = list.filter((a) => a.is_mine);
        const total = mine.reduce((sum, a) => sum + a.amount, 0);
        const zakatableTotal = mine.reduce((sum, a) => sum + (a.is_zakatable ? a.amount : 0), 0);
        const notMineTotal = list.reduce((sum, a) => sum + (a.is_mine ? 0 : a.amount), 0);
        const tracked = mine.filter((a) => a.cost_basis !== null && a.cost_basis > 0);
        const cost = tracked.reduce((sum, a) => sum + (a.cost_basis ?? 0), 0);
        const value = tracked.reduce((sum, a) => sum + a.amount, 0);
        cards.push({
          assetId,
          name: list[0].account_name,
          platform: list[0].account_platform,
          total,
          zakatableTotal,
          notMineTotal,
          profitPercent: cost > 0 ? ((value - cost) / cost) * 100 : null,
          allocations: [...list].sort((a, b) => Number(b.is_mine) - Number(a.is_mine) || b.amount - a.amount),
        });
      }
      cards.sort((a, b) => b.total - a.total);
      result.push({
        category,
        total: cards.reduce((sum, c) => sum + c.total, 0),
        zakatableTotal: cards.reduce((sum, c) => sum + c.zakatableTotal, 0),
        count: cards.reduce((sum, c) => sum + c.allocations.filter((a) => a.is_mine).length, 0),
        cards,
      });
    }
    return result.sort((a, b) => b.total - a.total);
  }, [allocationRows]);

  // Accounts that do not hold any allocation yet.
  const emptyAccounts = useMemo(() => {
    const used = new Set((allocationRows ?? []).map((a) => a.asset_id));
    return (assets ?? []).filter((a) => !used.has(a.id));
  }, [assets, allocationRows]);

  const totalMine = sections.reduce((sum, s) => sum + s.total, 0);
  const totalZakatable = sections.reduce((sum, s) => sum + s.zakatableTotal, 0);
  const totalNotZakatable = totalMine - totalZakatable;
  const totalNotMine = sections.reduce(
    (sum, s) => sum + s.cards.reduce((inner, c) => inner + c.notMineTotal, 0),
    0,
  );
  const totalLiabilities = (liabilities ?? []).reduce((sum, l) => sum + (l.total_balance ?? 0), 0);
  const netWorth = totalZakatable - totalLiabilities;

  const categoryTotals = useMemo(() => {
    const totals = EMPTY_TOTALS();
    for (const s of sections) totals[s.category] = s.total;
    return totals;
  }, [sections]);

  const categoryEntryCounts = useMemo(() => {
    const counts = EMPTY_TOTALS();
    for (const s of sections) counts[s.category] = s.count;
    return counts;
  }, [sections]);

  const distPercent = (category: AssetCategory) =>
    totalMine > 0 ? (categoryTotals[category] / totalMine) * 100 : 0;

  // One scale for every card bar, so lengths compare across accounts.
  const maxHolding = useMemo(
    () => Math.max(...sections.flatMap((s) => s.cards.map((c) => c.total)), 1) * 1.15,
    [sections],
  );

  const toggleCategory = (category: AssetCategory) => {
    haptic.select();
    setCollapsedCategories((prev) => {
      const next = new Set(prev);
      if (next.has(category)) next.delete(category);
      else next.add(category);
      return next;
    });
  };

  const allCategoriesCollapsed =
    sections.length > 0 && sections.every((s) => collapsedCategories.has(s.category));
  const toggleAllCategories = () => {
    setCollapsedCategories(
      allCategoriesCollapsed ? new Set() : new Set(sections.map((s) => s.category)),
    );
  };

  const goToDetail = (assetId: number) =>
    router.push({
      pathname: "/asset/[id]",
      params: { id: String(assetId) },
    });

  const loading = isLoading || allocationsLoading;
  const hasAnything = sections.length > 0 || emptyAccounts.length > 0;
  const showHero = !loading && sections.length > 0;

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
          <SeedButton kind="assets" />
          <IconButton icon="add" label="Add account" onPress={openAddModal} />
        </>
      }
    >
      <ScrollView
        contentContainerStyle={{ paddingHorizontal: CONTENT_INSET, paddingTop: 8, paddingBottom: DOCK_CLEARANCE }}
        showsVerticalScrollIndicator={false}
      >
        {loading ? (
          <AssetSkeletonLoader />
        ) : hasAnything ? (
          <View>
            {showHero && (
              <Plate>
                <View className="mb-1 flex-row items-center justify-between">
                  <Text className="font-sans-medium text-[14px] leading-5 text-ink-soft">
                    {HERO_PAGES[heroPage]}
                  </Text>
                  <View className="flex-row items-center gap-1.5" accessibilityElementsHidden>
                    {HERO_PAGES.map((name, i) => (
                      <View
                        key={name}
                        style={{
                          height: 6,
                          width: i === heroPage ? 18 : 6,
                          borderRadius: 3,
                          backgroundColor: i === heroPage ? palette.gold : palette.hairline,
                        }}
                      />
                    ))}
                  </View>
                </View>
                <View onLayout={(e: LayoutChangeEvent) => setHeroW(e.nativeEvent.layout.width)}>
                  {heroW > 0 && (
                    <ScrollView
                      horizontal
                      pagingEnabled
                      showsHorizontalScrollIndicator={false}
                      onMomentumScrollEnd={(e: NativeSyntheticEvent<NativeScrollEvent>) =>
                        setHeroPage(Math.round(e.nativeEvent.contentOffset.x / heroW))
                      }
                      accessibilityLabel="Net worth and total assets. Swipe for more."
                    >
                      <View style={{ width: heroW }}>
                        <VerdictFigure amount={formatRM(netWorth, { decimals: true })} size={32} />
                        <View className="mt-4 flex-row" style={{ borderTopWidth: 1, borderTopColor: palette.hairlineSoft }}>
                          <View className="flex-1 pt-3">
                            <Text className="font-sans text-[12px] leading-4 text-ink-soft">Assets</Text>
                            <Text className="mt-0.5 font-sans-semibold text-[15px] leading-5 text-ink" style={TABULAR}>
                              {formatRM(totalZakatable, { decimals: true })}
                            </Text>
                          </View>
                          <View style={{ width: 1, backgroundColor: palette.hairlineSoft, marginVertical: 8 }} />
                          <View className="flex-1 pl-4 pt-3">
                            <Text className="font-sans text-[12px] leading-4 text-ink-soft">Debt</Text>
                            <Text className="mt-0.5 font-sans-semibold text-[15px] leading-5 text-ink" style={TABULAR}>
                              {formatRM(totalLiabilities, { decimals: true })}
                            </Text>
                          </View>
                        </View>
                      </View>
                      <View style={{ width: heroW }}>
                        <VerdictFigure amount={formatRM(totalZakatable, { decimals: true })} size={32} />
                        <Text className="mt-3 font-sans text-[12px] leading-4 text-ink-faint" style={TABULAR}>
                          {totalNotMine > 0 || totalNotZakatable > 0
                            ? [
                                totalNotZakatable > 0
                                  ? `${formatRM(totalNotZakatable, { decimals: true })} is not zakatable`
                                  : null,
                                totalNotMine > 0
                                  ? `${formatRM(totalNotMine, { decimals: true })} held for others is not counted`
                                  : null,
                              ]
                                .filter(Boolean)
                                .join(" · ") + "."
                            : "Everything you hold is counted."}
                        </Text>
                      </View>
                    </ScrollView>
                  )}
                </View>
              </Plate>
            )}

            {sections.length > 0 && (
              <>
                <Text className="mb-3 mt-7 font-sans-semibold text-[17px] leading-6 text-ink-bright">Distribution</Text>
                <Plate>
                  <DistributionBar
                    percents={{
                      CASH: distPercent("CASH"),
                      GOLD: distPercent("GOLD"),
                      CRYPTO: distPercent("CRYPTO"),
                      STOCK: distPercent("STOCK"),
                    }}
                  />

                  <View className="mt-2">
                    {CATEGORY_DIST_ORDER.map((category, index) => {
                      const meta = CATEGORY_DIST_META[category];
                      const value = categoryTotals[category];
                      const percent = distPercent(category);
                      return (
                        <View
                          key={category}
                          className="flex-row items-center py-2.5"
                          style={index < CATEGORY_DIST_ORDER.length - 1 ? RULE : undefined}
                        >
                          <View
                            style={{ backgroundColor: meta.color, borderWidth: 1, borderColor: palette.hairline }}
                            className="mr-3 h-3 w-3 rounded-full"
                          />
                          <Text className="flex-1 font-sans text-[14px] leading-5 text-ink">
                            {meta.label} ({categoryEntryCounts[category]})
                          </Text>
                          <Text className="font-sans text-[14px] leading-5 text-ink" style={TABULAR}>
                            {formatRM(value, { decimals: true })}
                          </Text>
                          <Text
                            className="w-14 text-right font-sans text-[12px] leading-4 text-ink-soft"
                            style={TABULAR}
                            maxFontSizeMultiplier={1.3}
                          >
                            {percent.toFixed(1)}%
                          </Text>
                        </View>
                      );
                    })}
                  </View>
                </Plate>
              </>
            )}

            <View className="mb-2 mt-7 flex-row items-center justify-between">
              <Text className="font-sans-semibold text-[17px] leading-6 text-ink-bright">Accounts</Text>
              {sections.length > 1 && (
                <TouchableOpacity
                  onPress={toggleAllCategories}
                  accessibilityRole="button"
                  accessibilityLabel={allCategoriesCollapsed ? "Expand all categories" : "Collapse all categories"}
                  className="min-h-11 flex-row items-center justify-center gap-1.5"
                  hitSlop={8}
                >
                  <Ionicons
                    name={allCategoriesCollapsed ? "chevron-expand-outline" : "chevron-collapse-outline"}
                    size={15}
                    color={palette.gold}
                  />
                  <Text className="font-sans-semibold text-[14px] leading-5 text-ink underline">
                    {allCategoriesCollapsed ? "Expand all" : "Collapse all"}
                  </Text>
                </TouchableOpacity>
              )}
            </View>
            {sections.map((section) => {
              const isCollapsed = collapsedCategories.has(section.category);
              return (
                <Plate key={section.category} className="mb-3" padded={false}>
                  <View style={{ paddingHorizontal: 18 }}>
                    <CategorySectionHeader
                      section={section}
                      isCollapsed={isCollapsed}
                      onToggle={() => toggleCategory(section.category)}
                    />
                    {!isCollapsed && (
                      <View>
                        {section.cards.map((card, index) => {
                          const key = `${section.category}:${card.assetId}`;
                          return (
                            <View key={key} style={index === section.cards.length - 1 ? undefined : RULE}>
                              <AccountCard
                                card={card}
                                category={section.category}
                                max={maxHolding}
                                share={section.total > 0 ? (card.total / section.total) * 100 : null}
                                expanded={expanded.has(key)}
                                onToggleExpanded={() => toggleExpanded(key)}
                                onPress={() => goToDetail(card.assetId)}
                                onAddAllocation={() =>
                                  setAllocTarget({ id: card.assetId, name: card.name, category: section.category })
                                }
                              />
                            </View>
                          );
                        })}
                      </View>
                    )}
                  </View>
                </Plate>
              );
            })}

            {emptyAccounts.length > 0 && (
              <>
                <Text className="mb-2 mt-4 font-sans-semibold text-[15px] leading-6 text-ink-bright">
                  Empty accounts
                </Text>
                <Plate padded={false}>
                  <View style={{ paddingHorizontal: 18 }}>
                    {emptyAccounts.map((account, index) => (
                      <View
                        key={account.id}
                        className="min-h-14 flex-row items-center justify-between py-1.5"
                        style={index === emptyAccounts.length - 1 ? undefined : RULE}
                      >
                        <Pressable
                          onPress={() => goToDetail(account.id)}
                          accessibilityRole="button"
                          accessibilityLabel={`${account.name}, no allocations yet`}
                          className="min-h-11 flex-1 justify-center pr-2"
                          style={({ pressed }) => ({ opacity: pressed ? PRESSED_OPACITY : 1 })}
                        >
                          <Text className="font-sans-medium text-[14px] leading-5 text-ink" numberOfLines={1}>
                            {account.name}
                          </Text>
                          {account.platform?.trim() ? (
                            <Text className="font-sans text-[12px] leading-4 text-ink-soft" numberOfLines={1}>
                              {account.platform.trim()}
                            </Text>
                          ) : null}
                        </Pressable>
                        <TouchableOpacity
                          onPress={() => setAllocTarget({ id: account.id, name: account.name })}
                          hitSlop={8}
                          accessibilityRole="button"
                          accessibilityLabel={`Add allocation to ${account.name}`}
                          className="min-h-11 flex-row items-center gap-1"
                        >
                          <Ionicons name="add" size={16} color={palette.ink} />
                          <Text className="font-sans-medium text-[13px] leading-5 text-ink">Add allocation</Text>
                        </TouchableOpacity>
                      </View>
                    ))}
                  </View>
                </Plate>
              </>
            )}
          </View>
        ) : (
          <Plate>
            <Text className="font-sans text-[15px] leading-[22px] text-ink-soft">
              Accounts you add for cash, gold, crypto and stock will appear here.
            </Text>
            <View className="mt-3">
              <SilverButton label="Add an account" variant="secondary" onPress={openAddModal} />
            </View>
          </Plate>
        )}
      </ScrollView>

      <AddAssetModal visible={modalVisible} onClose={() => setModalVisible(false)} />

      <AllocationSheet
        visible={!!allocTarget}
        onClose={() => setAllocTarget(null)}
        asset={{ id: allocTarget?.id ?? 0, name: allocTarget?.name ?? "" }}
        defaultCategory={allocTarget?.category}
      />
    </ScreenFrame>
  );
}

function CategorySectionHeader({
  section,
  isCollapsed,
  onToggle,
}: {
  section: CategorySection;
  isCollapsed: boolean;
  onToggle: () => void;
}) {
  const { formatRM } = useFormatRM();
  const notZakatable = section.total - section.zakatableTotal;
  const meta = CATEGORY_DIST_META[section.category];

  return (
    <TouchableOpacity
      onPress={onToggle}
      activeOpacity={PRESSED_OPACITY}
      accessibilityRole="button"
      accessibilityLabel={`${meta.label}, ${isCollapsed ? "collapsed" : "expanded"}`}
      accessibilityState={{ expanded: !isCollapsed }}
      className="min-h-14 flex-row items-center justify-between py-3.5"
      style={isCollapsed ? undefined : RULE}
    >
      <View className="flex-row items-center gap-2">
        <Ionicons name={isCollapsed ? "chevron-forward" : "chevron-down"} size={16} color={palette.gold} />
        <View
          style={{ backgroundColor: meta.color, borderWidth: 1, borderColor: palette.hairline }}
          className="h-3 w-3 rounded-full"
        />
        <Text className="font-sans-semibold text-[15px] leading-5 text-ink">{meta.label}</Text>
      </View>
      <View className="items-end">
        <Text className="font-sans-semibold text-[15px] leading-5 text-ink" style={TABULAR}>
          {formatRM(section.total)}
        </Text>
        {notZakatable > 0 && (
          <Text
            className="font-sans text-[12px] leading-4 text-ink-soft"
            style={TABULAR}
            maxFontSizeMultiplier={1.3}
          >
            {formatRM(notZakatable)} not zakatable
          </Text>
        )}
      </View>
    </TouchableOpacity>
  );
}

function AccountCard({
  card,
  category,
  max,
  share,
  expanded,
  onToggleExpanded,
  onPress,
  onAddAllocation,
}: {
  card: AccountCardData;
  category: AssetCategory;
  max: number;
  share: number | null;
  expanded: boolean;
  onToggleExpanded: () => void;
  onPress: () => void;
  onAddAllocation: () => void;
}) {
  const { formatRM } = useFormatRM();
  const { name, platform, total, profitPercent, notMineTotal, allocations } = card;
  const count = allocations.length;
  const summary = `${count} allocations`;
  // A single allocation stands in for the account: its details sit right under the name.
  const single = count === 1 ? allocations[0] : null;
  const singleLabel = single?.label.trim() ?? "";
  const singleQty = single && single.quantity !== null ? `${single.quantity}${single.unit ? ` ${single.unit}` : ""}` : null;

  const caption = [
    platform?.trim() || null,
    singleLabel && singleLabel !== name ? singleLabel : null,
    singleQty,
    single && !single.is_zakatable ? "Not zakatable" : null,
    profitPercent !== null ? `${profitPercent >= 0 ? "+" : "−"}${Math.abs(profitPercent).toFixed(1)}%` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <View className="pb-1.5 pt-1.5">
      <MeasureList max={max}>
        <Pressable
          onPress={onPress}
          accessibilityRole="button"
          accessibilityLabel={`${name}, ${CATEGORY_DIST_META[category].label} ${formatRM(total)}`}
          style={({ pressed }) => ({ opacity: pressed ? PRESSED_OPACITY : 1 })}
        >
          <MeasureRow
            label={name}
            status={formatRM(total)}
            value={total}
            distance={share !== null && share > 0 ? `${share.toFixed(1)}%` : null}
            tone="ok"
          />
        </Pressable>
      </MeasureList>

      {caption !== "" && (
        <Text
          className="font-sans text-[12px] leading-4 text-ink-soft"
          style={TABULAR}
          numberOfLines={1}
          maxFontSizeMultiplier={1.3}
        >
          {caption}
        </Text>
      )}

      <View className={`min-h-11 flex-row items-center ${single ? "justify-end" : "justify-between"}`}>
        {!single && (
        <TouchableOpacity
          onPress={onToggleExpanded}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityState={{ expanded }}
          accessibilityLabel={`${summary}, ${expanded ? "hide" : "show"}`}
          className="min-h-11 flex-row items-center gap-1.5"
        >
          <Ionicons name={expanded ? "chevron-down" : "chevron-forward"} size={14} color={palette.gold} />
          <Text className="font-sans-medium text-[13px] leading-5 text-ink">{summary}</Text>
        </TouchableOpacity>
        )}
        <TouchableOpacity
          onPress={onAddAllocation}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={`Add allocation to ${name}`}
          className="min-h-11 flex-row items-center gap-1"
        >
          <Ionicons name="add" size={16} color={palette.ink} />
          <Text className="font-sans-medium text-[13px] leading-5 text-ink">Add allocation</Text>
        </TouchableOpacity>
      </View>

      {expanded && !single && <AllocationList allocations={allocations} accountName={name} />}

      {notMineTotal > 0 && (
        <Text
          className="mb-1 px-1 font-sans text-[12px] leading-4 text-ink-soft"
          style={TABULAR}
          maxFontSizeMultiplier={1.3}
        >
          {formatRM(notMineTotal, { decimals: true })} belongs to others (not counted)
        </Text>
      )}
    </View>
  );
}
