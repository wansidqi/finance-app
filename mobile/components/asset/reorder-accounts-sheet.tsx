import { ErrorModal } from "@/components/modal/error-modal";
import { useErrorModal } from "@/components/modal/useErrorModal";
import { Sheet } from "@/components/silver/sheet";
import { SheetHost } from "@/components/silver/sheet-host";
import { SilverButton } from "@/components/silver/silver-button";
import { haptic } from "@/constants/motion";
import { palette } from "@/constants/palette";
import { useReorderAssets } from "@/services/asset";
import { Ionicons } from "@expo/vector-icons";
import { useEffect, useState } from "react";
import { ScrollView, Text, TouchableOpacity, View } from "react-native";

type Props = {
  visible: boolean;
  onClose: () => void;
  /** Accounts in their current order. */
  accounts: { id: number; name: string }[];
};

/** Put the account cards in the order you want; the first one is in front on Home. */
export function ReorderAccountsSheet({ visible, onClose, accounts }: Props) {
  const [order, setOrder] = useState<number[]>([]);
  const [saving, setSaving] = useState(false);
  const { mutateAsync: reorder } = useReorderAssets();
  const { error, isVisible, hideError, showError } = useErrorModal();

  useEffect(() => {
    if (!visible) return;
    setSaving(false);
    setOrder(accounts.map((a) => a.id));
    // Seed only when the sheet opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const byId = new Map(accounts.map((a) => [a.id, a]));
  const move = (from: number, to: number) => {
    if (to < 0 || to >= order.length) return;
    haptic.select();
    setOrder((prev) => {
      const next = [...prev];
      const [item] = next.splice(from, 1);
      next.splice(to, 0, item);
      return next;
    });
  };

  const save = async () => {
    try {
      setSaving(true);
      await reorder(order);
      haptic.success();
      onClose();
    } catch (err: any) {
      haptic.error();
      showError({ message: err?.message ?? "Could not save the order" } as any);
    } finally {
      setSaving(false);
    }
  };

  const Arrow = ({ icon, label, disabled, onPress }: { icon: "arrow-up" | "arrow-down"; label: string; disabled: boolean; onPress: () => void }) => (
    <TouchableOpacity
      onPress={onPress}
      disabled={disabled}
      hitSlop={4}
      accessibilityRole="button"
      accessibilityLabel={label}
      className="h-11 w-11 items-center justify-center"
      style={{ opacity: disabled ? 0.3 : 1 }}
    >
      <Ionicons name={icon} size={20} color={palette.ink} />
    </TouchableOpacity>
  );

  return (
    <SheetHost visible={visible} onClose={onClose}>
      <ErrorModal visible={isVisible} error={error} onClose={hideError} />
      <Sheet
        title="Reorder accounts"
        subtitle="The first one shows in front on Home"
        onClose={onClose}
        footer={<SilverButton label={saving ? "Saving..." : "Save order"} variant="primary" full disabled={saving} onPress={save} />}
      >
        <ScrollView style={{ maxHeight: 420 }} showsVerticalScrollIndicator={false}>
          {order.map((id, i) => {
            const a = byId.get(id);
            if (!a) return null;
            return (
              <View
                key={id}
                className="min-h-[56px] flex-row items-center"
                style={i > 0 ? { borderTopWidth: 1, borderTopColor: palette.hairlineSoft } : undefined}
              >
                <Text className="w-7 font-sans text-[13px] leading-5 text-ink-soft" style={{ fontVariant: ["tabular-nums"] }}>
                  {i + 1}
                </Text>
                <Text className="flex-1 font-sans-semibold text-[15px] leading-5 text-ink" numberOfLines={1}>
                  {a.name}
                </Text>
                <Arrow icon="arrow-up" label={`Move ${a.name} up`} disabled={i === 0} onPress={() => move(i, i - 1)} />
                <Arrow icon="arrow-down" label={`Move ${a.name} down`} disabled={i === order.length - 1} onPress={() => move(i, i + 1)} />
              </View>
            );
          })}
        </ScrollView>
      </Sheet>
    </SheetHost>
  );
}
