import { fieldClass, hintClass, labelClass } from "@/components/silver/field-styles";
import { Sheet } from "@/components/silver/sheet";
import { SilverButton } from "@/components/silver/silver-button";
import { useCreateAsset, useGetAssets, useUpdateAsset } from "@/services/asset";
import { Ionicons } from "@expo/vector-icons";
import { palette } from "@/constants/palette";
import { haptic } from "@/constants/motion";
import { useEffect, useState } from "react";
import {
  Modal,
  ScrollView,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from "react-native";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import { ErrorModal } from "../modal/error-modal";
import { useErrorModal } from "../modal/useErrorModal";

type Props = {
  visible: boolean;
  onClose: () => void;
  // Pre-fills Platform when adding a sibling entry to an existing group.
  initialPlatform?: string;
  // When set, the platform chosen here is also applied to this existing
  // asset on save, so it joins the new entry as a nested group.
  linkAssetId?: number;
};

export const CATEGORIES = ["CASH", "GOLD", "CRYPTO", "STOCK"] as const;

export const CATEGORY_LABEL: Record<(typeof CATEGORIES)[number], string> = {
  CASH: "Cash",
  GOLD: "Gold",
  CRYPTO: "Crypto",
  STOCK: "Stocks",
};

export function AddAssetModal({
  visible,
  onClose,
  initialPlatform,
  linkAssetId,
}: Props) {
  const [category, setCategory] = useState<
    "CASH" | "GOLD" | "CRYPTO" | "STOCK"
  >("CASH");
  const [name, setName] = useState("");
  const [platform, setPlatform] = useState(initialPlatform ?? "");
  const [value, setValue] = useState("");
  const [quantity, setQuantity] = useState("");
  const [unit, setUnit] = useState("");
  const [goal, setGoal] = useState("");
  const [costBasis, setCostBasis] = useState("");
  const [note, setNote] = useState("");
  const [isCalculate, setIsCalculate] = useState(true);
  const [platformTotal, setPlatformTotal] = useState("");
  const [useLiveGoldPrice, setUseLiveGoldPrice] = useState(false);
  const [showDetails, setShowDetails] = useState(false);
  const { error, isVisible, hideError, showError } = useErrorModal();

  const { mutateAsync: createAsset } = useCreateAsset();
  const { mutateAsync: updateAsset } = useUpdateAsset();
  const { data: existingAssets } = useGetAssets();

  // If this platform already holds another entry in the same category,
  // this new one will land in a multi-entry group, where profit % is
  // shown once, aggregated, on the platform card — not per entry.
  const trimmedPlatform = platform.trim().toLowerCase();
  const willBeGrouped =
    !!trimmedPlatform &&
    (existingAssets ?? []).some(
      (a) =>
        a.category === category &&
        a.platform?.trim().toLowerCase() === trimmedPlatform,
    );

  // Re-seed the form (with the requested platform) every time the modal opens.
  useEffect(() => {
    if (!visible) return;
    setCategory("CASH");
    setName("");
    setPlatform(initialPlatform ?? "");
    setValue("");
    setQuantity("");
    setUnit("");
    setGoal("");
    setCostBasis("");
    setNote("");
    setIsCalculate(true);
    setPlatformTotal("");
    setUseLiveGoldPrice(false);
    setShowDetails(false);
  }, [visible, initialPlatform]);

  // Live gold pricing only applies to GOLD — drop it if the category changes.
  useEffect(() => {
    if (category !== "GOLD") setUseLiveGoldPrice(false);
  }, [category]);

  const handleSave = async () => {
    const data = {
      category,
      name,
      platform: platform || null,
      price:
        platformTotal || useLiveGoldPrice
          ? null
          : value
            ? Number(value)
            : null,
      quantity: quantity ? Number(quantity) : null,
      unit: useLiveGoldPrice ? "gram" : unit || "",
      goal: goal ? Number(goal) : null,
      cost_basis: costBasis ? Number(costBasis) : null,
      note: note || null,
      is_calculate: isCalculate,
      platform_total: platformTotal ? Number(platformTotal) : null,
      use_live_gold_price: useLiveGoldPrice,
    };

    try {
      await createAsset(data);
      haptic.success();
      if (linkAssetId && platform) {
        await updateAsset({ id: linkAssetId, platform });
      }
      onClose();
    } catch (error: any) {
      const apiError = error?.response?.data ?? {
        message: error?.message ?? "Unknown error",
      };

      haptic.error();
      showError(apiError);
    }
  };

  const disabled =
    !name ||
    (!platformTotal && !value && !useLiveGoldPrice) ||
    (!!platformTotal && !platform) ||
    (useLiveGoldPrice && !quantity);
  const { height } = useWindowDimensions();

  return (
    <Modal visible={visible} transparent animationType="slide">
      <ErrorModal visible={isVisible} error={error} onClose={hideError} />
      <KeyboardAvoidingView behavior="padding" className="flex-1">
        <View className="flex-1 justify-end" style={{ backgroundColor: palette.scrim }}>
          <Sheet title="New Asset" subtitle="Add a new investment to track" onClose={onClose}>
            <ScrollView
              showsVerticalScrollIndicator={false}
              contentContainerStyle={{ paddingBottom: 4 }}
              style={{ maxHeight: height * 0.66 }}
              keyboardShouldPersistTaps="handled"
            >
              {/* Category Selector */}
              <View className="mb-4">
                <Text className={labelClass}>
                  Asset Category
                </Text>

                <View className="flex-row gap-2.5">
                  {CATEGORIES.map((item) => (
                    <TouchableOpacity
                      key={item}
                      onPress={() => {
                        haptic.select();
                        setCategory(item);
                      }}
                      accessibilityRole="button"
                      accessibilityLabel={CATEGORY_LABEL[item]}
                      accessibilityState={{ selected: category === item }}
                      className={`min-h-[60px] flex-1 justify-center rounded-2xl border py-2 ${
                        category === item
                          ? "border-gold bg-verdigris-deep"
                          : "border-verdigris-deep"
                      }`}
                    >
                      <View className="items-center">
                        <Ionicons
                          name={
                            item === "CASH"
                              ? "cash"
                              : item === "GOLD"
                                ? "diamond"
                                : item === "CRYPTO"
                                  ? "logo-bitcoin"
                                  : "trending-up"
                          }
                          size={20}
                          color={category === item ? palette.inkBright : palette.ink}
                        />
                        <Text
                          className={`text-[12px] leading-4 mt-1.5 ${
                            category === item
                              ? "font-sans-semibold text-ink-bright"
                              : "font-sans-medium text-ink"
                          }`}
                          maxFontSizeMultiplier={1.3}
                        >
                          {CATEGORY_LABEL[item]}
                        </Text>
                      </View>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>

              {/* Asset Name */}
              <View className="mb-3">
                <Text className={labelClass}>
                  Asset Name
                </Text>
                <TextInput
                  placeholder="e.g., Apple Stock, Bitcoin"
                  value={name}
                  onChangeText={setName}
                  placeholderTextColor={palette.inkFaint}
                  className={fieldClass}
                />
              </View>

              {/* Platform */}
              <View className="mb-3">
                <Text className={labelClass}>
                  Platform / Account
                </Text>
                <TextInput
                  placeholder="e.g., Maybank, Touch 'n Go, Luno"
                  value={platform}
                  onChangeText={setPlatform}
                  placeholderTextColor={palette.inkFaint}
                  className={fieldClass}
                />
                <Text className={hintClass}>
                  Where this asset is held — used to break down zakat
                  withdrawals per platform
                </Text>
              </View>

              {/* Gold weight + live pricing */}
              {category === "GOLD" && (
                <View className="mb-3">
                  <Text className={labelClass}>
                    Weight (grams)
                  </Text>
                  <TextInput
                    placeholder="e.g., 42"
                    keyboardType="decimal-pad"
                    value={quantity}
                    onChangeText={setQuantity}
                    placeholderTextColor={palette.inkFaint}
                    className={fieldClass}
                  />
                  <TouchableOpacity
                    onPress={() => quantity && setUseLiveGoldPrice((prev) => !prev)}
                    disabled={!quantity}
                    accessibilityRole="switch"
                    accessibilityLabel="Use live gold price"
                    accessibilityState={{ checked: useLiveGoldPrice, disabled: !quantity }}
                    className={`mt-3 min-h-[48px] flex-row items-center justify-between rounded-2xl border bg-ground-hi px-4 py-3 ${
                      useLiveGoldPrice ? "border-gold" : "border-verdigris-deep"
                    } ${!quantity ? "opacity-50" : ""}`}
                  >
                    <View className="flex-1 pr-3">
                      <Text className="font-sans-semibold text-[14px] leading-5 text-ink">
                        Use Live Gold Price
                      </Text>
                      <Text className="font-sans text-[14px] leading-5 text-ink-soft mt-0.5">
                        {quantity
                          ? "Value updates daily from Bank Negara Malaysia's gold price — no need to update it yourself"
                          : "Enter weight above first"}
                      </Text>
                    </View>
                    <Switch
                      value={useLiveGoldPrice}
                      onValueChange={setUseLiveGoldPrice}
                      disabled={!quantity}
                      trackColor={{ false: palette.trackOff, true: palette.verdigris }}
                      thumbColor={palette.ink}
                    />
                  </TouchableOpacity>
                </View>
              )}

              {/* Current Value */}
              <View className="mb-3">
                <Text className={labelClass}>
                  Current Value (RM)
                </Text>
                {platformTotal ? (
                  <View className="rounded-2xl border border-verdigris-deep bg-ground-hi px-4 py-3.5">
                    <Text className="font-sans text-[14px] leading-5 text-ink-soft">
                      Auto-computed from platform total below
                    </Text>
                  </View>
                ) : useLiveGoldPrice ? (
                  <View className="rounded-2xl border border-verdigris-deep bg-ground-hi px-4 py-3.5">
                    <Text className="font-sans text-[14px] leading-5 text-ink-soft">
                      Auto-computed from live gold price × weight
                    </Text>
                  </View>
                ) : (
                  <TextInput
                    placeholder="0.00"
                    keyboardType="decimal-pad"
                    value={value}
                    onChangeText={setValue}
                    placeholderTextColor={palette.inkFaint}
                    className={fieldClass}
                  />
                )}
              </View>

              {/* Advanced details toggle */}
              <TouchableOpacity
                onPress={() => setShowDetails((prev) => !prev)}
                accessibilityRole="button"
                accessibilityLabel="Add more details"
                accessibilityState={{ expanded: showDetails }}
                className="mb-4 min-h-[48px] flex-row items-center justify-between rounded-2xl border border-verdigris-deep px-4"
              >
                <Text className="font-sans-semibold text-[14px] leading-5 text-ink">
                  Add more details
                </Text>
                <Ionicons
                  name={showDetails ? "chevron-up" : "chevron-down"}
                  size={16}
                  color={palette.inkSoft}
                />
              </TouchableOpacity>

              {showDetails && (
                <>
                  {/* Quantity & Unit (optional context) — gold has its own
                      dedicated Weight field above instead, so it's not
                      duplicated here. */}
                  {category !== "GOLD" && (
                    <View className="mb-3 flex-row gap-3">
                      <View className="flex-1">
                        <Text className={labelClass}>
                          Quantity (Optional)
                        </Text>
                        <TextInput
                          placeholder="e.g., 15"
                          keyboardType="decimal-pad"
                          value={quantity}
                          onChangeText={setQuantity}
                          placeholderTextColor={palette.inkFaint}
                          className={fieldClass}
                        />
                      </View>
                      <View className="flex-1">
                        <Text className={labelClass}>
                          Unit
                        </Text>
                        <TextInput
                          placeholder="e.g., gram, BTC, shares"
                          value={unit}
                          onChangeText={setUnit}
                          placeholderTextColor={palette.inkFaint}
                          className={fieldClass}
                        />
                      </View>
                    </View>
                  )}

                  {/* Cost Basis */}
                  <View className="mb-4">
                    <Text className={labelClass}>
                      Cost Basis (Optional)
                    </Text>
                    <TextInput
                      placeholder="How much you paid in total (RM)"
                      keyboardType="decimal-pad"
                      value={costBasis}
                      onChangeText={setCostBasis}
                      placeholderTextColor={palette.inkFaint}
                      className={fieldClass}
                    />
                    <Text className={hintClass}>
                      {willBeGrouped
                        ? "This platform already has other entries — profit % will show combined on the platform card instead of here."
                        : "Used to calculate your profit % — leave empty to skip"}
                    </Text>
                  </View>

                  {/* Goal (Optional) */}
                  <View className="mb-4">
                    <Text className={labelClass}>
                      Goal Amount (Optional)
                    </Text>
                    <TextInput
                      placeholder="Target amount to reach"
                      keyboardType="decimal-pad"
                      value={goal}
                      onChangeText={setGoal}
                      placeholderTextColor={palette.inkFaint}
                      className={fieldClass}
                    />
                    <Text className={hintClass}>
                      Leave empty if you don&apos;t have a specific goal
                    </Text>
                  </View>

                  {/* Note */}
                  <View className="mb-4">
                    <Text className={labelClass}>
                      Note (Optional)
                    </Text>
                    <TextInput
                      placeholder="e.g., Holding for Ali, repay by Sept"
                      value={note}
                      onChangeText={setNote}
                      multiline
                      numberOfLines={2}
                      placeholderTextColor={palette.inkFaint}
                      className={fieldClass}
                      style={{ minHeight: 56, textAlignVertical: "top" }}
                    />
                  </View>

                  {/* Platform Total (auto-computed balance) */}
                  <View className="mb-4">
                    <Text className={labelClass}>
                      Platform Total (Optional)
                    </Text>
                    <TextInput
                      placeholder="e.g., 433 — TNG eWallet's real balance"
                      keyboardType="decimal-pad"
                      value={platformTotal}
                      onChangeText={setPlatformTotal}
                      placeholderTextColor={palette.inkFaint}
                      editable={!!platform}
                      className={`${fieldClass} ${
                        !platform ? "opacity-50" : ""
                      }`}
                    />
                    <Text className={hintClass}>
                      {platform
                        ? "Marks this as Platform's real total — its value becomes this total minus your other entries on the same platform. Use it for a balance that moves on its own, like interest."
                        : "Set a Platform above first"}
                    </Text>
                  </View>

                  {/* Include in Zakat calculation */}
                  <View className="mb-5 flex-row items-center justify-between rounded-2xl border border-verdigris-deep bg-ground-hi px-4 py-3.5">
                    <View className="flex-1 pr-3">
                      <Text className="font-sans-semibold text-[14px] leading-5 text-ink">
                        Include in Zakat Calculation
                      </Text>
                      <Text className="font-sans text-[14px] leading-5 text-ink-soft mt-0.5">
                        Turn off if this is money you&apos;re holding for someone
                        else
                      </Text>
                    </View>
                    <Switch
                      value={isCalculate}
                      onValueChange={setIsCalculate}
                      trackColor={{ false: palette.trackOff, true: palette.verdigris }}
                      thumbColor={palette.ink}
                    />
                  </View>
                </>
              )}

              {/* Actions */}
              <View className="gap-3">
                <SilverButton
                  label="Create Asset"
                  variant="primary"
                  full
                  disabled={disabled}
                  onPress={handleSave}
                />
                <SilverButton label="Cancel" variant="secondary" full onPress={onClose} />
              </View>
            </ScrollView>
          </Sheet>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
