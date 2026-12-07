import { CATEGORY_LABEL } from "@/components/asset/add-asset";
import { DetailAllocations } from "@/components/asset/detail-allocations";
import { BooleanRenderer } from "@/components/BooleanRenderer";
import { ConfirmDeleteModal } from "@/components/modal/confirm-delete-modal";
import { ErrorModal } from "@/components/modal/error-modal";
import { useErrorModal } from "@/components/modal/useErrorModal";
import { HeroCard } from "@/components/silver/hero-card";
import { IconButton } from "@/components/silver/icon-button";
import { Plate } from "@/components/silver/plate";
import { ScreenFrame } from "@/components/silver/screen-frame";
import { SilverButton } from "@/components/silver/silver-button";
import { VerdictFigure } from "@/components/silver/verdict-figure";
import { haptic } from "@/constants/motion";
import { CONTENT_INSET, palette } from "@/constants/palette";
import { useFormatRM } from "@/hooks/use-format-rm";
import { AssetCategory, AssetInterface } from "@/interface/asset";
import {
  useDeleteAsset,
  useGetAllocations,
  useGetAssetHistory,
  useGetAssets,
  useUpdateAsset,
} from "@/services/asset";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, ScrollView, Text, TextInput, TouchableOpacity, View } from "react-native";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";

const INPUT =
  "min-h-[48px] rounded-xl border border-ink-soft bg-ground px-3 font-sans text-[15px] leading-[22px] text-ink focus:border-verdigris-lt";

export default function AssetDetailPage() {
  const { id } = useLocalSearchParams();
  const router = useRouter();
  const { data: assets, isLoading } = useGetAssets();
  const asset = assets?.find((a) => a.id === Number(id));
  const { data: allocations } = useGetAllocations(Number(id));
  const { formatRM, hideAmounts, setHideAmounts } = useFormatRM();

  if (!id) return null;

  if (isLoading)
    return (
      <View className="flex-1 items-center justify-center bg-ground">
        <ActivityIndicator color={palette.verdigrisLt} />
      </View>
    );

  if (!asset)
    return (
      <View className="flex-1 items-center justify-center bg-ground">
        <Text className="font-sans text-[15px] leading-[22px] text-ink-soft">Account not found</Text>
      </View>
    );

  // Per-category subtotals of what is mine (only worth showing for more than one category).
  const subtotals = new Map<AssetCategory, number>();
  for (const a of allocations ?? []) {
    if (!a.is_mine) continue;
    subtotals.set(a.category, (subtotals.get(a.category) ?? 0) + a.amount);
  }
  const profitPercent = asset.profit_percent ?? null;

  return (
    <ScreenFrame
      title="Account details"
      onBack={() => router.navigate("/(tabs)")}
      dock={false}
      right={
        <IconButton
          icon={hideAmounts ? "eye-off-outline" : "eye-outline"}
          label={hideAmounts ? "Show amounts" : "Hide amounts"}
          onPress={() => setHideAmounts(!hideAmounts)}
        />
      }
    >
      <KeyboardAvoidingView behavior="padding" className="flex-1">
        <ScrollView
          contentContainerStyle={{ paddingHorizontal: CONTENT_INSET, paddingTop: 8, paddingBottom: 40 }}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          <HeroCard>
            <Text className="font-sans-medium text-[14px] leading-5 text-ink" numberOfLines={1}>
              {asset.name}
            </Text>
            <View className="mt-1">
              <VerdictFigure amount={formatRM(asset.price)} />
            </View>
            {profitPercent !== null && (
              <Text className="mt-2 font-sans-semibold text-[14px] leading-5 text-ink" style={{ fontVariant: ["tabular-nums"] }}>
                {profitPercent >= 0 ? "+" : "−"}
                {Math.abs(profitPercent).toFixed(1)}% since cost
              </Text>
            )}
            {subtotals.size > 1 && (
              <Text className="mt-2 font-sans text-[13px] leading-[18px] text-ink">
                {[...subtotals.entries()].map(([c, v]) => `${CATEGORY_LABEL[c]} ${formatRM(v)}`).join("  ·  ")}
              </Text>
            )}
            {!!asset.not_mine_total && (
              <Text className="mt-0.5 font-sans text-[13px] leading-[18px] text-ink">
                {formatRM(asset.not_mine_total)} belongs to others (not counted)
              </Text>
            )}
          </HeroCard>
          <AssetCard {...asset} />
        </ScrollView>
      </KeyboardAvoidingView>
    </ScreenFrame>
  );
}

export function AssetCard(asset: AssetInterface) {
  const { formatRM } = useFormatRM();
  const { id, name, platform, note, status } = asset;

  const { mutateAsync: updateAsset } = useUpdateAsset();
  const { mutateAsync: deleteAsset } = useDeleteAsset(id);
  const { data: history } = useGetAssetHistory(id);

  const [isEdit, setIsEdit] = useState(false);
  const [nameText, setNameText] = useState(name);
  const [noteText, setNoteText] = useState(note ?? "");

  const { error, isVisible, hideError, showError } = useErrorModal();
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  const save = async () => {
    try {
      await updateAsset({
        id,
        name: nameText.trim() || name,
        note: noteText.trim() || null,
      });
      setIsEdit(false);
      haptic.success();
    } catch (e: any) {
      haptic.error();
      showError(e?.response?.data ?? { message: e?.message ?? "Unknown error" });
    }
  };

  const handleDelete = async () => {
    try {
      setIsDeleting(true);
      await deleteAsset();
      setShowDeleteConfirm(false);
      haptic.success();
    } catch (e: any) {
      showError(e?.response?.data ?? { message: e?.message ?? "Delete failed" });
    } finally {
      setIsDeleting(false);
    }
  };

  const resetEdit = () => {
    setIsEdit(false);
    setNameText(name);
    setNoteText(note ?? "");
  };

  const chipClass = "rounded-full border px-3 py-1";
  const chipStyle = { borderColor: palette.hairline };

  return (
    <View className="pt-5">
      <ErrorModal visible={isVisible} error={error} onClose={hideError} />
      <ConfirmDeleteModal
        title="Delete Account"
        description="Are you sure you want to delete this account and all its allocations? This action cannot be undone."
        visible={showDeleteConfirm}
        onCancel={() => setShowDeleteConfirm(false)}
        onConfirm={handleDelete}
        isLoading={isDeleting}
      />

      <DetailAllocations asset={{ id, name }} />

      <Plate>
        <View className="py-1">
          {/* Name */}
          <View className="mb-3 flex-row items-start justify-between gap-3">
            <View className="flex-1">
              <BooleanRenderer
                condition={isEdit}
                editOff={<Text className="font-sans-semibold text-[15px] leading-5 text-ink">{name}</Text>}
                editOn={
                  <>
                    <Text className="mb-1.5 font-sans-semibold text-[12px] leading-4 text-ink-soft">Name</Text>
                    <TextInput
                      value={nameText}
                      onChangeText={setNameText}
                      placeholder="Account name"
                      placeholderTextColor={palette.inkFaint}
                      className={INPUT}
                    />
                  </>
                }
              />
            </View>
            {!isEdit && (
              <View className="flex-row items-center gap-4">
                <TouchableOpacity
                  onPress={() => setIsEdit(true)}
                  accessibilityRole="button"
                  accessibilityLabel="Edit account"
                  hitSlop={{ top: 10, bottom: 10, left: 6, right: 6 }}
                >
                  <Text className="font-sans-semibold text-[13px] leading-5 text-verdigris-lt">Edit</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => setShowDeleteConfirm(true)}
                  accessibilityRole="button"
                  accessibilityLabel="Delete account"
                  hitSlop={{ top: 10, bottom: 10, left: 6, right: 6 }}
                >
                  <Text className="font-sans-semibold text-[13px] leading-5 text-ink-soft">Delete</Text>
                </TouchableOpacity>
              </View>
            )}
          </View>

          {/* Legacy platform (read-only, only if set) */}
          {!!platform && (
            <Text className="mb-3 font-sans text-[13px] leading-[18px] text-ink-soft">Platform: {platform}</Text>
          )}

          {!isEdit && (
            <View className="mb-3 flex-row flex-wrap gap-2">
              {!!status && (
                <View className={chipClass} style={chipStyle}>
                  <Text className="font-sans text-[12px] leading-4 text-ink-soft" maxFontSizeMultiplier={1.3}>
                    {status.charAt(0) + status.slice(1).toLowerCase()}
                  </Text>
                </View>
              )}
            </View>
          )}

          {!isEdit && !!note && (
            <Text className="mb-3 font-sans text-[14px] leading-5 text-ink-soft">{note}</Text>
          )}

          {isEdit && (
            <View className="mb-4 gap-4">
              <View>
                <Text className="mb-1.5 font-sans-semibold text-[12px] leading-4 text-ink-soft">Note (optional)</Text>
                <TextInput
                  value={noteText}
                  onChangeText={setNoteText}
                  placeholder="e.g., Emergency fund"
                  placeholderTextColor={palette.inkFaint}
                  multiline
                  numberOfLines={2}
                  className={INPUT}
                  style={{ minHeight: 56, textAlignVertical: "top" }}
                />
              </View>
            </View>
          )}

          {/* History */}
          {!isEdit && (
            <View className="mt-1 pt-3" style={{ borderTopWidth: 1, borderTopColor: palette.hairlineSoft }}>
              <Text className="mb-2 font-sans-semibold text-[14px] leading-5 text-ink">History</Text>
              {!history || history.length === 0 ? (
                <Text className="font-sans text-[13px] leading-[18px] text-ink-soft">
                  No changes recorded yet. Updates to value will appear here.
                </Text>
              ) : (
                [...history]
                  .sort((a, b) => String(b.recorded_at).localeCompare(String(a.recorded_at)))
                  .map((h) => (
                    <View key={h.id} className="flex-row items-center justify-between py-1">
                      <Text className="font-sans text-[13px] leading-[18px] text-ink-soft" style={{ fontVariant: ["tabular-nums"] }}>
                        {new Date(h.recorded_at).toLocaleDateString()}
                      </Text>
                      <Text className="font-sans-semibold text-[13px] leading-[18px] text-ink" style={{ fontVariant: ["tabular-nums"] }}>
                        {h.price !== null && h.price !== undefined ? formatRM(h.price, { decimals: true }) : "-"}
                      </Text>
                    </View>
                  ))
              )}
            </View>
          )}

          {/* Timestamps */}
          {!isEdit && (
            <View className="mt-1 flex-row pt-3" style={{ borderTopWidth: 1, borderTopColor: palette.hairlineSoft }}>
              <View className="flex-1">
                <Text className="font-sans text-[12px] leading-4 text-ink-soft" maxFontSizeMultiplier={1.3}>
                  Created
                </Text>
                <Text className="mt-0.5 font-sans-semibold text-[13px] leading-[18px] text-ink" style={{ fontVariant: ["tabular-nums"] }}>
                  {new Date(asset.created_at).toLocaleDateString()}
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
                      {new Date(asset.updated_at).toLocaleDateString()}
                    </Text>
                  </View>
                </>
              )}
            </View>
          )}

          {/* Actions */}
          {isEdit && (
            <View className="mt-4 gap-3">
              <SilverButton label="Save" variant="primary" full onPress={save} />
              <SilverButton label="Cancel" variant="secondary" full onPress={resetEdit} />
            </View>
          )}
        </View>
      </Plate>
    </View>
  );
}
