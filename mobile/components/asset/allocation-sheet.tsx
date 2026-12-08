import { CATEGORIES, CATEGORY_ICON, CATEGORY_LABEL } from "@/components/asset/add-asset";
import { Ionicons } from "@expo/vector-icons";
import { ErrorModal } from "@/components/modal/error-modal";
import { useErrorModal } from "@/components/modal/useErrorModal";
import { AmountField } from "@/components/silver/amount-field";
import { fieldClass, labelClass } from "@/components/silver/field-styles";
import { Sheet } from "@/components/silver/sheet";
import { SheetHost } from "@/components/silver/sheet-host";
import { SilverButton } from "@/components/silver/silver-button";
import { SwitchRow } from "@/components/silver/switch-row";
import { haptic } from "@/constants/motion";
import { palette } from "@/constants/palette";
import { AssetAllocation, AssetCategory } from "@/interface/asset";
import { useAddAllocation, useSetDefaultAllocation, useUpdateAllocation } from "@/services/asset";
import { DEFAULT_LINE_EXPLAINER } from "@/components/asset/default-line";
import { useEffect, useState } from "react";
import { ScrollView, Text, TextInput, TouchableOpacity, View } from "react-native";

type Props = {
  visible: boolean;
  onClose: () => void;
  asset: { id: number; name: string };
  allocation?: AssetAllocation | null;
  defaultCategory?: AssetCategory;
};

const numText = (n: number | null | undefined) => (n === null || n === undefined ? "" : String(n));

/** Add / edit sheet for one allocation (the unit that carries category, value and zakat status). */
export function AllocationSheet({ visible, onClose, asset, allocation, defaultCategory }: Props) {
  const [label, setLabel] = useState("");
  const [category, setCategory] = useState<AssetCategory>("CASH");
  const [amount, setAmount] = useState("");
  const [quantity, setQuantity] = useState("");
  const [unit, setUnit] = useState("");
  const [showTrack, setShowTrack] = useState(false);
  const [costBasis, setCostBasis] = useState("");
  const [zakatable, setZakatable] = useState(true);
  const [liveGold, setLiveGold] = useState(false);
  const [isDefault, setIsDefault] = useState(false);
  const { mutateAsync: setDefaultAllocation } = useSetDefaultAllocation();
  const [saving, setSaving] = useState(false);
  const { mutateAsync: addAllocation } = useAddAllocation();
  const { mutateAsync: updateAllocation } = useUpdateAllocation();
  const { error, isVisible, hideError, showError } = useErrorModal();

  useEffect(() => {
    if (!visible) return;
    setSaving(false);
    if (allocation) {
      setLabel(allocation.label ?? "");
      setCategory(allocation.category);
      setAmount(numText(allocation.amount));
      setQuantity(numText(allocation.quantity));
      setUnit(allocation.unit ?? "");
      setCostBasis(numText(allocation.cost_basis));
      setShowTrack(allocation.cost_basis !== null && allocation.cost_basis !== undefined);
      setZakatable(allocation.is_zakatable && allocation.is_mine);
      setLiveGold(allocation.category === "GOLD" && allocation.use_live_gold_price);
      setIsDefault(allocation.is_default);
    } else {
      setLabel("");
      setCategory(defaultCategory ?? "CASH");
      setAmount("");
      setQuantity("");
      setUnit("");
      setCostBasis("");
      setShowTrack(false);
      setZakatable(true);
      setLiveGold(false);
      setIsDefault(false);
    }
    // Re-seed only when the sheet opens or targets a different allocation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, allocation?.id]);

  const isGold = category === "GOLD";
  const useLive = isGold && liveGold;
  const parsedAmount = Number(amount);
  const parsedQty = Number(quantity);
  const qtyOk = quantity.trim() !== "" && Number.isFinite(parsedQty) && parsedQty > 0;
  const amountOk = amount.trim() !== "" && Number.isFinite(parsedAmount);
  const disabled = saving || (useLive ? !qtyOk : !amountOk);

  const handleSave = async () => {
    try {
      setSaving(true);
      const qty = quantity.trim() !== "" && Number.isFinite(parsedQty) ? parsedQty : null;
      const cost = showTrack && costBasis.trim() !== "" && Number.isFinite(Number(costBasis)) ? Number(costBasis) : null;
      const payload = {
        label: label.trim(),
        category,
        amount: useLive ? 0 : parsedAmount,
        quantity: qty,
        unit: useLive ? "gram" : unit.trim() || null,
        cost_basis: cost,
        // One switch: off means excluded from assets, net worth and zakat.
        is_zakatable: zakatable,
        is_mine: zakatable,
        use_live_gold_price: useLive,
      };
      const saved = allocation
        ? await updateAllocation({ id: allocation.id, ...payload })
        : await addAllocation({ asset_id: asset.id, ...payload });
      if (isDefault && !saved.is_default) await setDefaultAllocation(saved.id);
      haptic.success();
      onClose();
    } catch (err: any) {
      haptic.error();
      showError({ message: err?.message ?? "Could not save allocation" } as any);
    } finally {
      setSaving(false);
    }
  };

  return (
    <SheetHost visible={visible} onClose={onClose}>
      <ErrorModal visible={isVisible} error={error} onClose={hideError} />
      <Sheet
        title={allocation ? "Edit allocation" : "Add allocation"}
        subtitle={`In ${asset.name}`}
        onClose={onClose}
        footer={
          <SilverButton
            label={saving ? "Saving..." : "Save"}
            variant="primary"
            full
            disabled={disabled}
            onPress={handleSave}
          />
        }
      >
        <ScrollView
          style={{ maxHeight: 460 }}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
        >
          <View className="mb-4">
            <Text className={labelClass}>Label (optional)</Text>
            <TextInput
              placeholder="e.g. BTC, Cashback, Held for Ali"
              value={label}
              onChangeText={setLabel}
              placeholderTextColor={palette.inkFaint}
              selectionColor={palette.verdigrisLt}
              className={fieldClass}
            />
          </View>

          <View className="mb-4">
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
                      selected ? "border-verdigris-lt bg-verdigris-deep" : "border-verdigris-deep"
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

          <View className="mb-4">
            <AmountField
              label="Amount"
              value={amount}
              onChangeText={setAmount}
              allowNegative
              hint={useLive ? undefined : "Type a minus for a withdrawal"}
              derivedNote={useLive ? "Auto-computed from live gold price × weight" : undefined}
            />
          </View>

          <View className="mb-4 flex-row gap-3">
            <View className="flex-1">
              <Text className={labelClass}>{useLive ? "Weight (grams)" : "Quantity (optional)"}</Text>
              <TextInput
                placeholder="e.g. 15"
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
                placeholder="e.g. gram, BTC"
                value={useLive ? "gram" : unit}
                onChangeText={setUnit}
                editable={!useLive}
                placeholderTextColor={palette.inkFaint}
                selectionColor={palette.verdigrisLt}
                className={`${fieldClass} ${useLive ? "opacity-50" : ""}`}
              />
            </View>
          </View>

          {isGold && (
            <View className="mb-4">
              <SwitchRow
                title="Use live gold price"
                description={
                  qtyOk || liveGold
                    ? "Value updates daily from Bank Negara Malaysia's gold price"
                    : "Enter the weight in grams above first"
                }
                value={liveGold}
                onValueChange={setLiveGold}
                disabled={!qtyOk && !liveGold}
              />
            </View>
          )}

          <TouchableOpacity
            onPress={() => setShowTrack(!showTrack)}
            accessibilityRole="button"
            accessibilityState={{ expanded: showTrack }}
            className="min-h-[44px] flex-row items-center justify-between"
          >
            <Text className="font-sans-semibold text-[14px] leading-5 text-ink">Track profit (optional)</Text>
            <Text className="font-sans text-[14px] leading-5 text-ink-soft">{showTrack ? "Hide" : "Show"}</Text>
          </TouchableOpacity>
          {showTrack && (
            <View className="mb-4">
              <AmountField
                label="Amount paid (cost basis)"
                value={costBasis}
                onChangeText={setCostBasis}
                hint="Used to work out your profit. Leave empty to skip."
              />
            </View>
          )}

          <View className="mt-2">
            <SwitchRow
              title="Default payment line"
              description={
                allocation?.is_default
                  ? `${DEFAULT_LINE_EXPLAINER} To change it, turn this on for another line.`
                  : DEFAULT_LINE_EXPLAINER
              }
              value={isDefault}
              onValueChange={setIsDefault}
              // Every account keeps one default: it moves by choosing another line, not by switching this one off.
              disabled={!!allocation?.is_default}
            />
          </View>

          <View className="mb-3 mt-3">
            <SwitchRow
              title="Zakatable?"
              description="Counts toward your assets, net worth and zakat. Turn off if it isn't yours."
              value={zakatable}
              onValueChange={setZakatable}
            />
          </View>
        </ScrollView>
      </Sheet>
    </SheetHost>
  );
}
