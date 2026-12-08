import { CATEGORY_LABEL } from "@/components/asset/add-asset";
import { exclusionReason } from "@/components/asset/account-zakat";
import { parseStamp } from "@/components/asset/account-trend";
import { Sheet } from "@/components/silver/sheet";
import { SheetHost } from "@/components/silver/sheet-host";
import { SilverButton } from "@/components/silver/silver-button";
import { categoryColor, palette } from "@/constants/palette";
import { useFormatRM } from "@/hooks/use-format-rm";
import { AssetAllocation } from "@/interface/asset";
import { ScrollView, Text, View } from "react-native";

type Props = {
  allocation: AssetAllocation | null;
  accountName: string;
  onClose: () => void;
  onEdit: (a: AssetAllocation) => void;
  onDelete: (a: AssetAllocation) => void;
};

const date = (s: string) =>
  new Date(parseStamp(s)).toLocaleDateString("en-MY", { day: "numeric", month: "short", year: "numeric" });

function Row({ label, value, soft }: { label: string; value: string; soft?: boolean }) {
  return (
    <View className="min-h-[40px] flex-row items-baseline justify-between gap-4 py-2" style={{ borderTopWidth: 1, borderTopColor: palette.hairlineSoft }}>
      <Text className="font-sans text-[14px] leading-5 text-ink-soft">{label}</Text>
      <Text
        className={`flex-1 text-right font-sans-semibold text-[14px] leading-5 ${soft ? "text-ink-soft" : "text-ink"}`}
        style={{ fontVariant: ["tabular-nums"] }}
      >
        {value}
      </Text>
    </View>
  );
}

/** Everything about one allocation: value, price, gain, zakat reason, dates; Edit and Delete live here. */
export function AllocationDetailSheet({ allocation: a, accountName, onClose, onEdit, onDelete }: Props) {
  const { formatRM } = useFormatRM();
  const reason = a ? exclusionReason(a) : null;
  const unitPrice = a && a.quantity && a.quantity > 0 && a.category !== "CASH" ? a.amount / a.quantity : null;
  const gain = a && a.cost_basis !== null && a.cost_basis > 0 ? a.amount - a.cost_basis : null;
  const gainPct = a && gain !== null && a.cost_basis ? (gain / a.cost_basis) * 100 : null;
  const sign = (n: number) => (n >= 0 ? "+" : "−");

  return (
    <SheetHost visible={!!a} onClose={onClose}>
      {a && (
        <Sheet
          title={a.label?.trim() || accountName}
          subtitle={`In ${accountName}`}
          onClose={onClose}
          footer={
            <View className="flex-row gap-3">
              <View className="flex-1">
                <SilverButton label="Edit" variant="primary" full onPress={() => onEdit(a)} />
              </View>
              <View className="flex-1">
                <SilverButton label="Delete" variant="danger" full onPress={() => onDelete(a)} />
              </View>
            </View>
          }
        >
          <ScrollView style={{ maxHeight: 460 }} showsVerticalScrollIndicator={false}>
            <View className="mb-2 flex-row items-center gap-2">
              <View className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: categoryColor(a.category) }} />
              <Text className="font-sans text-[14px] leading-5 text-ink-soft">
                {CATEGORY_LABEL[a.category]}
                {a.is_default ? "  ·  Default payment line" : ""}
              </Text>
            </View>
            <Row label="Value" value={formatRM(a.amount, { decimals: true })} />
            {a.quantity !== null && a.category !== "CASH" && (
              <Row label="Holding" value={`${a.quantity}${a.unit ? ` ${a.unit}` : ""}`} />
            )}
            {unitPrice !== null && (
              <Row
                label={a.use_live_gold_price ? "Live price per unit" : "Value per unit"}
                value={formatRM(unitPrice, { decimals: true })}
              />
            )}
            {a.cost_basis !== null && a.cost_basis > 0 && <Row label="Amount paid" value={formatRM(a.cost_basis, { decimals: true })} />}
            {gain !== null && gainPct !== null && (
              <Row
                label="Gain or loss"
                value={`${sign(gain)}${formatRM(Math.abs(gain), { decimals: true })} (${sign(gainPct)}${Math.abs(gainPct).toFixed(1)}%)`}
              />
            )}
            <Row label="Zakat" value={reason ?? "Counted toward zakat"} soft={!!reason} />
            <Row label="Added" value={date(a.created_at)} />
            {a.updated_at && <Row label="Last changed" value={date(a.updated_at)} />}
            {!!a.note && <Row label="Note" value={a.note} soft />}
          </ScrollView>
        </Sheet>
      )}
    </SheetHost>
  );
}
