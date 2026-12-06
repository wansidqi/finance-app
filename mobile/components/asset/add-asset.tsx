import { AmountField } from "@/components/silver/amount-field";
import { fieldClass, hintClass, labelClass } from "@/components/silver/field-styles";
import { Sheet } from "@/components/silver/sheet";
import { SilverButton } from "@/components/silver/silver-button";
import { SwitchRow } from "@/components/silver/switch-row";
import { useCreateAsset, useGetAssets, useUpdateAsset } from "@/services/asset";
import { Ionicons } from "@expo/vector-icons";
import { palette } from "@/constants/palette";
import { haptic } from "@/constants/motion";
import { ReactNode, useEffect, useState } from "react";
import {
  Modal,
  ScrollView,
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
  /** Rendered under the sheet title (the quick-add mode switcher). */
  switcher?: ReactNode;
};

export const CATEGORIES = ["CASH", "GOLD", "CRYPTO", "STOCK"] as const;

export const CATEGORY_LABEL: Record<(typeof CATEGORIES)[number], string> = {
  CASH: "Cash",
  GOLD: "Gold",
  CRYPTO: "Crypto",
  STOCK: "Stocks",
};

const CATEGORY_ICON: Record<(typeof CATEGORIES)[number], keyof typeof Ionicons.glyphMap> = {
  CASH: "cash",
  GOLD: "diamond",
  CRYPTO: "logo-bitcoin",
  STOCK: "trending-up",
};

export function AddAssetModal({
  visible,
  onClose,
  initialPlatform,
  linkAssetId,
  switcher,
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

  const derivedValueNote = platformTotal
    ? "Worked out from the platform total under More details"
    : useLiveGoldPrice
      ? "Worked out from today's gold price × your weight"
      : undefined;

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <ErrorModal visible={isVisible} error={error} onClose={hideError} />
      <KeyboardAvoidingView behavior="padding" className="flex-1">
        <View className="flex-1 justify-end" style={{ backgroundColor: palette.scrim }}>
          <Sheet
            title="New asset"
            subtitle="What you hold, and what it's worth today"
            onClose={onClose}
            header={switcher}
            footer={
              <SilverButton
                label="Create asset"
                variant="primary"
                full
                disabled={disabled}
                onPress={handleSave}
              />
            }
          >
            <ScrollView
              showsVerticalScrollIndicator={false}
              contentContainerStyle={{ paddingBottom: 4 }}
              style={{ maxHeight: height * 0.56 }}
              keyboardShouldPersistTaps="handled"
            >
              {/* Category: four equal choices in one row */}
              <View className="mb-5">
                <Text className={labelClass}>Category</Text>
                <View className="flex-row gap-2">
                  {CATEGORIES.map((item) => {
                    const selected = category === item;
                    return (
                      <TouchableOpacity
                        key={item}
                        onPress={() => {
                          haptic.select();
                          setCategory(item);
                        }}
                        accessibilityRole="button"
                        accessibilityLabel={CATEGORY_LABEL[item]}
                        accessibilityState={{ selected }}
                        className={`min-h-[64px] flex-1 items-center justify-center rounded-2xl border py-2 ${
                          selected
                            ? "border-verdigris-lt bg-verdigris-deep"
                            : "border-verdigris-deep"
                        }`}
                      >
                        <Ionicons
                          name={CATEGORY_ICON[item]}
                          size={20}
                          color={selected ? palette.verdigrisLt : palette.inkSoft}
                        />
                        <Text
                          className={`mt-1.5 text-[12px] leading-4 ${
                            selected ? "font-sans-semibold text-ink-bright" : "font-sans-medium text-ink"
                          }`}
                          maxFontSizeMultiplier={1.3}
                        >
                          {CATEGORY_LABEL[item]}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>

              {/* The essentials: name, then value */}
              <View className="mb-4">
                <Text className={labelClass}>Name</Text>
                <TextInput
                  placeholder="e.g., Apple stock, Bitcoin"
                  value={name}
                  onChangeText={setName}
                  placeholderTextColor={palette.inkFaint}
                  selectionColor={palette.verdigrisLt}
                  className={fieldClass}
                />
              </View>

              {category === "GOLD" && (
                <View className="mb-4 gap-3">
                  <View>
                    <Text className={labelClass}>Weight (grams)</Text>
                    <TextInput
                      placeholder="e.g., 42"
                      keyboardType="decimal-pad"
                      value={quantity}
                      onChangeText={setQuantity}
                      placeholderTextColor={palette.inkFaint}
                      selectionColor={palette.verdigrisLt}
                      className={fieldClass}
                    />
                  </View>
                  <SwitchRow
                    title="Use live gold price"
                    description={
                      quantity
                        ? "Updates daily from Bank Negara Malaysia, so you never edit it yourself"
                        : "Enter the weight first"
                    }
                    value={useLiveGoldPrice}
                    onValueChange={setUseLiveGoldPrice}
                    disabled={!quantity}
                  />
                </View>
              )}

              <View className="mb-4">
                <AmountField
                  label="Current value"
                  value={value}
                  onChangeText={setValue}
                  derivedNote={derivedValueNote}
                />
              </View>

              <View className="mb-5">
                <Text className={labelClass}>Platform or account</Text>
                <TextInput
                  placeholder="e.g., Maybank, Touch 'n Go, Luno"
                  value={platform}
                  onChangeText={setPlatform}
                  placeholderTextColor={palette.inkFaint}
                  selectionColor={palette.verdigrisLt}
                  className={fieldClass}
                />
                <Text className={hintClass}>Optional. Lets zakat withdrawals be split by platform.</Text>
              </View>

              {/* Everything else, one tap away */}
              <TouchableOpacity
                onPress={() => setShowDetails((prev) => !prev)}
                accessibilityRole="button"
                accessibilityLabel="More details"
                accessibilityState={{ expanded: showDetails }}
                className="min-h-[56px] flex-row items-center justify-between rounded-2xl border border-verdigris-deep px-4 py-2"
              >
                <View className="flex-1 pr-3">
                  <Text className="font-sans-semibold text-[14px] leading-5 text-ink">More details</Text>
                  <Text className="font-sans text-[12px] leading-4 text-ink-soft">
                    Cost basis, goal, note, zakat
                  </Text>
                </View>
                <Ionicons
                  name={showDetails ? "chevron-up" : "chevron-down"}
                  size={16}
                  color={palette.inkSoft}
                />
              </TouchableOpacity>

              {showDetails && (
                <View className="mt-4 gap-4">
                  {/* Gold has its own Weight field above, so Quantity/Unit
                      would duplicate it. */}
                  {category !== "GOLD" && (
                    <View className="flex-row gap-3">
                      <View className="flex-1">
                        <Text className={labelClass}>Quantity</Text>
                        <TextInput
                          placeholder="e.g., 15"
                          keyboardType="decimal-pad"
                          value={quantity}
                          onChangeText={setQuantity}
                          placeholderTextColor={palette.inkFaint}
                          selectionColor={palette.verdigrisLt}
                          className={fieldClass}
                        />
                      </View>
                      <View className="flex-1">
                        <Text className={labelClass}>Unit</Text>
                        <TextInput
                          placeholder="e.g., shares"
                          value={unit}
                          onChangeText={setUnit}
                          placeholderTextColor={palette.inkFaint}
                          selectionColor={palette.verdigrisLt}
                          className={fieldClass}
                        />
                      </View>
                    </View>
                  )}

                  <AmountField
                    label="Cost basis"
                    value={costBasis}
                    onChangeText={setCostBasis}
                    placeholder="Total you paid"
                    hint={
                      willBeGrouped
                        ? "This platform already has other entries, so profit % shows combined on the platform card."
                        : "Used to work out your profit %. Leave empty to skip."
                    }
                  />

                  <AmountField
                    label="Goal"
                    value={goal}
                    onChangeText={setGoal}
                    placeholder="Target amount"
                    hint="Leave empty if there's no target."
                  />

                  <AmountField
                    label="Platform total"
                    value={platformTotal}
                    onChangeText={setPlatformTotal}
                    placeholder="Real balance on the platform"
                    editable={!!platform}
                    hint={
                      platform
                        ? "This entry's value becomes this total minus your other entries here. Use it for a balance that moves on its own, like interest."
                        : "Set a platform first."
                    }
                  />

                  <View>
                    <Text className={labelClass}>Note</Text>
                    <TextInput
                      placeholder="e.g., Holding for Ali, repay by Sept"
                      value={note}
                      onChangeText={setNote}
                      multiline
                      numberOfLines={2}
                      placeholderTextColor={palette.inkFaint}
                      selectionColor={palette.verdigrisLt}
                      className={fieldClass}
                      style={{ minHeight: 56, textAlignVertical: "top" }}
                    />
                  </View>

                  <SwitchRow
                    title="Include in zakat"
                    description="Turn off if this is money you're holding for someone else"
                    value={isCalculate}
                    onValueChange={setIsCalculate}
                  />
                </View>
              )}
            </ScrollView>
          </Sheet>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
