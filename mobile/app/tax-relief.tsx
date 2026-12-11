import { AllDevTools } from "@/components/dev/all-dev-tools";
import { DevTools } from "@/components/dev/dev-tools";
import { TaxReliefSkeletonLoader } from "@/components/tax-relief/skeleton-loader";
import { HeroCard } from "@/components/silver/hero-card";
import { MoneyInput } from "@/components/silver/money-input";
import { IconButton } from "@/components/silver/icon-button";
import { Plate } from "@/components/silver/plate";
import { ScreenFrame } from "@/components/silver/screen-frame";
import { PushedScreen } from "@/components/silver/screen-mode";
import { SilverButton } from "@/components/silver/silver-button";
import { VerdictFigure } from "@/components/silver/verdict-figure";
import { MeasureList, MeasureRow } from "@/components/silver/measure";
import { haptic, PRESSED_OPACITY } from "@/constants/motion";
import { CONTENT_INSET, palette } from "@/constants/palette";
import { useFormatRM } from "@/hooks/use-format-rm";
import { TAX_RELIEF_CATEGORY_LABELS, TaxReliefCategoryKey } from "@/interface/tax-relief";
import { shouldRunScheduledCheck } from "@/local/lhdn-relief-sync-service";
import {
  useApplyLhdnSyncDiffs,
  useDismissLhdnSyncDiffs,
  useGetReliefSummary,
  useGetReliefTransactions,
  useLhdnSyncState,
  useRunLhdnSync,
  useUpdateCap,
} from "@/services/tax-relief";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { Directory, File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import { useEffect, useRef, useState } from "react";
import { Modal, ScrollView, Text, TouchableOpacity, View } from "react-native";

const EXPORT_DIR = new Directory(Paths.cache, "tax-relief-export");

function csvEscape(value: string): string {
  return `"${value.replace(/"/g, '""')}"`;
}

export default function TaxReliefRoute() {
  return (
    <PushedScreen>
      <TaxReliefScreen />
    </PushedScreen>
  );
}

export function TaxReliefScreen() {
  const router = useRouter();
  const { formatRM, hideAmounts, setHideAmounts } = useFormatRM();
  const [year, setYear] = useState(new Date().getFullYear());
  const [editingCategory, setEditingCategory] = useState<TaxReliefCategoryKey | null>(null);
  const [capInput, setCapInput] = useState("");
  const [isExporting, setIsExporting] = useState(false);

  const { data: summary = [], isLoading } = useGetReliefSummary(year);
  const [previewSkeleton, setPreviewSkeleton] = useState(false);
  const loading = isLoading || previewSkeleton;
  const { mutateAsync: updateCap, isPending: isSavingCap } = useUpdateCap(year);
  // Only fetched lazily on export — no need to hold every transaction detail
  // in memory just to render the category summary list above.
  const { refetch: fetchTransactions } = useGetReliefTransactions(year);

  const { data: syncState } = useLhdnSyncState();
  const { mutateAsync: runLhdnSync, isPending: isSyncing } = useRunLhdnSync(year);
  const { mutateAsync: applyLhdnDiffs, isPending: isApplyingDiffs } = useApplyLhdnSyncDiffs(year);
  const { mutateAsync: dismissLhdnDiffs } = useDismissLhdnSyncDiffs();
  const [showSyncModal, setShowSyncModal] = useState(false);
  const [selectedDiffs, setSelectedDiffs] = useState<Set<TaxReliefCategoryKey>>(new Set());
  // Fires at most once per mount — the scheduled quarterly check, run silently
  // in the background. Failures just sit in syncState.lastError for the
  // manual "Check now" path to retry; they never interrupt this screen.
  const ranScheduledCheck = useRef(false);

  useEffect(() => {
    if (ranScheduledCheck.current) return;
    ranScheduledCheck.current = true;
    shouldRunScheduledCheck().then((due) => {
      if (due) runLhdnSync().catch(() => {});
    });
  }, [runLhdnSync]);

  const pendingDiffs = syncState?.pendingDiffs ?? [];
  const unmatched = syncState?.unmatched ?? [];
  const lastError = syncState?.lastError ?? null;

  const openSyncModal = () => {
    setSelectedDiffs(new Set(pendingDiffs.map((d) => d.category_key)));
    setShowSyncModal(true);
  };

  const toggleDiffSelected = (key: TaxReliefCategoryKey) => {
    haptic.select();
    setSelectedDiffs((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const handleApplySelectedDiffs = async () => {
    await applyLhdnDiffs(Array.from(selectedDiffs));
    haptic.success();
    setShowSyncModal(false);
  };

  const handleDismissDiffs = async () => {
    await dismissLhdnDiffs();
    setShowSyncModal(false);
  };

  const totalClaimed = summary.reduce((sum, s) => sum + s.claimed, 0);
  const totalCap = summary.reduce((sum, s) => sum + s.cap, 0);

  const openEditCap = (categoryKey: TaxReliefCategoryKey, currentCap: number) => {
    setEditingCategory(categoryKey);
    setCapInput(String(currentCap));
  };

  const handleSaveCap = async () => {
    if (!editingCategory) return;
    const amount = Number(capInput);
    if (!amount || amount <= 0) return;
    await updateCap({ categoryKey: editingCategory, capAmount: amount });
    haptic.success();
    setEditingCategory(null);
  };

  const handleExport = async () => {
    setIsExporting(true);
    try {
      const { data: transactions = [] } = await fetchTransactions();

      const lines: string[] = [];
      lines.push(`Tax Relief Evidence — YA${year}`);
      lines.push("");
      lines.push("Category,Claimed,Cap,Remaining");
      for (const s of summary) {
        lines.push([csvEscape(s.label), s.claimed, s.cap, s.remaining].join(","));
      }
      lines.push("");
      lines.push("Category,Date,Description,Amount,Receipts Attached");
      for (const t of transactions) {
        lines.push(
          [
            csvEscape(t.category_label),
            new Date(t.occurred_at).toLocaleDateString("en-MY"),
            csvEscape(t.description ?? t.note ?? ""),
            t.amount,
            t.receipt_count,
          ].join(","),
        );
      }

      if (!EXPORT_DIR.exists) EXPORT_DIR.create({ intermediates: true, idempotent: true });
      const file = new File(EXPORT_DIR, `TaxRelief-YA${year}.csv`);
      if (file.exists) file.delete();
      file.write(lines.join("\n"));

      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(file.uri, { mimeType: "text/csv" });
      }
    } finally {
      setIsExporting(false);
    }
  };

  const inputClass =
    "min-h-[48px] rounded-xl border border-ink-soft bg-ground px-3 font-sans text-[15px] leading-[22px] text-ink focus:border-verdigris-lt";
  const rule = { borderBottomWidth: 1, borderBottomColor: palette.hairlineSoft } as const;

  return (
    <ScreenFrame
      title="Tax relief"
      onBack={() => router.back()}
      dock={false}
      right={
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
      }
    >
      <ScrollView
        contentContainerStyle={{ paddingHorizontal: CONTENT_INSET, paddingTop: 8, paddingBottom: 40 }}
        showsVerticalScrollIndicator={false}
      >
        {/* Headline: total claimed against all caps. */}
        {loading ? (
          <TaxReliefSkeletonLoader part="hero" />
        ) : (
          <HeroCard>
            <Text className="font-sans-medium text-[14px] leading-5 text-ink">Total claimed</Text>
            <View className="mt-1">
              <VerdictFigure amount={formatRM(totalClaimed, { decimals: true })} />
            </View>
            <Text
              className="mt-3 font-sans text-[14px] leading-5 text-ink"
              style={{ fontVariant: ["tabular-nums"] }}
            >
              of {formatRM(totalCap, { decimals: true })} across all categories
            </Text>
          </HeroCard>
        )}

        {/* Year, export and LHDN check, grouped in one card. */}
        <Plate className="mt-6">
        <View className="flex-row items-center justify-between pb-3" style={rule}>
          <TouchableOpacity
            activeOpacity={PRESSED_OPACITY}
            onPress={() => setYear((y) => y - 1)}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Previous year"
            className="h-11 w-11 items-center justify-center"
          >
            <Ionicons name="chevron-back" size={20} color={palette.gold} />
          </TouchableOpacity>
          <Text className="flex-1 text-center font-sans-semibold text-[17px] leading-6 text-ink-bright" style={{ fontVariant: ["tabular-nums"] }}>
            YA{year}
          </Text>
          <TouchableOpacity
            activeOpacity={PRESSED_OPACITY}
            onPress={() => setYear((y) => y + 1)}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Next year"
            className="h-11 w-11 items-center justify-center"
          >
            <Ionicons name="chevron-forward" size={20} color={palette.gold} />
          </TouchableOpacity>
        </View>

        <View className="pt-4">
          <SilverButton
            label={isExporting ? "Preparing export..." : "Export evidence (CSV)"}
            variant="secondary"
            full
            disabled={isExporting}
            onPress={handleExport}
          />

          {lastError ? (
            <TouchableOpacity
              activeOpacity={PRESSED_OPACITY}
              onPress={() => runLhdnSync()}
              disabled={isSyncing}
              accessibilityRole="button"
              accessibilityLabel="Retry LHDN check"
              className="min-h-11 flex-row items-center gap-2 py-2"
              style={rule}
            >
              <Ionicons name="cloud-offline-outline" size={18} color={palette.ember} />
              <Text className="flex-1 font-sans text-[14px] leading-5 text-ember">
                Couldn&apos;t check LHDN ({lastError}). Tap to retry.
              </Text>
            </TouchableOpacity>
          ) : pendingDiffs.length > 0 ? (
            <TouchableOpacity
              activeOpacity={PRESSED_OPACITY}
              onPress={openSyncModal}
              accessibilityRole="button"
              accessibilityLabel="Review LHDN relief updates"
              className="min-h-11 flex-row items-center gap-2 py-2"
              style={rule}
            >
              <Ionicons name="alert-circle-outline" size={18} color={palette.verdigrisLt} />
              <Text className="flex-1 font-sans text-[14px] leading-5 text-ink">
                LHDN may have updated {pendingDiffs.length}{" "}
                {pendingDiffs.length === 1 ? "relief category" : "relief categories"}. Tap to review.
              </Text>
              <Ionicons name="chevron-forward" size={16} color={palette.gold} />
            </TouchableOpacity>
          ) : unmatched.length > 0 ? (
            <TouchableOpacity
              activeOpacity={PRESSED_OPACITY}
              onPress={openSyncModal}
              accessibilityRole="button"
              accessibilityLabel="Review unverified relief categories"
              className="min-h-11 flex-row items-center gap-2 py-2"
              style={rule}
            >
              <Ionicons name="help-circle-outline" size={18} color={palette.inkSoft} />
              <Text className="flex-1 font-sans text-[14px] leading-5 text-ink">
                Couldn&apos;t verify {unmatched.length} relief {unmatched.length === 1 ? "category" : "categories"} on
                LHDN&apos;s page. Tap to review.
              </Text>
              <Ionicons name="chevron-forward" size={16} color={palette.inkSoft} />
            </TouchableOpacity>
          ) : null}

          <TouchableOpacity
            activeOpacity={PRESSED_OPACITY}
            onPress={() => runLhdnSync()}
            disabled={isSyncing}
            accessibilityRole="button"
            accessibilityLabel="Check LHDN for relief updates"
            className="mb-2 mt-1 min-h-11 flex-row items-center gap-2"
          >
            <Ionicons name="cloud-download-outline" size={16} color={palette.gold} />
            <Text className="flex-1 font-sans text-[14px] leading-5 text-ink-soft">
              {isSyncing
                ? "Checking hasil.gov.my..."
                : syncState?.lastCheckedAt
                  ? `Last checked LHDN ${new Date(syncState.lastCheckedAt).toLocaleDateString("en-MY")} · Check now`
                  : "Check LHDN for relief updates"}
            </Text>
          </TouchableOpacity>
        </View>
        </Plate>

        <>
          <Text className="mb-1 mt-7 font-sans-semibold text-[17px] leading-6 text-ink-bright">Relief categories</Text>
          <Text className="mb-3 font-sans text-[12px] leading-4 text-ink-faint" maxFontSizeMultiplier={1.3}>
            Each bar is what you claimed. Teal is within that category&apos;s cap; gold is the amount over it. Tap one to edit its cap.
          </Text>
          {loading ? (
            <TaxReliefSkeletonLoader part="categories" />
          ) : (
            <Plate>
              {summary.map((s, i) => (
                <TouchableOpacity
                  key={s.category_key}
                  activeOpacity={PRESSED_OPACITY}
                  onPress={() => openEditCap(s.category_key, s.cap)}
                  accessibilityRole="button"
                  accessibilityLabel={`Edit cap for ${s.label}`}
                  className="py-1"
                  style={i === summary.length - 1 ? undefined : rule}
                >
                  <MeasureList max={Math.max(s.cap, s.claimed, 1) * 1.15} nisab={s.cap} showMarker={false}>
                    <MeasureRow
                      label={s.label.length > 26 ? `${s.label.slice(0, 25).trimEnd()}…` : s.label}
                      status={`Cap ${formatRM(s.cap, { decimals: true })}`}
                      value={s.claimed}
                      amount={formatRM(s.claimed, { decimals: true })}
                      distance={
                        s.over_cap
                          ? `${formatRM(s.claimed - s.cap, { decimals: true })} over`
                          : `${formatRM(s.remaining, { decimals: true })} left`
                      }
                      tone={s.over_cap ? "gold" : "ok"}
                      index={i}
                    />
                  </MeasureList>
                  {s.over_cap && (
                    <Text
                      className="pb-1 font-sans-semibold text-[12px] leading-4 text-ember"
                      maxFontSizeMultiplier={1.3}
                    >
                      Over cap
                    </Text>
                  )}
                </TouchableOpacity>
              ))}
            </Plate>
          )}
        </>
      </ScrollView>

      <Modal visible={editingCategory != null} transparent animationType="fade" onRequestClose={() => setEditingCategory(null)}>
        <View className="flex-1 items-center justify-center px-6" style={{ backgroundColor: palette.scrim }}>
          <Plate padded={false} className="w-full">
            <View className="p-6">
              <Text className="mb-1 font-sans-semibold text-[17px] leading-6 text-ink-bright">Edit cap</Text>
              <Text className="mb-4 font-sans text-[14px] leading-5 text-ink-soft">
                LHDN revises relief caps yearly. Adjust this if YA{year}&apos;s published amount differs.
              </Text>
              <MoneyInput
                value={capInput}
                onChangeText={setCapInput}
                placeholderTextColor={palette.inkFaint}
                className={`${inputClass} mb-4`}
                style={{ fontVariant: ["tabular-nums"] }}
              />
              <View className="gap-3">
                <SilverButton
                  label={isSavingCap ? "Saving..." : "Save"}
                  variant="primary"
                  full
                  disabled={isSavingCap}
                  onPress={handleSaveCap}
                />
                <SilverButton label="Cancel" variant="secondary" full onPress={() => setEditingCategory(null)} />
              </View>
            </View>
          </Plate>
        </View>
      </Modal>

      <Modal visible={showSyncModal} transparent animationType="fade" onRequestClose={() => setShowSyncModal(false)}>
        <View className="flex-1 items-center justify-center px-6" style={{ backgroundColor: palette.scrim }}>
          <Plate padded={false} className="w-full">
            <View className="p-6">
              <Text className="mb-1 font-sans-semibold text-[17px] leading-6 text-ink-bright">LHDN relief check</Text>
              <Text className="mb-4 font-sans text-[14px] leading-5 text-ink-soft">
                Scraped from hasil.gov.my. Review each before applying. This changes YA{year}&apos;s caps.
              </Text>
              <ScrollView style={{ maxHeight: 320 }} className="mb-4">
                {pendingDiffs.length > 0 && (
                  <View className="mb-4">
                    {pendingDiffs.map((d) => {
                      const selected = selectedDiffs.has(d.category_key);
                      return (
                        <TouchableOpacity
                          activeOpacity={PRESSED_OPACITY}
                          key={d.category_key}
                          onPress={() => toggleDiffSelected(d.category_key)}
                          accessibilityRole="checkbox"
                          accessibilityState={{ checked: selected }}
                          className="min-h-11 flex-row items-center gap-3 py-3"
                          style={rule}
                        >
                          <Ionicons
                            name={selected ? "checkbox" : "square-outline"}
                            size={20}
                            color={selected ? palette.verdigrisLt : palette.inkSoft}
                          />
                          <View className="flex-1">
                            <Text className="font-sans-semibold text-[14px] leading-5 text-ink">
                              {TAX_RELIEF_CATEGORY_LABELS[d.category_key]}
                            </Text>
                            <Text className="mt-0.5 font-sans text-[14px] leading-5 text-ink-soft" style={{ fontVariant: ["tabular-nums"] }}>
                              {formatRM(d.current_cap, { decimals: true })} →{" "}
                              {formatRM(d.scraped_amount, { decimals: true })}
                            </Text>
                          </View>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                )}

                {unmatched.length > 0 && (
                  <View>
                    <Text className="mb-2 font-sans-semibold text-[14px] leading-5 text-ink">
                      Couldn&apos;t verify on LHDN&apos;s page
                    </Text>
                    <View className="gap-1.5">
                      {unmatched.map((key) => (
                        <Text key={key} className="font-sans text-[14px] leading-5 text-ink-soft">
                          • {TAX_RELIEF_CATEGORY_LABELS[key]}
                        </Text>
                      ))}
                    </View>
                    <Text className="mt-2 font-sans text-[12px] leading-4 text-ink-soft" maxFontSizeMultiplier={1.3}>
                      LHDN&apos;s page wording may have changed for these. Caps above weren&apos;t touched.
                    </Text>
                  </View>
                )}
              </ScrollView>
              {pendingDiffs.length > 0 ? (
                <View className="gap-3">
                  <SilverButton
                    label={isApplyingDiffs ? "Applying..." : `Apply (${selectedDiffs.size})`}
                    variant="primary"
                    full
                    disabled={isApplyingDiffs || selectedDiffs.size === 0}
                    onPress={handleApplySelectedDiffs}
                  />
                  <SilverButton label="Dismiss all" variant="secondary" full onPress={handleDismissDiffs} />
                </View>
              ) : (
                <SilverButton label="Close" variant="secondary" full onPress={() => setShowSyncModal(false)} />
              )}
            </View>
          </Plate>
        </View>
      </Modal>
    </ScreenFrame>
  );
}
