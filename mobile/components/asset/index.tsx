import { AddAssetModal } from "@/components/asset/add-asset";
import { AccountCarousel, AccountCardData } from "@/components/asset/account-carousel";
import { AccountList } from "@/components/asset/account-list";
import { AccountActivity } from "@/components/asset/account-activity";
import { DueRepeats } from "@/components/transactions/repeats";
import { AddTransactionModal } from "@/components/transactions/add-transaction-modal";
import { TransactionInterface } from "@/interface/transaction";
import { Ionicons } from "@expo/vector-icons";
import { EditAmountFlow } from "@/components/asset/edit-amount";
import { ReorderAccountsSheet } from "@/components/asset/reorder-accounts-sheet";
import { DevTools } from "@/components/dev/dev-tools";
import { SeedButton } from "@/components/dev/seed-button";
import { SkeletonButton } from "@/components/dev/skeleton-button";
import { WipeButton } from "@/components/dev/wipe-button";
import { IconButton } from "@/components/silver/icon-button";
import { PageAddButton } from "@/components/silver/page-add";
import { Plate } from "@/components/silver/plate";
import { DOCK_CLEARANCE, ScreenFrame } from "@/components/silver/screen-frame";
import { SilverButton } from "@/components/silver/silver-button";
import { VerdictFigure } from "@/components/silver/verdict-figure";
import { duration, easeOut } from "@/constants/motion";
import { categoryColor, CONTENT_INSET, palette } from "@/constants/palette";
import { useFormatRM } from "@/hooks/use-format-rm";
import { useDestinationNav } from "@/hooks/use-destination-nav";
import { AssetAllocation, AssetCategory } from "@/interface/asset";
import { useGetAllAllocations, useGetAssets } from "@/services/asset";
import { useGetLiabilities } from "@/services/liability";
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

type CategorySection = {
  category: AssetCategory;
  total: number;
  zakatableTotal: number;
  notMineTotal: number;
  count: number;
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
const HERO_PAGES = ["Net worth", "Total assets", "Distribution"];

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
  const [previewSkeleton, setPreviewSkeleton] = useState(false);
  const [heroW, setHeroW] = useState(0);
  const [heroPage, setHeroPage] = useState(0);
  const [modalVisible, setModalVisible] = useState(false);
  const [amountTarget, setAmountTarget] = useState<{ id: number; name: string } | null>(null);
  const [accountView, setAccountView] = useState<"card" | "list">("card");
  const [reorderVisible, setReorderVisible] = useState(false);
  // The account in front of the card stack, whose transactions show below it.
  const [frontIndex, setFrontIndex] = useState(0);
  // Kept while the sheet closes, so it doesn't turn into "Add transaction" on the way out.
  const [editingTxn, setEditingTxn] = useState<TransactionInterface | null>(null);
  const [editVisible, setEditVisible] = useState(false);
  const amountAllocations = useMemo(
    () => (allocationRows ?? []).filter((r) => r.asset_id === amountTarget?.id),
    [allocationRows, amountTarget?.id],
  );
  const router = useRouter();
  const nav = useDestinationNav();

  const openAddModal = () => setModalVisible(true);

  const sections = useMemo<CategorySection[]>(() => {
    const byCategory = new Map<AssetCategory, CategorySection>();
    for (const row of allocationRows ?? []) {
      let section = byCategory.get(row.category);
      if (!section) {
        section = { category: row.category, total: 0, zakatableTotal: 0, notMineTotal: 0, count: 0 };
        byCategory.set(row.category, section);
      }
      if (row.is_mine) {
        section.total += row.amount;
        if (row.is_zakatable) section.zakatableTotal += row.amount;
        section.count += 1;
      } else {
        section.notMineTotal += row.amount;
      }
    }
    return [...byCategory.values()].sort((a, b) => b.total - a.total);
  }, [allocationRows]);

  // One card per account, in the order the user set (accounts not placed yet follow, oldest first).
  const accountCards = useMemo<AccountCardData[]>(() => {
    const byAccount = new Map<number, AllocationRow[]>();
    for (const row of allocationRows ?? []) {
      const list = byAccount.get(row.asset_id);
      if (list) list.push(row);
      else byAccount.set(row.asset_id, [row]);
    }
    return [...(assets ?? [])]
      .sort(
        (a, b) =>
          (a.sort_order ?? Number.MAX_SAFE_INTEGER) - (b.sort_order ?? Number.MAX_SAFE_INTEGER) ||
          String(a.created_at).localeCompare(String(b.created_at)) ||
          a.id - b.id,
      )
      .map((account) => {
        const list = byAccount.get(account.id) ?? [];
        const mine = list.filter((a) => a.is_mine);
        const tracked = mine.filter((a) => a.cost_basis !== null && a.cost_basis > 0);
        const cost = tracked.reduce((sum, a) => sum + (a.cost_basis ?? 0), 0);
        const value = tracked.reduce((sum, a) => sum + a.amount, 0);
        return {
          assetId: account.id,
          name: account.name,
          platform: account.platform,
          total: mine.reduce((sum, a) => sum + a.amount, 0),
          zakatableTotal: mine.reduce((sum, a) => sum + (a.is_zakatable ? a.amount : 0), 0),
          notMineTotal: list.reduce((sum, a) => sum + (a.is_mine ? 0 : a.amount), 0),
          profitPercent: cost > 0 ? ((value - cost) / cost) * 100 : null,
          allocationCount: list.length,
          categories: [...new Set(mine.map((a) => a.category))],
        };
      });
  }, [assets, allocationRows]);

  const totalMine = sections.reduce((sum, s) => sum + s.total, 0);
  const totalZakatable = sections.reduce((sum, s) => sum + s.zakatableTotal, 0);
  const totalNotZakatable = totalMine - totalZakatable;
  const totalNotMine = sections.reduce(
    (sum, s) => sum + s.notMineTotal,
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

  const frontCard = accountCards[Math.min(frontIndex, accountCards.length - 1)];
  const openTransaction = (txn: TransactionInterface) => {
    setEditingTxn(txn);
    setEditVisible(true);
  };

  const goToDetail = (assetId: number) =>
    router.push({
      pathname: "/asset/[id]",
      params: { id: String(assetId) },
    });

  const loading = isLoading || allocationsLoading || previewSkeleton;
  const hasAnything = accountCards.length > 0;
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
          <DevTools>
            <SkeletonButton active={previewSkeleton} onToggle={() => setPreviewSkeleton((v) => !v)} />
            <SeedButton />
            <WipeButton />
          </DevTools>
          <PageAddButton label="Add asset" onPress={openAddModal} />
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
                      accessibilityLabel="Net worth, total assets and distribution. Swipe for more."
                    >
                      <View style={{ width: heroW, justifyContent: "center" }}>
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
                      <View style={{ width: heroW, justifyContent: "center" }}>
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
                      <View style={{ width: heroW, justifyContent: "center" }}>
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
                            const percent = distPercent(category);
                            return (
                              <View
                                key={category}
                                className="flex-row items-center py-2"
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
                                  {formatRM(categoryTotals[category], { decimals: true })}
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
                      </View>
                    </ScrollView>
                  )}
                </View>
              </Plate>
            )}

            <DueRepeats className="mt-7" />

            <View className="mb-2 mt-7 flex-row items-center justify-between">
              <Text className="font-sans-semibold text-[17px] leading-6 text-ink-bright">Accounts</Text>
              <View className="flex-row items-center gap-2">
              {accountCards.length > 1 && (
                <IconButton icon="swap-vertical-outline" label="Reorder accounts" onPress={() => setReorderVisible(true)} />
              )}
              <View
                className="flex-row rounded-full p-0.5"
                style={{ borderWidth: 1, borderColor: palette.hairline }}
                accessibilityRole="tablist"
              >
                {(["card", "list"] as const).map((mode) => {
                  const active = accountView === mode;
                  return (
                    <Pressable
                      key={mode}
                      onPress={() => {
                        setAccountView(mode);
                        // The card stack starts again at its first account.
                        setFrontIndex(0);
                      }}
                      accessibilityRole="tab"
                      accessibilityState={{ selected: active }}
                      accessibilityLabel={mode === "card" ? "Card view" : "List view"}
                      className="items-center justify-center rounded-full px-3 py-1"
                      style={active ? { backgroundColor: palette.gold } : undefined}
                    >
                      <Ionicons
                        name={mode === "card" ? "albums-outline" : "list-outline"}
                        size={16}
                        color={active ? "#000" : palette.ink}
                      />
                    </Pressable>
                  );
                })}
              </View>
              </View>
            </View>
            {accountView === "card" ? (
              <>
                <AccountCarousel
                  cards={accountCards}
                  onOpen={goToDetail}
                  onEditAmount={(card) => setAmountTarget({ id: card.assetId, name: card.name })}
                  onIndexChange={setFrontIndex}
                />
                {frontCard && (
                  <AccountActivity
                    assetId={frontCard.assetId}
                    accountName={frontCard.name}
                    onOpen={openTransaction}
                    onViewAll={() => nav.open("activity")}
                  />
                )}
              </>
            ) : (
              <AccountList
                cards={accountCards}
                onOpen={goToDetail}
                onEditAmount={(card) => setAmountTarget({ id: card.assetId, name: card.name })}
              />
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

      <ReorderAccountsSheet
        visible={reorderVisible}
        onClose={() => {
          setReorderVisible(false);
          // The stack starts again at its (new) first account.
          setFrontIndex(0);
        }}
        accounts={accountCards.map((c) => ({ id: c.assetId, name: c.name }))}
      />

      <AddAssetModal visible={modalVisible} onClose={() => setModalVisible(false)} />

      <AddTransactionModal visible={editVisible} onClose={() => setEditVisible(false)} transaction={editingTxn} />

      <EditAmountFlow
        visible={!!amountTarget}
        onClose={() => setAmountTarget(null)}
        asset={{ id: amountTarget?.id ?? 0, name: amountTarget?.name ?? "" }}
        allocations={amountAllocations}
      />
    </ScreenFrame>
  );
}
