import { CATEGORIES, CATEGORY_LABEL } from "@/components/asset/add-asset";
import { BooleanRenderer } from "@/components/BooleanRenderer";
import { categoryColor, CONTENT_INSET, palette } from "@/constants/palette";
import { haptic } from "@/constants/motion";
import { HeroCard } from "@/components/silver/hero-card";
import { IconButton } from "@/components/silver/icon-button";
import { MeasureList, MeasureRow } from "@/components/silver/measure";
import { Plate } from "@/components/silver/plate";
import { ScreenFrame } from "@/components/silver/screen-frame";
import { SilverButton } from "@/components/silver/silver-button";
import { VerdictFigure } from "@/components/silver/verdict-figure";
import { ConfirmDeleteModal } from "@/components/modal/confirm-delete-modal";
import { ErrorModal } from "@/components/modal/error-modal";
import { useErrorModal } from "@/components/modal/useErrorModal";

import { useFormatRM } from "@/hooks/use-format-rm";
import { AssetInterface, BaseAsset } from "@/interface/asset";
import {
  useDeleteAsset,
  useGetAssets,
  useGetAssetsById,
  useUpdateAssetById,
} from "@/services/asset";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import {
  ActivityIndicator,
  ScrollView,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";

const INPUT =
  "min-h-[48px] rounded-xl border border-ink-soft bg-ground px-3 font-sans text-[15px] leading-[22px] text-ink focus:border-verdigris-lt";

export default function AssetDetailPage() {
  const { id } = useLocalSearchParams();
  const router = useRouter();
  const { data: asset, isLoading } = useGetAssetsById(id as string);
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
        <Text className="font-sans text-[15px] leading-[22px] text-ink-soft">Asset not found</Text>
      </View>
    );

  return (
    <ScreenFrame
      title="Asset details"
      onBack={() => router.navigate("/(tabs)/asset")}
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
          {asset.price !== null && (
            <HeroCard>
              <Text className="font-sans-medium text-[14px] leading-5 text-ink">Current value</Text>
              <View className="mt-1">
                <VerdictFigure amount={formatRM(asset.price)} />
              </View>
              <Text className="mt-3 font-sans text-[14px] leading-5 text-ink" numberOfLines={1}>
                {asset.name}
              </Text>
            </HeroCard>
          )}
          <AssetCard {...asset} />
        </ScrollView>
      </KeyboardAvoidingView>
    </ScreenFrame>
  );
}

export function AssetCard(asset: AssetInterface) {
  const { formatRM } = useFormatRM();
  const {
    category,
    goal,
    id,
    name,
    platform,
    quantity,
    price,
    unit,
    cost_basis,
    note,
    is_calculate,
    platform_total,
    use_live_gold_price,
    status,
  } = asset;

  const { mutateAsync } = useUpdateAssetById(id);
  const { mutateAsync: deleteAsset } = useDeleteAsset(id);
  const { data: allAssets } = useGetAssets();

  const [isEdit, setIsEdit] = useState(false);

  const [editAsset, setEditAsset] = useState<BaseAsset>({
    id,
    category,
    name,
    platform,
    unit,
    quantity,
    price,
    goal,
    cost_basis,
    note,
    is_calculate,
    platform_total,
    use_live_gold_price,
  });

  // Kept as raw text (not parsed to Number) while typing — a controlled
  // input bound to a parsed numeric value snaps "10." back to "10" the
  // instant the decimal point is typed, since (10).toString() drops it.
  // Only converted to a number at save time.
  const [priceText, setPriceText] = useState(price?.toString() ?? "");
  const [quantityText, setQuantityText] = useState(quantity?.toString() ?? "");
  const [costBasisText, setCostBasisText] = useState(cost_basis?.toString() ?? "");
  const [goalText, setGoalText] = useState(goal?.toString() ?? "");
  const [platformTotalText, setPlatformTotalText] = useState(
    platform_total?.toString() ?? "",
  );

  const { error, isVisible, hideError, showError } = useErrorModal();

  // True when this asset shares its category+platform with another entry
  // (a multi-entry group), where profit % is aggregated on the platform
  // card in the list instead of shown per entry.
  const trimmedEditPlatform = editAsset.platform?.trim().toLowerCase() ?? "";
  const isGrouped =
    !!trimmedEditPlatform &&
    (allAssets ?? []).some(
      (a) =>
        a.id !== id &&
        a.category === editAsset.category &&
        a.platform?.trim().toLowerCase() === trimmedEditPlatform,
    );

  // DELETE confirmation modal
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  // Calculate goal progress if applicable
  const progress = goal && price !== null ? (price / goal) * 100 : 0;

  const profitPercent =
    !isGrouped && cost_basis && cost_basis > 0 && price !== null
      ? ((price - cost_basis) / cost_basis) * 100
      : null;

  const updateAsset = async () => {
    try {
      const parsedPlatformTotal = platformTotalText.trim()
        ? Number(platformTotalText)
        : null;
      const payload: BaseAsset = {
        ...editAsset,
        price: priceText.trim() ? Number(priceText) : null,
        quantity: quantityText.trim() ? Number(quantityText) : null,
        cost_basis: costBasisText.trim() ? Number(costBasisText) : null,
        goal: goalText.trim() ? Number(goalText) : null,
        platform_total: parsedPlatformTotal,
      };
      if (platform_total !== null && parsedPlatformTotal === null) {
        payload.clear_platform_total = true;
      }
      await mutateAsync(payload);
      setIsEdit(false);
      haptic.success();
    } catch (error: any) {
      const apiError = error?.response?.data ?? {
        message: error?.message ?? "Unknown error",
      };
      haptic.error();
      showError(apiError);
    }
  };

  const handleDelete = async () => {
    try {
      setIsDeleting(true);
      await deleteAsset();
      setShowDeleteConfirm(false);
      haptic.success();
    } catch (error: any) {
      showError(
        error?.response?.data ?? { message: error?.message ?? "Delete failed" },
      );
    } finally {
      setIsDeleting(false);
    }
  };

  const resetEdit = () => {
    setIsEdit(false);
    setEditAsset({
      id,
      category,
      name,
      platform,
      unit,
      quantity,
      price,
      goal,
      cost_basis,
      note,
      is_calculate,
      platform_total,
      use_live_gold_price,
    });
    setPriceText(price?.toString() ?? "");
    setQuantityText(quantity?.toString() ?? "");
    setCostBasisText(cost_basis?.toString() ?? "");
    setGoalText(goal?.toString() ?? "");
    setPlatformTotalText(platform_total?.toString() ?? "");
  };

  const chipClass = "rounded-full border px-3 py-1";
  const chipStyle = { borderColor: palette.hairline };

  return (
    <View className={asset.price !== null && !isEdit ? "pt-5" : "pt-2"}>
      <ErrorModal visible={isVisible} error={error} onClose={hideError} />
      <ConfirmDeleteModal
        title="Delete Asset"
        description="Are you sure you want to delete this asset? This action cannot be undone."
        visible={showDeleteConfirm}
        onCancel={() => setShowDeleteConfirm(false)}
        onConfirm={handleDelete}
        isLoading={isDeleting}
      />

      {/* Category and state chips */}
      {!isEdit && (
        <View className="mb-5 flex-row flex-wrap items-center gap-2">
          <View className={`${chipClass} flex-row items-center gap-1.5`} style={chipStyle}>
            <View
              style={{ backgroundColor: categoryColor(category), borderWidth: 1, borderColor: palette.hairline }}
              className="h-3 w-3 rounded-full"
            />
            <Text className="font-sans-semibold text-[12px] leading-4 text-ink" maxFontSizeMultiplier={1.3}>
              {CATEGORY_LABEL[category]}
            </Text>
          </View>
          {platform && (
            <View className={chipClass} style={chipStyle}>
              <Text className="font-sans text-[12px] leading-4 text-ink-soft" maxFontSizeMultiplier={1.3}>
                {platform}
              </Text>
            </View>
          )}
          {status && (
            <View className={chipClass} style={chipStyle}>
              <Text className="font-sans text-[12px] leading-4 text-ink-soft" maxFontSizeMultiplier={1.3}>
                {status.charAt(0) + status.slice(1).toLowerCase()}
              </Text>
            </View>
          )}
          {!is_calculate && (
            <View className={chipClass} style={chipStyle}>
              <Text className="font-sans text-[12px] leading-4 text-ink-soft" maxFontSizeMultiplier={1.3}>
                Excluded from Zakat
              </Text>
            </View>
          )}
          {platform_total !== null && (
            <View className={chipClass} style={chipStyle}>
              <Text className="font-sans text-[12px] leading-4 text-ink-soft" maxFontSizeMultiplier={1.3}>
                Auto-tracked balance
              </Text>
            </View>
          )}
        </View>
      )}

      {/* Goal: the bar is the current value; teal up to the goal, gold beyond it */}
      {!isEdit && goal && goal > 0 && price !== null && (
        <View className="mb-6">
          <Text className="mb-3 font-sans-semibold text-[17px] leading-6 text-ink-bright">Goal progress</Text>
          <Plate>
            <MeasureList max={Math.max(price, goal) * 1.15} nisab={goal} showMarker={false}>
              <MeasureRow
                label="Goal"
                status={formatRM(goal)}
                value={price}
                amount={formatRM(price, { decimals: true })}
                distance={`${Math.round(progress)}%`}
                tone={progress >= 100 ? "gold" : "plain"}
              />
            </MeasureList>
          </Plate>
        </View>
      )}

      <Plate>
        <View className="py-1">
          {/* Category (edit) */}
          {isEdit && (
            <View className="mb-4">
              <Text className="mb-1.5 font-sans-semibold text-[12px] leading-4 text-ink-soft">Category</Text>
              <View className="flex-row flex-wrap gap-2">
                {CATEGORIES.map((item) => (
                  <TouchableOpacity
                    key={item}
                    onPress={() => {
                      haptic.select();
                      setEditAsset({ ...editAsset, category: item as any });
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={CATEGORY_LABEL[item]}
                    accessibilityState={{ selected: editAsset.category === item }}
                    className={`min-h-[44px] justify-center rounded-full border px-4 ${
                      editAsset.category === item
                        ? "border-verdigris-lt bg-verdigris-deep"
                        : "border-ink-soft"
                    }`}
                  >
                    <Text
                      className={`text-center text-[14px] leading-5 ${
                        editAsset.category === item
                          ? "font-sans-semibold text-ink-bright"
                          : "font-sans-medium text-ink"
                      }`}
                      maxFontSizeMultiplier={1.3}
                    >
                      {CATEGORY_LABEL[item]}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          )}

          {/* Name */}
          <View className="mb-3">
            <BooleanRenderer
              condition={isEdit}
              editOff={<Text className="font-sans-semibold text-[15px] leading-5 text-ink">{name}</Text>}
              editOn={
                <>
                  <Text className="mb-1.5 font-sans-semibold text-[12px] leading-4 text-ink-soft">Name</Text>
                  <TextInput
                    value={editAsset.name}
                    onChangeText={(text) => setEditAsset({ ...editAsset, name: text })}
                    placeholder="Asset name"
                    placeholderTextColor={palette.inkFaint}
                    className={INPUT}
                  />
                </>
              }
            />
          </View>

          {/* Platform */}
          <View className="mb-3">
            <Text className="mb-1.5 font-sans-semibold text-[12px] leading-4 text-ink-soft">
              Platform / account
            </Text>
            <BooleanRenderer
              condition={isEdit}
              editOff={
                <Text className="font-sans text-[14px] leading-5 text-ink">{platform || "Not set"}</Text>
              }
              editOn={
                <TextInput
                  value={editAsset.platform ?? ""}
                  onChangeText={(text) => setEditAsset({ ...editAsset, platform: text || null })}
                  placeholder="e.g., Maybank, Touch 'n Go, Luno"
                  placeholderTextColor={palette.inkFaint}
                  className={INPUT}
                />
              }
            />
          </View>

          {/* Display details (non-edit mode) */}
          {!isEdit && price !== null && (
            <View className="mb-3 gap-1">
              {profitPercent !== null && (
                <Text
                  className="font-sans-semibold text-[15px] leading-5 text-ink"
                  style={{ fontVariant: ["tabular-nums"] }}
                >
                  {profitPercent >= 0 ? "+" : "−"}
                  {Math.abs(profitPercent).toFixed(1)}% since cost
                </Text>
              )}
              {quantity !== null && (
                <Text className="font-sans text-[14px] leading-5 text-ink-soft">
                  {quantity} {unit}
                </Text>
              )}
              {platform_total !== null && (
                <Text className="font-sans text-[14px] leading-5 text-ink-soft">
                  = {formatRM(platform_total)} platform total {"−"} other entries on {platform}
                </Text>
              )}
              {isGrouped && cost_basis && cost_basis > 0 && (
                <Text className="font-sans text-[14px] leading-5 text-ink-soft">
                  Profit % is shown combined on the platform in the list
                </Text>
              )}
              {note && <Text className="font-sans text-[14px] leading-5 text-ink-soft">{note}</Text>}
            </View>
          )}

          {/* Edit mode: value, quantity, unit, cost basis */}
          {isEdit && (
            <View className="mb-4 gap-4">
              <View>
                <Text className="mb-1.5 font-sans-semibold text-[12px] leading-4 text-ink-soft">
                  Current value (RM)
                </Text>
                {platformTotalText.trim() !== "" ? (
                  <View className="rounded-xl border border-ink-soft bg-ground px-3 py-3">
                    <Text className="font-sans text-[14px] leading-5 text-ink-soft">
                      Auto-computed from platform total below
                    </Text>
                  </View>
                ) : editAsset.use_live_gold_price ? (
                  <View className="rounded-xl border border-ink-soft bg-ground px-3 py-3">
                    <Text className="font-sans text-[14px] leading-5 text-ink-soft">
                      Auto-computed from live gold price × weight
                    </Text>
                  </View>
                ) : (
                  <TextInput
                    value={priceText}
                    onChangeText={setPriceText}
                    placeholder="0.00"
                    placeholderTextColor={palette.inkFaint}
                    keyboardType="decimal-pad"
                    className={INPUT}
                  />
                )}
              </View>
              <View className="flex-row gap-2">
                <View className="flex-1">
                  <Text className="mb-1.5 font-sans-semibold text-[12px] leading-4 text-ink-soft">
                    Quantity (optional)
                  </Text>
                  <TextInput
                    value={quantityText}
                    onChangeText={setQuantityText}
                    placeholder="e.g., 15"
                    placeholderTextColor={palette.inkFaint}
                    keyboardType="decimal-pad"
                    className={INPUT}
                  />
                </View>
                <View className="flex-1">
                  <Text className="mb-1.5 font-sans-semibold text-[12px] leading-4 text-ink-soft">Unit</Text>
                  <TextInput
                    value={editAsset.unit}
                    onChangeText={(text) => setEditAsset({ ...editAsset, unit: text })}
                    placeholder="e.g., gram, BTC"
                    placeholderTextColor={palette.inkFaint}
                    className={INPUT}
                  />
                </View>
              </View>

              {editAsset.category === "GOLD" && (
                <TouchableOpacity
                  onPress={() =>
                    quantityText.trim() &&
                    setEditAsset({
                      ...editAsset,
                      use_live_gold_price: !editAsset.use_live_gold_price,
                      unit: !editAsset.use_live_gold_price ? "gram" : editAsset.unit,
                    })
                  }
                  disabled={!quantityText.trim()}
                  accessibilityRole="switch"
                  accessibilityLabel="Use live gold price"
                  accessibilityState={{ checked: !!editAsset.use_live_gold_price, disabled: !quantityText.trim() }}
                  className={`min-h-[48px] flex-row items-center justify-between rounded-xl border bg-ground px-3 py-2.5 ${
                    editAsset.use_live_gold_price ? "border-verdigris-lt" : "border-ink-soft"
                  } ${!quantityText.trim() ? "opacity-50" : ""}`}
                >
                  <View className="flex-1 pr-3">
                    <Text className="font-sans-semibold text-[14px] leading-5 text-ink">Use live gold price</Text>
                    <Text className="mt-0.5 font-sans text-[12px] leading-4 text-ink-soft">
                      {quantityText.trim()
                        ? "Value updates daily from Bank Negara Malaysia's gold price"
                        : "Set a quantity (grams) above first"}
                    </Text>
                  </View>
                  <Switch
                    value={!!editAsset.use_live_gold_price}
                    onValueChange={(val) =>
                      setEditAsset({
                        ...editAsset,
                        use_live_gold_price: val,
                        unit: val ? "gram" : editAsset.unit,
                      })
                    }
                    disabled={!quantityText.trim()}
                    trackColor={{ false: palette.trackOff, true: palette.verdigris }}
                    thumbColor={palette.ink}
                  />
                </TouchableOpacity>
              )}

              <View>
                <Text className="mb-1.5 font-sans-semibold text-[12px] leading-4 text-ink-soft">
                  Cost basis (optional)
                </Text>
                <TextInput
                  value={costBasisText}
                  onChangeText={setCostBasisText}
                  placeholder="How much you paid in total (RM)"
                  placeholderTextColor={palette.inkFaint}
                  keyboardType="decimal-pad"
                  className={INPUT}
                />
                <Text className="mt-1.5 font-sans text-[12px] leading-4 text-ink-soft">
                  {isGrouped
                    ? "This platform has other entries, so profit % will show combined on the platform in the list instead of here."
                    : "Used to calculate your profit %. Leave empty to skip."}
                </Text>
              </View>
              <View>
                <Text className="mb-1.5 font-sans-semibold text-[12px] leading-4 text-ink-soft">
                  Platform total (optional)
                </Text>
                <TextInput
                  value={platformTotalText}
                  onChangeText={setPlatformTotalText}
                  placeholder="e.g., 433, this platform's real balance"
                  placeholderTextColor={palette.inkFaint}
                  keyboardType="decimal-pad"
                  editable={!!editAsset.platform}
                  className={INPUT}
                />
                <Text className="mt-1.5 font-sans text-[12px] leading-4 text-ink-soft">
                  {editAsset.platform
                    ? "Marks this as the platform's real total. Value becomes this total minus your other entries on the same platform."
                    : "Set a platform above first"}
                </Text>
              </View>
              <View>
                <Text className="mb-1.5 font-sans-semibold text-[12px] leading-4 text-ink-soft">
                  Note (optional)
                </Text>
                <TextInput
                  value={editAsset.note ?? ""}
                  onChangeText={(text) => setEditAsset({ ...editAsset, note: text || null })}
                  placeholder="e.g., Holding for Ali, repay by Sept"
                  placeholderTextColor={palette.inkFaint}
                  multiline
                  numberOfLines={2}
                  className={INPUT}
                  style={{ minHeight: 56, textAlignVertical: "top" }}
                />
              </View>
              <View>
                <Text className="mb-1.5 font-sans-semibold text-[12px] leading-4 text-ink-soft">
                  Goal amount (optional)
                </Text>
                <TextInput
                  value={goalText}
                  onChangeText={setGoalText}
                  placeholder="Target amount"
                  placeholderTextColor={palette.inkFaint}
                  keyboardType="decimal-pad"
                  className={INPUT}
                />
              </View>

              {/* Include in zakat calculation */}
              <View
                className="flex-row items-center justify-between pt-4"
                style={{ borderTopWidth: 1, borderTopColor: palette.hairlineSoft }}
              >
                <View className="flex-1 pr-3">
                  <Text className="font-sans-semibold text-[14px] leading-5 text-ink">
                    Include in zakat calculation
                  </Text>
                  <Text className="mt-0.5 font-sans text-[12px] leading-4 text-ink-soft">
                    Turn off if this is money you&apos;re holding for someone else
                  </Text>
                </View>
                <Switch
                  value={editAsset.is_calculate}
                  onValueChange={(value) => setEditAsset({ ...editAsset, is_calculate: value })}
                  trackColor={{ false: palette.trackOff, true: palette.verdigris }}
                  thumbColor={palette.ink}
                />
              </View>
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
          {isEdit ? (
            <View className="mt-4 gap-3">
              <SilverButton label="Save" variant="primary" full onPress={updateAsset} />
              <SilverButton label="Cancel" variant="secondary" full onPress={resetEdit} />
            </View>
          ) : (
            <View className="mt-4 flex-row gap-3">
              <View className="flex-1">
                <SilverButton label="Edit" variant="primary" full onPress={() => setIsEdit(true)} />
              </View>
              <View className="flex-1">
                <SilverButton label="Delete" variant="danger" full onPress={() => setShowDeleteConfirm(true)} />
              </View>
            </View>
          )}
        </View>
      </Plate>
    </View>
  );
}
