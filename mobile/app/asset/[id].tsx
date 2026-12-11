import { AccountActions } from "@/components/asset/account-actions";
import { AccountActivity } from "@/components/asset/account-activity";
import { AccountLinks } from "@/components/asset/account-links";
import { AccountSplit } from "@/components/asset/account-split";
import { AccountTrend, parseStamp } from "@/components/asset/account-trend";
import { AccountZakat } from "@/components/asset/account-zakat";
import { DetailAllocations } from "@/components/asset/detail-allocations";
import { canMoveMoney, MoveMoneySheet } from "@/components/asset/move-money-sheet";
import { canTakeDifference, SetTotalSheet } from "@/components/asset/set-total-sheet";
import { AccountOptionsSheet } from "@/components/asset/account-options-sheet";
import { AssetDetailSkeletonLoader } from "@/components/asset/detail-skeleton-loader";
import { AllDevTools } from "@/components/dev/all-dev-tools";
import { DevTools } from "@/components/dev/dev-tools";
import { ConfirmDeleteModal } from "@/components/modal/confirm-delete-modal";
import { ErrorModal } from "@/components/modal/error-modal";
import { useErrorModal } from "@/components/modal/useErrorModal";
import { HeroCard } from "@/components/silver/hero-card";
import { IconButton } from "@/components/silver/icon-button";
import { Plate } from "@/components/silver/plate";
import { ScreenFrame } from "@/components/silver/screen-frame";
import { VerdictFigure } from "@/components/silver/verdict-figure";
import { AddTransactionModal } from "@/components/transactions/add-transaction-modal";
import { haptic } from "@/constants/motion";
import { CONTENT_INSET, palette } from "@/constants/palette";
import { useDestinationNav } from "@/hooks/use-destination-nav";
import { useFormatRM } from "@/hooks/use-format-rm";
import { AssetAllocation, AssetCategory, AssetInterface } from "@/interface/asset";
import { TransactionInterface, TransactionType } from "@/interface/transaction";
import { useDeleteAsset, useGetAllocations, useGetAssets } from "@/services/asset";
import { useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { ScrollView, Text, View } from "react-native";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";

type TxnModal = { open: boolean; txn: TransactionInterface | null; type?: TransactionType };

export default function AssetDetailPage() {
  const { id } = useLocalSearchParams();
  const assetId = Number(id);
  const nav = useDestinationNav();
  const { data: assets, isLoading } = useGetAssets();
  const asset = assets?.find((a) => a.id === assetId);
  const { data: allocationData } = useGetAllocations(assetId);
  const allocations: AssetAllocation[] = allocationData ?? [];
  const { formatRM, hideAmounts, setHideAmounts } = useFormatRM();
  const { mutateAsync: deleteAsset } = useDeleteAsset(assetId);
  const { error, isVisible, hideError, showError } = useErrorModal();

  const [previewSkeleton, setPreviewSkeleton] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [totalOpen, setTotalOpen] = useState(false);
  const [moveOpen, setMoveOpen] = useState(false);
  const [txn, setTxn] = useState<TxnModal>({ open: false, txn: null });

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
      <IconButton
        icon="create-outline"
        label="Edit account"
        disabled={!asset}
        onPress={() => setMenuOpen(true)}
      />
    </>
  );

  if (!id) return null;
  if (isLoading || previewSkeleton)
    return (
      <ScreenFrame title="Account details" onBack={nav.back} dock={false} right={headerRight}>
        <ScrollView
          contentContainerStyle={{ paddingHorizontal: CONTENT_INSET, paddingTop: 8, paddingBottom: 40 }}
          showsVerticalScrollIndicator={false}
        >
          <AssetDetailSkeletonLoader />
        </ScrollView>
      </ScreenFrame>
    );
  if (!asset)
    return (
      <View className="flex-1 items-center justify-center bg-ground">
        <Text className="font-sans text-[15px] leading-[22px] text-ink-soft">Account not found</Text>
      </View>
    );

  // Per-category subtotals of what is mine, for the split bar.
  const subtotals = new Map<AssetCategory, number>();
  for (const a of allocations) {
    if (!a.is_mine) continue;
    subtotals.set(a.category, (subtotals.get(a.category) ?? 0) + a.amount);
  }
  const profitPercent = asset.profit_percent ?? null;
  // Payments move cash lines only; the default one first.
  const cashLine =
    allocations.find((a) => a.is_default && a.category === "CASH") ?? allocations.find((a) => a.category === "CASH");
  const canSetTotal = allocations.some(canTakeDifference);
  const canMove = canMoveMoney(allocations);

  const handleDelete = async () => {
    try {
      setIsDeleting(true);
      await deleteAsset();
      setConfirmDelete(false);
      haptic.success();
    } catch (e: any) {
      haptic.error();
      setConfirmDelete(false);
      showError(e?.response?.data ?? { message: e?.message ?? "Delete failed" });
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <ScreenFrame
      title="Account details"
      onBack={nav.back}
      dock={false}
      right={headerRight}
    >
      <KeyboardAvoidingView behavior="padding" className="flex-1">
        <ScrollView
          contentContainerStyle={{ paddingHorizontal: CONTENT_INSET, paddingTop: 8, paddingBottom: 40 }}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
        >
          <HeroCard>
            <Text className="font-sans-medium text-[14px] leading-5 text-ink" numberOfLines={1}>
              {asset.name}
            </Text>
            <View className="mt-1">
              <VerdictFigure amount={formatRM(asset.price, { decimals: true })} />
            </View>
            {profitPercent !== null && (
              <Text className="mt-2 font-sans-semibold text-[14px] leading-5 text-ink" style={{ fontVariant: ["tabular-nums"] }}>
                {profitPercent >= 0 ? "+" : "−"}
                {Math.abs(profitPercent).toFixed(1)}% since cost
              </Text>
            )}
            <AccountTrend assetId={asset.id} current={asset.price} />
            <AccountSplit parts={[...subtotals.entries()].map(([category, value]) => ({ category, value }))} />
            {!!asset.not_mine_total && (
              <Text className="mt-3 font-sans text-[13px] leading-[18px] text-ink">
                {formatRM(asset.not_mine_total)} belongs to others (not counted)
              </Text>
            )}
          </HeroCard>

          <AccountActions
            canSetTotal={canSetTotal}
            onSetTotal={() => setTotalOpen(true)}
            canMoveMoney={canMove}
            onMoveMoney={() => setMoveOpen(true)}
          />

          <View className="mb-9">
            <AccountInfo asset={asset} />
          </View>

          <DetailAllocations asset={{ id: asset.id, name: asset.name }} />

          <AccountZakat allocations={allocations} accountName={asset.name} onOpenZakat={() => nav.open("zakat")} />

          <View className="mb-9">
            <AccountActivity
              assetId={asset.id}
              accountName={asset.name}
              title="Transactions"
              showMonth
              onOpen={(t) => setTxn({ open: true, txn: t })}
              onAdd={() => setTxn({ open: true, txn: null, type: "expense" })}
              onViewAll={() => nav.open("activity")}
            />
          </View>

          <AccountLinks assetId={asset.id} onOpenCommitments={() => nav.open("commitment")} />
        </ScrollView>
      </KeyboardAvoidingView>

      <AddTransactionModal
        visible={txn.open}
        onClose={() => setTxn((t) => ({ ...t, open: false }))}
        transaction={txn.txn}
        initialType={txn.type}
        initialAllocationId={cashLine?.id ?? null}
      />
      <SetTotalSheet
        visible={totalOpen}
        onClose={() => setTotalOpen(false)}
        asset={{ id: asset.id, name: asset.name }}
        allocations={allocations}
      />
      <MoveMoneySheet
        visible={moveOpen}
        onClose={() => setMoveOpen(false)}
        asset={{ id: asset.id, name: asset.name }}
        allocations={allocations}
      />

      <AccountOptionsSheet
        visible={menuOpen}
        onClose={() => setMenuOpen(false)}
        asset={asset}
        onDelete={() => {
          setMenuOpen(false);
          setTimeout(() => setConfirmDelete(true), 250);
        }}
      />

      <ErrorModal visible={isVisible} error={error} onClose={hideError} />
      <ConfirmDeleteModal
        title="Delete Account"
        description="Are you sure you want to delete this account and all its allocations? This action cannot be undone."
        visible={confirmDelete}
        onCancel={() => setConfirmDelete(false)}
        onConfirm={handleDelete}
        isLoading={isDeleting}
      />
    </ScreenFrame>
  );
}

/** Name, note and dates. Changing them is in the header's options popup. */
function AccountInfo({ asset }: { asset: AssetInterface }) {
  const { name, platform, note } = asset;
  const day = (s: string) => new Date(parseStamp(s)).toLocaleDateString("en-MY", { day: "numeric", month: "short", year: "numeric" });

  return (
    <View>
      <Text className="mb-3 font-sans-semibold text-[17px] leading-6 text-ink-bright">About this account</Text>
      <Plate>
        <View className="py-1">
          <Text className="font-sans-semibold text-[15px] leading-5 text-ink">{name}</Text>
          {!!platform && <Text className="mt-1 font-sans text-[13px] leading-[18px] text-ink-soft">Platform: {platform}</Text>}
          {!!note && <Text className="mt-2 font-sans text-[14px] leading-5 text-ink-soft">{note}</Text>}
          <View className="mt-3 flex-row pt-3" style={{ borderTopWidth: 1, borderTopColor: palette.hairlineSoft }}>
            <View className="flex-1">
              <Text className="font-sans text-[12px] leading-4 text-ink-soft" maxFontSizeMultiplier={1.3}>
                Created
              </Text>
              <Text className="mt-0.5 font-sans-semibold text-[13px] leading-[18px] text-ink" style={{ fontVariant: ["tabular-nums"] }}>
                {day(asset.created_at)}
              </Text>
            </View>
            {asset.updated_at && (
              <>
                <View style={{ width: 1, backgroundColor: palette.hairlineSoft, marginVertical: 2 }} />
                <View className="flex-1 pl-4">
                  <Text className="font-sans text-[12px] leading-4 text-ink-soft" maxFontSizeMultiplier={1.3}>
                    Updated
                  </Text>
                  <Text className="mt-0.5 font-sans-semibold text-[13px] leading-[18px] text-ink" style={{ fontVariant: ["tabular-nums"] }}>
                    {day(asset.updated_at)}
                  </Text>
                </View>
              </>
            )}
          </View>
        </View>
      </Plate>
    </View>
  );
}
