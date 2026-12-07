import { AmountField } from "@/components/silver/amount-field";
import { fieldClass, labelClass } from "@/components/silver/field-styles";
import { Sheet } from "@/components/silver/sheet";
import { SheetHost } from "@/components/silver/sheet-host";
import { SilverButton } from "@/components/silver/silver-button";
import { SwitchRow } from "@/components/silver/switch-row";
import { useCreateAsset } from "@/services/asset";
import { Ionicons } from "@expo/vector-icons";
import { palette } from "@/constants/palette";
import { haptic } from "@/constants/motion";
import { ReactNode, useEffect, useState } from "react";
import {
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from "react-native";
import { ErrorModal } from "../modal/error-modal";
import { useErrorModal } from "../modal/useErrorModal";

type Props = {
  visible: boolean;
  onClose: () => void;
  /** Rendered under the sheet title (the quick-add mode switcher). */
  switcher?: ReactNode;
  /** Rendered inside the quick-add popup's own Modal. */
  embedded?: boolean;
};

export const CATEGORIES = ["CASH", "GOLD", "CRYPTO", "STOCK"] as const;

export const CATEGORY_LABEL: Record<(typeof CATEGORIES)[number], string> = {
  CASH: "Cash",
  GOLD: "Gold",
  CRYPTO: "Crypto",
  STOCK: "Stocks",
};

export const CATEGORY_ICON: Record<(typeof CATEGORIES)[number], keyof typeof Ionicons.glyphMap> = {
  CASH: "cash",
  GOLD: "diamond",
  CRYPTO: "logo-bitcoin",
  STOCK: "trending-up",
};

export function AddAssetModal({
  visible,
  onClose,
  switcher,
  embedded,
}: Props) {
  const [category, setCategory] = useState<
    "CASH" | "GOLD" | "CRYPTO" | "STOCK"
  >("CASH");
  const [name, setName] = useState("");
  const [label, setLabel] = useState("");
  const [value, setValue] = useState("");
  const [quantity, setQuantity] = useState("");
  const [unit, setUnit] = useState("");
  const [costBasis, setCostBasis] = useState("");
  const [note, setNote] = useState("");
  const [isZakatable, setIsZakatable] = useState(true);
  const [useLiveGoldPrice, setUseLiveGoldPrice] = useState(false);
  const [showDetails, setShowDetails] = useState(false);
  const [showProfit, setShowProfit] = useState(false);
  const { error, isVisible, hideError, showError } = useErrorModal();

  const { mutateAsync: createAsset } = useCreateAsset();
  // Re-seed the form every time the modal opens.
  useEffect(() => {
    if (!visible) return;
    setCategory("CASH");
    setName("");
    setLabel("");
    setValue("");
    setQuantity("");
    setUnit("");
    setCostBasis("");
    setNote("");
    setIsZakatable(true);
    setUseLiveGoldPrice(false);
    setShowDetails(false);
    setShowProfit(false);
  }, [visible]);

  // Live gold pricing only applies to GOLD — drop it if the category changes.
  useEffect(() => {
    if (category !== "GOLD") setUseLiveGoldPrice(false);
  }, [category]);

  const handleSave = async () => {
    const data = {
      name: name.trim(),
      label: label.trim() || undefined,
      note: note || undefined,
      category,
      amount: useLiveGoldPrice ? undefined : value ? Number(value) : undefined,
      quantity: quantity ? Number(quantity) : undefined,
      unit: useLiveGoldPrice ? "gram" : unit || undefined,
      cost_basis: costBasis ? Number(costBasis) : undefined,
      is_zakatable: isZakatable,
      is_mine: isZakatable,
      use_live_gold_price: useLiveGoldPrice,
    };

    try {
      await createAsset(data);
      haptic.success();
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
    !name || (useLiveGoldPrice && !quantity);
  const { height } = useWindowDimensions();

  const derivedValueNote = useLiveGoldPrice
    ? "Worked out from today's gold price × your weight"
    : undefined;

  return (
    <SheetHost visible={visible} onClose={onClose} embedded={embedded}>
      <ErrorModal visible={isVisible} error={error} onClose={hideError} />
          <Sheet
            title="New account"
            subtitle="Where you keep it. Add what it holds now or later"
            onClose={onClose}
            header={switcher}
            footer={
              <SilverButton
                label="Create account"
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
                <Text className={labelClass}>Account name</Text>
                <TextInput
                  placeholder="e.g., Maybank, Luno, Moomoo"
                  value={name}
                  onChangeText={setName}
                  placeholderTextColor={palette.inkFaint}
                  selectionColor={palette.verdigrisLt}
                  className={fieldClass}
                />
              </View>

              <View className="mb-4">
                <Text className={labelClass}>Label (optional)</Text>
                <TextInput
                  placeholder="e.g., Bitcoin, Emergency fund"
                  value={label}
                  onChangeText={setLabel}
                  placeholderTextColor={palette.inkFaint}
                  selectionColor={palette.verdigrisLt}
                  className={fieldClass}
                />
                <Text className="mt-1.5 font-sans text-[12px] leading-4 text-ink-soft">
                  Names what you hold in this account. Leave empty to use the account name.
                </Text>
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
                  label="Amount (optional)"
                  value={value}
                  onChangeText={setValue}
                  derivedNote={derivedValueNote}
                  hint={useLiveGoldPrice ? undefined : "Leave empty to add allocations later, like different tokens."}
                />
              </View>

              <View className="mb-5">
                <SwitchRow
                  title="Zakatable?"
                  description="Counts toward your assets, net worth and zakat. Turn off if it isn't yours."
                  value={isZakatable}
                  onValueChange={setIsZakatable}
                />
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
                    Quantity, note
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

                  <View>
                    <Text className={labelClass}>Note</Text>
                    <TextInput
                      placeholder="e.g., Held for Ali, repay by Sept"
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
                </View>
              )}

              {/* Profit tracking, collapsed by default */}
              <TouchableOpacity
                onPress={() => setShowProfit((prev) => !prev)}
                accessibilityRole="button"
                accessibilityLabel="Track profit (optional)"
                accessibilityState={{ expanded: showProfit }}
                className="mt-3 min-h-[56px] flex-row items-center justify-between rounded-2xl border border-verdigris-deep px-4 py-2"
              >
                <View className="flex-1 pr-3">
                  <Text className="font-sans-semibold text-[14px] leading-5 text-ink">
                    Track profit (optional)
                  </Text>
                  <Text className="font-sans text-[12px] leading-4 text-ink-soft">
                    What you paid
                  </Text>
                </View>
                <Ionicons
                  name={showProfit ? "chevron-up" : "chevron-down"}
                  size={16}
                  color={palette.inkSoft}
                />
              </TouchableOpacity>

              {showProfit && (
                <View className="mt-4 gap-4">
                  <AmountField
                    label="Amount paid"
                    value={costBasis}
                    onChangeText={setCostBasis}
                    placeholder="Total you paid"
                    hint="Used to work out your profit %."
                  />
                </View>
              )}
            </ScrollView>
          </Sheet>
    </SheetHost>
  );
}
