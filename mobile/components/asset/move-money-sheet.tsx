import { canTakeDifference } from "@/components/asset/set-total-sheet";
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
import { useMoveBetweenAllocations } from "@/services/asset";
import { useEffect, useMemo, useState } from "react";
import { ScrollView, Text, TouchableOpacity, View } from "react-native";

type Props = {
  visible: boolean;
  onClose: () => void;
  asset: { id: number; name: string };
  allocations: AssetAllocation[];
};

/** Moving needs two lines that hold a typed amount and count in the total. */
export const canMoveMoney = (allocations: AssetAllocation[]) => allocations.filter(canTakeDifference).length >= 2;

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Move money between two lines of the same account, e.g. from spending to
 * savings. Not a transaction: nothing enters or leaves the account, so the
 * total and the spending figures stay as they are.
 */
export function MoveMoneySheet({ visible, onClose, asset, allocations }: Props) {
  const { formatRM } = useFormatRM();
  const { mutateAsync: move } = useMoveBetweenAllocations();
  const { error, isVisible, hideError, showError } = useErrorModal();
  const [value, setValue] = useState("");
  const [fromId, setFromId] = useState<number | null>(null);
  const [toId, setToId] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);

  const lines = useMemo(() => allocations.filter(canTakeDifference), [allocations]);
  const nameOf = (a?: AssetAllocation) => (a ? a.label?.trim() || asset.name : "");

  useEffect(() => {
    if (!visible) return;
    setSaving(false);
    setValue("");
    // From: the default line if it holds money, else the first that does.
    const from =
      lines.find((a) => a.is_default && a.amount > 0) ?? lines.find((a) => a.amount > 0) ?? lines[0];
    setFromId(from?.id ?? null);
    setToId(lines.find((a) => a.id !== from?.id)?.id ?? null);
    // Seed only when the sheet opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const from = lines.find((a) => a.id === fromId);
  const to = lines.find((a) => a.id === toId);
  const parsed = round2(Number(value));
  const valid = value.trim() !== "" && Number.isFinite(parsed) && parsed > 0;
  const tooMuch = valid && !!from && parsed > round2(from.amount);
  const disabled = saving || !valid || tooMuch || !from || !to;

  const pickFrom = (id: number) => {
    haptic.select();
    setFromId(id);
    // Keep the two ends different: bump To off the line just picked as From.
    if (id === toId) setToId(lines.find((a) => a.id !== id)?.id ?? null);
  };
  const pickTo = (id: number) => {
    haptic.select();
    setToId(id);
    if (id === fromId) setFromId(lines.find((a) => a.id !== id)?.id ?? null);
  };

  const save = async () => {
    if (!from || !to) return;
    try {
      setSaving(true);
      await move({ fromId: from.id, toId: to.id, amount: parsed });
      haptic.success();
      onClose();
    } catch (err: any) {
      haptic.error();
      showError({ message: err?.message ?? "Could not move the money" } as any);
    } finally {
      setSaving(false);
    }
  };

  const hint = !valid
    ? "Type how much to move. The account total stays the same and it's not counted as spending."
    : tooMuch
      ? `${nameOf(from)} only holds ${formatRM(from!.amount, { decimals: true })}.`
      : from && to
        ? `${nameOf(from)} goes to ${formatRM(from.amount - parsed, { decimals: true })}, ${nameOf(to)} to ${formatRM(to.amount + parsed, { decimals: true })}. Total stays the same.`
        : "";

  return (
    <SheetHost visible={visible} onClose={onClose}>
      <ErrorModal visible={isVisible} error={error} onClose={hideError} />
      <Sheet
        title="Move money"
        subtitle={`Between lines of ${asset.name}`}
        onClose={onClose}
        footer={<SilverButton label={saving ? "Moving..." : "Move"} variant="primary" full disabled={disabled} onPress={save} />}
      >
        <ScrollView style={{ maxHeight: 520 }} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
          <View className="mb-4">
            <AmountField label="Amount" value={value} onChangeText={setValue} />
          </View>

          <Text className={labelClass}>From</Text>
          <LineChoices lines={lines} selectedId={fromId} onPick={pickFrom} nameOf={nameOf} formatRM={formatRM} />

          <Text className={`${labelClass} mt-4`}>To</Text>
          <LineChoices lines={lines} selectedId={toId} onPick={pickTo} nameOf={nameOf} formatRM={formatRM} />

          <Text
            className={`mb-3 mt-3 font-sans text-[13px] leading-5 ${tooMuch ? "text-ink" : "text-ink-soft"}`}
            style={{ fontVariant: ["tabular-nums"] }}
          >
            {hint}
          </Text>
        </ScrollView>
      </Sheet>
    </SheetHost>
  );
}

function LineChoices({
  lines,
  selectedId,
  onPick,
  nameOf,
  formatRM,
}: {
  lines: AssetAllocation[];
  selectedId: number | null;
  onPick: (id: number) => void;
  nameOf: (a?: AssetAllocation) => string;
  formatRM: ReturnType<typeof useFormatRM>["formatRM"];
}) {
  return (
    <View accessibilityRole="radiogroup">
      {lines.map((a, i) => {
        const selected = a.id === selectedId;
        const title = nameOf(a);
        return (
          <TouchableOpacity
            key={a.id}
            onPress={() => onPick(a.id)}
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
    </View>
  );
}
