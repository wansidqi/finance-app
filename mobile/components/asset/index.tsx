import { AddAssetModal } from "@/components/asset/add-asset";
import { ErrorModal } from "@/components/modal/error-modal";
import { useErrorModal } from "@/components/modal/useErrorModal";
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
import { AssetCategory, AssetInterface } from "@/interface/asset";
import { useCreateAsset, useGetAssets, useUpdateAsset } from "@/services/asset";
import { useGetLiabilities } from "@/services/liability";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import {
  LayoutChangeEvent,
  Modal,
  NativeScrollEvent,
  NativeSyntheticEvent,
  Pressable,
  ScrollView,
  Switch,
  Text,
  TextInput,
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

type PlatformGroup = {
  platform: string;
  entries: AssetInterface[];
  walletTotal: number;
  zakatableTotal: number;
  profitPercent: number | null;
};

type DisplayItem =
  | { type: "group"; total: number; group: PlatformGroup }
  | { type: "single"; total: number; asset: AssetInterface };

type CategorySection = {
  category: AssetCategory;
  total: number;
  zakatableTotal: number;
  items: DisplayItem[];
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

// Groups a set of assets (already scoped to one category) into platform
// groups (e.g. "TNG eWallet") and standalone entries for assets with no
// shared platform, sorted biggest total first.
function groupByPlatform(assets: AssetInterface[]): DisplayItem[] {
  const platformMap = new Map<string, AssetInterface[]>();
  const standalone: AssetInterface[] = [];

  for (const asset of assets) {
    const platform = asset.platform?.trim();
    if (platform) {
      if (!platformMap.has(platform)) platformMap.set(platform, []);
      platformMap.get(platform)!.push(asset);
    } else {
      standalone.push(asset);
    }
  }

  const groupItems: DisplayItem[] = Array.from(platformMap.entries()).map(
    ([platform, rawEntries]) => {
      // The platform's balance entry (platform_total set) always renders
      // first, since it's the figure people scan for before the breakdown.
      const entries = [...rawEntries].sort(
        (a, b) => Number(b.platform_total !== null) - Number(a.platform_total !== null),
      );
      const walletTotal = entries.reduce((sum, a) => sum + (a.price ?? 0), 0);
      const zakatableTotal = entries.reduce(
        (sum, a) => sum + (a.is_calculate ? (a.price ?? 0) : 0),
        0,
      );

      // Aggregate profit across entries that actually track a cost basis
      // (cash earmarks usually don't), instead of per-entry, since a
      // multi-entry platform's growth is a wallet-level story.
      let costBasisSum = 0;
      let priceForCostBasisSum = 0;
      for (const a of entries) {
        if (a.cost_basis && a.cost_basis > 0) {
          costBasisSum += a.cost_basis;
          priceForCostBasisSum += a.price ?? 0;
        }
      }
      const profitPercent =
        costBasisSum > 0 ? ((priceForCostBasisSum - costBasisSum) / costBasisSum) * 100 : null;

      return {
        type: "group",
        total: walletTotal,
        group: { platform, entries, walletTotal, zakatableTotal, profitPercent },
      };
    },
  );

  const singleItems: DisplayItem[] = standalone.map((asset) => ({
    type: "single",
    total: asset.price ?? 0,
    asset,
  }));

  return [...groupItems, ...singleItems].sort((a, b) => b.total - a.total);
}

export function Asset() {
  const { formatRM, hideAmounts, setHideAmounts } = useFormatRM();
  const { data: assets, isLoading } = useGetAssets();
  const { data: liabilities } = useGetLiabilities();
  const [heroW, setHeroW] = useState(0);
  const [heroPage, setHeroPage] = useState(0);
  const [modalVisible, setModalVisible] = useState(false);
  const [modalPlatform, setModalPlatform] = useState<string | undefined>();
  const [modalLinkId, setModalLinkId] = useState<number | undefined>();
  const [balanceGroup, setBalanceGroup] = useState<PlatformGroup | null>(null);
  const [collapsedCategories, setCollapsedCategories] = useState<Set<AssetCategory>>(new Set());
  const router = useRouter();
  const { mutate: updateAsset } = useUpdateAsset();

  const openAddModal = (platform?: string, linkId?: number) => {
    setModalPlatform(platform);
    setModalLinkId(linkId);
    setModalVisible(true);
  };

  const sections = useMemo<CategorySection[]>(() => {
    if (!assets) return [];

    const categoryMap = new Map<AssetCategory, AssetInterface[]>();
    for (const asset of assets) {
      if (!categoryMap.has(asset.category)) categoryMap.set(asset.category, []);
      categoryMap.get(asset.category)!.push(asset);
    }

    const result: CategorySection[] = Array.from(categoryMap.entries()).map(
      ([category, categoryAssets]) => {
        const total = categoryAssets.reduce((sum, a) => sum + (a.price ?? 0), 0);
        const zakatableTotal = categoryAssets.reduce(
          (sum, a) => sum + (a.is_calculate ? (a.price ?? 0) : 0),
          0,
        );
        return {
          category,
          total,
          zakatableTotal,
          items: groupByPlatform(categoryAssets),
        };
      },
    );

    return result.sort((a, b) => b.total - a.total);
  }, [assets]);

  const totalZakatable = sections.reduce((sum, s) => sum + s.zakatableTotal, 0);
  const totalExcluded = sections.reduce((sum, s) => sum + (s.total - s.zakatableTotal), 0);
  const totalLiabilities = (liabilities ?? []).reduce((sum, l) => sum + (l.total_balance ?? 0), 0);
  const netWorth = totalZakatable - totalLiabilities;

  const categoryZakatableTotals = useMemo(() => {
    const totals: Record<AssetCategory, number> = { CASH: 0, GOLD: 0, CRYPTO: 0, STOCK: 0 };
    for (const s of sections) totals[s.category] = s.zakatableTotal;
    return totals;
  }, [sections]);

  const distPercent = (category: AssetCategory) =>
    totalZakatable > 0 ? (categoryZakatableTotals[category] / totalZakatable) * 100 : 0;

  const categoryEntryCounts = useMemo(() => {
    const counts: Record<AssetCategory, number> = { CASH: 0, GOLD: 0, CRYPTO: 0, STOCK: 0 };
    for (const a of assets ?? []) counts[a.category] = (counts[a.category] ?? 0) + 1;
    return counts;
  }, [assets]);

  // One scale for every holding bar, so lengths compare across platforms.
  const maxHolding = useMemo(
    () => Math.max(...(assets ?? []).map((a) => a.price ?? 0), 1) * 1.15,
    [assets],
  );

  const toggleCalculate = (asset: AssetInterface) => {
    haptic.select();
    updateAsset({ id: asset.id, is_calculate: !asset.is_calculate });
  };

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

  const showHero = !isLoading && sections.length > 0;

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
          <IconButton icon="add" label="Add asset" onPress={() => openAddModal()} />
        </>
      }
    >
      <ScrollView
        contentContainerStyle={{ paddingHorizontal: CONTENT_INSET, paddingTop: 8, paddingBottom: DOCK_CLEARANCE }}
        showsVerticalScrollIndicator={false}
      >
        {isLoading ? (
          <AssetSkeletonLoader />
        ) : sections.length > 0 ? (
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
                          {totalExcluded > 0
                            ? `${formatRM(totalExcluded, { decimals: true })} held for others is not counted.`
                            : "Everything you hold is counted."}
                        </Text>
                      </View>
                    </ScrollView>
                  )}
                </View>
              </Plate>
            )}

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
                  const value = categoryZakatableTotals[category];
                  const percent = totalZakatable > 0 ? (value / totalZakatable) * 100 : 0;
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

            <View className="mb-2 mt-7 flex-row items-center justify-between">
              <Text className="font-sans-semibold text-[17px] leading-6 text-ink-bright">Holdings</Text>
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
                        {section.items.map((item, index) => {
                          const last = index === section.items.length - 1;
                          return item.type === "group" ? (
                            <PlatformGroupBlock
                              key={`group-${item.group.platform}`}
                              group={item.group}
                              max={maxHolding}
                              totalZakatable={totalZakatable}
                              onToggle={toggleCalculate}
                              onPressEntry={goToDetail}
                              onAdd={() => openAddModal(item.group.platform)}
                              onUpdateBalance={
                                item.group.entries.length > 1 ? () => setBalanceGroup(item.group) : undefined
                              }
                              last={last}
                            />
                          ) : (
                            <View key={`single-${item.asset.id}`} style={last ? undefined : RULE}>
                              <AssetRow
                                asset={item.asset}
                                max={maxHolding}
                                totalZakatable={totalZakatable}
                                onToggle={() => toggleCalculate(item.asset)}
                                onPress={() => goToDetail(item.asset.id)}
                                onAdd={() => openAddModal(item.asset.name, item.asset.id)}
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
          </View>
        ) : (
          <Plate>
            <Text className="font-sans text-[15px] leading-[22px] text-ink-soft">
              Cash, gold, crypto and stock you add will appear here.
            </Text>
            <View className="mt-3">
              <SilverButton label="Add an asset" variant="secondary" onPress={() => openAddModal()} />
            </View>
          </Plate>
        )}
      </ScrollView>

      <AddAssetModal
        visible={modalVisible}
        onClose={() => setModalVisible(false)}
        initialPlatform={modalPlatform}
        linkAssetId={modalLinkId}
      />

      <UpdateBalanceModal
        visible={!!balanceGroup}
        group={balanceGroup}
        onClose={() => setBalanceGroup(null)}
      />
    </ScreenFrame>
  );
}

function UpdateBalanceModal({
  visible,
  group,
  onClose,
}: {
  visible: boolean;
  group: PlatformGroup | null;
  onClose: () => void;
}) {
  const [totalInput, setTotalInput] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const { mutateAsync: createAsset } = useCreateAsset();
  const { mutateAsync: updateAsset } = useUpdateAsset();
  const { error, isVisible, hideError, showError } = useErrorModal();

  const catchAll = group?.entries.find((a) => a.platform_total !== null);

  useEffect(() => {
    if (!visible) return;
    setTotalInput(catchAll ? String(catchAll.platform_total) : "");
  }, [visible, catchAll?.id]);

  if (!group) return null;

  const handleSave = async () => {
    const amount = Number(totalInput);
    if (!totalInput || Number.isNaN(amount)) return;

    try {
      setIsSaving(true);
      if (catchAll) {
        await updateAsset({ id: catchAll.id, platform_total: amount });
      } else {
        await createAsset({
          category: group.entries[0].category,
          platform: group.platform,
          name: "Balance",
          platform_total: amount,
          is_calculate: true,
        });
      }
      onClose();
    } catch (err: any) {
      showError(
        err?.response?.data ?? {
          message: err?.message ?? "Failed to update balance",
        },
      );
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="fade">
      <ErrorModal visible={isVisible} error={error} onClose={hideError} />
      <View className="flex-1 items-center justify-center px-6" style={{ backgroundColor: palette.scrim }}>
        <Plate padded={false} radius={14} className="w-full">
          <View className="p-6">
            <Text className="mb-1 font-sans-semibold text-[17px] leading-6 text-ink-bright">
              Update {group.platform} balance
            </Text>
            <Text className="mb-4 font-sans text-[14px] leading-5 text-ink-soft">
              Enter this platform&apos;s real total (e.g., what the app shows today). The difference from your
              other entries here is tracked automatically, so there is no need to edit them by hand.
            </Text>
            <TextInput
              value={totalInput}
              onChangeText={setTotalInput}
              keyboardType="decimal-pad"
              placeholder="0.00"
              placeholderTextColor={palette.inkFaint}
              autoFocus
              className="mb-4 min-h-[48px] rounded-xl border border-ink-soft bg-ground px-3 font-sans text-[15px] leading-[22px] text-ink focus:border-verdigris-lt"
              style={TABULAR}
            />
            <View className="gap-3">
              <SilverButton
                label={isSaving ? "Saving..." : "Save"}
                variant="primary"
                full
                disabled={isSaving || !totalInput}
                onPress={handleSave}
              />
              <SilverButton label="Cancel" variant="secondary" full onPress={onClose} />
            </View>
          </View>
        </Plate>
      </View>
    </Modal>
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
  const hasExcluded = section.zakatableTotal !== section.total;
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
          {formatRM(section.zakatableTotal)}
        </Text>
        {hasExcluded && (
          <Text
            className="font-sans text-[12px] leading-4 text-ink-soft"
            style={TABULAR}
            maxFontSizeMultiplier={1.3}
          >
            +{formatRM(section.total - section.zakatableTotal)} excluded
          </Text>
        )}
      </View>
    </TouchableOpacity>
  );
}

function PlatformGroupBlock({
  group,
  max,
  totalZakatable,
  onToggle,
  onPressEntry,
  onAdd,
  onUpdateBalance,
  last,
}: {
  group: PlatformGroup;
  max: number;
  totalZakatable: number;
  onToggle: (asset: AssetInterface) => void;
  onPressEntry: (id: number) => void;
  onAdd: () => void;
  onUpdateBalance?: () => void;
  last?: boolean;
}) {
  const { formatRM } = useFormatRM();
  const hasExcluded = group.zakatableTotal !== group.walletTotal;

  return (
    <View style={last ? undefined : RULE}>
      {/* Group header */}
      <View className="flex-row items-center justify-between pt-3.5">
        <View className="flex-1 pr-2">
          <Text className="font-sans-semibold text-[15px] leading-5 text-ink">{group.platform}</Text>
          <Text className="mt-0.5 font-sans text-[12px] leading-4 text-ink-soft" maxFontSizeMultiplier={1.3}>
            {group.entries.length} {group.entries.length > 1 ? "entries" : "entry"}
          </Text>
        </View>
        {onUpdateBalance && (
          <TouchableOpacity
            onPress={onUpdateBalance}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={`Update ${group.platform} balance`}
            className="h-11 w-11 items-center justify-center"
          >
            <Ionicons name="sync" size={18} color={palette.ink} />
          </TouchableOpacity>
        )}
        <TouchableOpacity
          onPress={onAdd}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={`Add entry to ${group.platform}`}
          className="h-11 w-11 items-center justify-center"
        >
          <Ionicons name="add" size={20} color={palette.ink} />
        </TouchableOpacity>
        <View className="items-end">
          <Text className="font-sans-semibold text-[15px] leading-5 text-ink" style={TABULAR}>
            {formatRM(group.zakatableTotal)}
          </Text>
          {group.profitPercent !== null && (
            <Text className="font-sans text-[12px] leading-4 text-ink-soft" style={TABULAR} maxFontSizeMultiplier={1.3}>
              {group.profitPercent >= 0 ? "+" : "−"}
              {Math.abs(group.profitPercent).toFixed(1)}%
            </Text>
          )}
          {hasExcluded && (
            <Text className="font-sans text-[12px] leading-4 text-ink-soft" style={TABULAR} maxFontSizeMultiplier={1.3}>
              +{formatRM(group.walletTotal - group.zakatableTotal)} excluded
            </Text>
          )}
        </View>
      </View>

      {/* Entries */}
      {group.entries.map((asset) => (
        <AssetRow
          key={asset.id}
          asset={asset}
          max={max}
          totalZakatable={totalZakatable}
          onToggle={() => onToggle(asset)}
          onPress={() => onPressEntry(asset.id)}
          showProfit={group.entries.length <= 1}
        />
      ))}
    </View>
  );
}

function AssetRow({
  asset,
  max,
  totalZakatable,
  onToggle,
  onPress,
  onAdd,
  showProfit = true,
}: {
  asset: AssetInterface;
  max: number;
  totalZakatable: number;
  onToggle: () => void;
  onPress: () => void;
  onAdd?: () => void;
  // False when this row lives in a multi-entry platform group: profit
  // is shown once, aggregated, on the group header instead.
  showProfit?: boolean;
}) {
  const { formatRM } = useFormatRM();
  const { name, quantity, price, unit, note, cost_basis, is_calculate, platform_total, goal } = asset;

  const profitPercent =
    showProfit && cost_basis && cost_basis > 0 && price !== null
      ? ((price - cost_basis) / cost_basis) * 100
      : null;

  const goalPercent = goal && goal > 0 && price !== null ? (price / goal) * 100 : null;

  const share = is_calculate && price !== null && totalZakatable > 0 ? (price / totalZakatable) * 100 : null;

  const caption = [
    quantity !== null ? `${quantity} ${unit}` : null,
    profitPercent !== null ? `${profitPercent >= 0 ? "+" : "−"}${Math.abs(profitPercent).toFixed(1)}%` : null,
    platform_total !== null ? "Auto-tracked" : null,
    note || null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <View className="pb-1.5 pt-1.5" style={!is_calculate ? { opacity: 0.7 } : undefined}>
      <MeasureList max={max}>
        <Pressable
          onPress={onPress}
          accessibilityRole="button"
          accessibilityLabel={`${name}, ${price !== null ? formatRM(price) : "no value"}`}
          style={({ pressed }) => ({ opacity: pressed ? PRESSED_OPACITY : 1 })}
        >
          <MeasureRow
            label={name}
            status={price !== null ? formatRM(price) : "N/A"}
            value={price ?? 0}
            distance={share !== null ? `${share.toFixed(1)}%` : is_calculate ? null : "Excluded"}
            tone={is_calculate ? "ok" : "plain"}
          />
        </Pressable>
      </MeasureList>

      <View className="min-h-11 flex-row items-center">
        <Text
          className="flex-1 pr-2 font-sans text-[12px] leading-4 text-ink-soft"
          style={TABULAR}
          numberOfLines={1}
          maxFontSizeMultiplier={1.3}
        >
          {caption}
        </Text>
        {onAdd && (
          <TouchableOpacity
            onPress={onAdd}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={`Add entry linked to ${name}`}
            className="mr-1 h-11 w-11 items-center justify-center"
          >
            <Ionicons name="add" size={20} color={palette.ink} />
          </TouchableOpacity>
        )}
        <Switch
          key={`${asset.id}-${is_calculate}`}
          value={is_calculate}
          onValueChange={onToggle}
          accessibilityLabel={`Count ${name} in total`}
          trackColor={{ false: palette.trackOff, true: palette.verdigris }}
          thumbColor={palette.ink}
        />
      </View>

      {goalPercent !== null && (
        <MeasureList max={Math.max(price ?? 0, goal!) * 1.15} nisab={goal} showMarker={false}>
          <MeasureRow
            label="Goal"
            status={formatRM(goal!)}
            value={price ?? 0}
            amount={formatRM(price ?? 0)}
            distance={`${Math.round(goalPercent)}%`}
            tone={goalPercent >= 100 ? "gold" : "plain"}
          />
        </MeasureList>
      )}
    </View>
  );
}
