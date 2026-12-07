import { Plate } from "@/components/silver/plate";
import { PRESSED_OPACITY } from "@/constants/motion";
import { palette } from "@/constants/palette";
import { useFormatRM } from "@/hooks/use-format-rm";
import { INFLOW_TRANSACTION_TYPES, TransactionAttention, TransactionInterface } from "@/interface/transaction";
import { useResolveAttention } from "@/services/transaction-capture";
import { Text, TouchableOpacity, View } from "react-native";

const REASON: Record<TransactionAttention, string> = {
  needs_account: "Which account? Balance not changed yet",
  possible_transfer: "Transfer between your accounts?",
  possible_duplicate: "Possible duplicate alert",
};

type Props = {
  items: TransactionInterface[];
  onOpen: (txn: TransactionInterface) => void;
};

/**
 * Automatically recorded transactions the app wasn't sure about. They are
 * already in the ledger; this is where the user settles them: tap to edit
 * (pick the account, fix the type), or "Looks right" to keep as is.
 */
export function AttentionSection({ items, onOpen }: Props) {
  const { mutate: resolve } = useResolveAttention();
  if (items.length === 0) return null;

  return (
    <View className="mb-7">
      <View className="mb-2 flex-row items-baseline justify-between">
        <Text className="font-sans-semibold text-[17px] leading-6 text-ink-bright">Needs a look</Text>
        <Text className="font-sans text-[13px] leading-5 text-ink-soft" style={{ fontVariant: ["tabular-nums"] }}>
          {items.length}
        </Text>
      </View>
      <Plate>
        {items.map((t, i) => (
          <AttentionRow
            key={t.id}
            txn={t}
            last={i === items.length - 1}
            onPress={() => onOpen(t)}
            onResolve={() => resolve(t)}
          />
        ))}
      </Plate>
    </View>
  );
}

function AttentionRow({
  txn,
  last,
  onPress,
  onResolve,
}: {
  txn: TransactionInterface;
  last: boolean;
  onPress: () => void;
  onResolve: () => void;
}) {
  const { formatRM } = useFormatRM();
  const title = txn.description || "Payment";
  const inflow = INFLOW_TRANSACTION_TYPES.includes(txn.type);
  const reason = txn.attention ? REASON[txn.attention] : "";

  return (
    <View
      className="py-2"
      style={last ? undefined : { borderBottomWidth: 1, borderBottomColor: palette.hairlineSoft }}
    >
      <TouchableOpacity
        activeOpacity={PRESSED_OPACITY}
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={`${title}, ${formatRM(txn.amount)}. ${reason}. Edit`}
        className="min-h-11 flex-row items-center justify-between"
      >
        <View className="flex-1">
          <Text className="font-sans-semibold text-[15px] leading-5 text-ink" numberOfLines={1}>
            {title}
          </Text>
          <Text className="mt-0.5 font-sans text-[13px] leading-5 text-gold" numberOfLines={1}>
            {reason}
          </Text>
        </View>
        <Text
          className={`ml-4 font-sans-semibold text-[15px] leading-5 ${inflow ? "text-verdigris-lt" : "text-ink"}`}
          style={{ fontVariant: ["tabular-nums"] }}
        >
          {inflow ? "+" : "-"}
          {formatRM(txn.amount)}
        </Text>
      </TouchableOpacity>
      <View className="mt-1 flex-row gap-5">
        <TouchableOpacity
          activeOpacity={PRESSED_OPACITY}
          onPress={onPress}
          accessibilityRole="button"
          className="min-h-11 justify-center"
        >
          <Text className="font-sans-semibold text-[14px] leading-5 text-verdigris-lt">
            {txn.attention === "needs_account" ? "Pick account" : "Edit"}
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          activeOpacity={PRESSED_OPACITY}
          onPress={onResolve}
          accessibilityRole="button"
          accessibilityLabel={`${title} looks right`}
          className="min-h-11 justify-center"
        >
          <Text className="font-sans-semibold text-[14px] leading-5 text-ink-soft">Looks right</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}
