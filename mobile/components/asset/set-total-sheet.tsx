import { ErrorModal } from "@/components/modal/error-modal";
import { useErrorModal } from "@/components/modal/useErrorModal";
import { AmountField } from "@/components/silver/amount-field";
import { labelClass } from "@/components/silver/field-styles";
import { Sheet } from "@/components/silver/sheet";
import { SheetHost } from "@/components/silver/sheet-host";
import { SilverButton } from "@/components/silver/silver-button";
import { haptic } from "@/constants/motion";
import { palette } from "@/constants/palette";
import { useFormatRM } from "@/hooks/use-format-rm";
import { AssetAllocation } from "@/interface/asset";
import { useSetAccountTotal } from "@/services/asset";
import { useEffect, useMemo, useState } from "react";
import { ScrollView, Text, TouchableOpacity, View } from "react-native";

type Props = {
  visible: boolean;
  onClose: () => void;
  asset: { id: number; name: string };
  allocations: AssetAllocation[];
};

/**
 * Lines that can take a difference or be moved to and from: any line not valued by
 * live gold price, including ones held for others (they are in the account's balance).
 */
export const canTakeDifference = (a: AssetAllocation) => !a.use_live_gold_price;

/**
 * Set an account's total in one go. The person types what the account holds
 * now; the gap to what its lines add up to is put on the line they choose
 * (the payment line by default), so nobody subtracts by hand.
 */
export function SetTotalSheet({ visible, onClose, asset, allocations }: Props) {
  const { formatRM } = useFormatRM();
  const { mutateAsync: setTotal } = useSetAccountTotal();
  const { error, isVisible, hideError, showError } = useErrorModal();
  const [value, setValue] = useState("");
  const [targetId, setTargetId] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);

  const current = useMemo(
    // What the account really holds, money held for others included.
    () => allocations.reduce((s, a) => s + a.amount, 0),
    [allocations],
  );
  const targets = useMemo(() => allocations.filter(canTakeDifference), [allocations]);

  useEffect(() => {
    if (!visible) return;
    setSaving(false);
    setValue(current.toFixed(2));
    setTargetId((targets.find((a) => a.is_default) ?? targets[0])?.id ?? null);
    // Seed only when the sheet opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const parsed = Number(value);
  const valid = value.trim() !== "" && Number.isFinite(parsed);
  const delta = valid ? Math.round((parsed - current) * 100) / 100 : 0;
  const target = targets.find((a) => a.id === targetId);
  const targetName = target ? target.label?.trim() || asset.name : "";
  const disabled = saving || !valid || targetId === null || delta === 0;

  const save = async () => {
    if (targetId === null) return;
    try {
      setSaving(true);
      await setTotal({ assetId: asset.id, total: parsed, allocationId: targetId });
      haptic.success();
      onClose();
    } catch (err: any) {
      haptic.error();
      showError({ message: err?.message ?? "Could not update the total" } as any);
    } finally {
      setSaving(false);
    }
  };

  return (
    <SheetHost visible={visible} onClose={onClose}>
      <ErrorModal visible={isVisible} error={error} onClose={hideError} />
      <Sheet
        title="Set account total"
        subtitle={`${asset.name} · now ${formatRM(current, { decimals: true })}`}
        onClose={onClose}
        footer={<SilverButton label={saving ? "Saving..." : "Save"} variant="primary" full disabled={disabled} onPress={save} />}
      >
        <ScrollView style={{ maxHeight: 460 }} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
          <View className="mb-4">
            <AmountField label="New total" value={value} onChangeText={setValue} />
          </View>

          <Text className={labelClass}>The difference goes to</Text>
          {targets.map((a, i) => {
            const selected = a.id === targetId;
            const title = a.label?.trim() || asset.name;
            return (
              <TouchableOpacity
                key={a.id}
                onPress={() => {
                  haptic.select();
                  setTargetId(a.id);
                }}
                accessibilityRole="radio"
                accessibilityState={{ selected }}
                accessibilityLabel={title}
                className="min-h-[52px] flex-row items-center gap-3 py-2"
                style={i > 0 ? { borderTopWidth: 1, borderTopColor: palette.hairlineSoft } : undefined}
              >
                <View
                  className="h-5 w-5 items-center justify-center rounded-full border"
                  style={{ borderColor: selected ? palette.verdigrisLt : palette.hairline }}
                >
                  {selected && <View className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: palette.verdigrisLt }} />}
                </View>
                <View className="flex-1">
                  <Text className="font-sans-semibold text-[15px] leading-5 text-ink" numberOfLines={1}>
                    {title}
                    {a.is_default ? "  ·  Default" : ""}
                  </Text>
                </View>
                <Text className="font-sans text-[14px] leading-5 text-ink-soft" style={{ fontVariant: ["tabular-nums"] }}>
                  {formatRM(a.amount, { decimals: true })}
                </Text>
              </TouchableOpacity>
            );
          })}

          <Text className="mb-3 mt-3 font-sans text-[13px] leading-5 text-ink-soft" style={{ fontVariant: ["tabular-nums"] }}>
            {!valid
              ? "Type the total the account holds now."
              : delta === 0
                ? "Same as now. Nothing to change."
                : `${targetName} ${delta > 0 ? "goes up" : "goes down"} by ${formatRM(Math.abs(delta), { decimals: true })}, to ${formatRM((target?.amount ?? 0) + delta, { decimals: true })}.`}
          </Text>
        </ScrollView>
      </Sheet>
    </SheetHost>
  );
}
