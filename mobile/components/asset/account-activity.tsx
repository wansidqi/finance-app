import { Plate } from "@/components/silver/plate";
import { categoryLabel, TRANSACTION_TYPE_LABELS } from "@/components/transactions/category";
import { duration, PRESSED_OPACITY } from "@/constants/motion";
import { palette } from "@/constants/palette";
import { useFormatRM } from "@/hooks/use-format-rm";
import { INFLOW_TRANSACTION_TYPES, TransactionInterface } from "@/interface/transaction";
import { useGetTransactions } from "@/services/transaction";
import { useLinkableAccounts } from "@/services/transaction-capture";
import { useMemo, useState } from "react";
import { Text, TouchableOpacity, View } from "react-native";
import Animated, { FadeIn, useReducedMotion } from "react-native-reanimated";

/** Rows shown before "Show all". */
const FIRST_ROWS = 5;

type Row = {
  txn: TransactionInterface;
  /** +1 money came into this account, -1 went out, 0 moved between its own lines. */
  direction: 1 | -1 | 0;
  subtitle: string;
};

/**
 * The transactions of the account in front of the card stack, newest first,
 * each signed by what it did to this account: a transfer out of it is minus,
 * into it plus. Swiping to another card swaps the list.
 */
export function AccountActivity({
  assetId,
  accountName,
  onOpen,
}: {
  assetId: number;
  accountName: string;
  onOpen: (txn: TransactionInterface) => void;
}) {
  const { formatRM } = useFormatRM();
  const reduced = useReducedMotion();
  const { data: transactions = [] } = useGetTransactions();
  const { data: lines = [] } = useLinkableAccounts();
  const [expanded, setExpanded] = useState(false);
  const [shownFor, setShownFor] = useState(assetId);
  // A new account starts collapsed again.
  if (shownFor !== assetId) {
    setShownFor(assetId);
    setExpanded(false);
  }

  const rows = useMemo<Row[]>(() => {
    const line = new Map(lines.map((l) => [l.allocation_id, l]));
    const out: Row[] = [];
    for (const txn of transactions) {
      const from = txn.allocation_id != null ? line.get(txn.allocation_id) : undefined;
      const to = txn.to_allocation_id != null ? line.get(txn.to_allocation_id) : undefined;
      const fromHere = from?.asset_id === assetId;
      const toHere = to?.asset_id === assetId;
      if (!fromHere && !toHere) continue;

      const date = shortDate(txn.occurred_at);
      if (txn.type === "transfer") {
        const direction = fromHere && toHere ? 0 : toHere ? 1 : -1;
        const other =
          direction === 0
            ? "Between its lines"
            : direction === 1
              ? `From ${from?.account_name ?? "another account"}`
              : `To ${to?.account_name ?? "another account"}`;
        out.push({ txn, direction, subtitle: [other, date].filter(Boolean).join(" · ") });
      } else {
        const kind = txn.category ? categoryLabel(txn.type, txn.category) : TRANSACTION_TYPE_LABELS[txn.type];
        out.push({
          txn,
          direction: INFLOW_TRANSACTION_TYPES.includes(txn.type) ? 1 : -1,
          subtitle: [kind, date, txn.capture_source ? "Auto" : null].filter(Boolean).join(" · "),
        });
      }
    }
    return out;
  }, [transactions, lines, assetId]);

  const visible = expanded ? rows : rows.slice(0, FIRST_ROWS);

  return (
    <Animated.View key={assetId} entering={reduced ? undefined : FadeIn.duration(duration.base)} className="mt-5">
      <View className="mb-2 flex-row items-baseline justify-between">
        <Text className="mr-3 flex-1 font-sans-semibold text-[17px] leading-6 text-ink-bright" numberOfLines={1}>
          {accountName}
        </Text>
        <Text className="font-sans text-[13px] leading-5 text-ink-soft" style={{ fontVariant: ["tabular-nums"] }}>
          {rows.length === 1 ? "1 transaction" : `${rows.length} transactions`}
        </Text>
      </View>

      <Plate>
        {rows.length === 0 ? (
          <Text className="font-sans text-[14px] leading-5 text-ink-soft">
            Nothing recorded in this account yet. Payments you add or capture with it appear here.
          </Text>
        ) : (
          <>
            {visible.map(({ txn, direction, subtitle }, i) => {
              const label = txn.description || TRANSACTION_TYPE_LABELS[txn.type];
              const sign = direction === 1 ? "+" : direction === -1 ? "−" : "";
              return (
                <TouchableOpacity
                  key={txn.id}
                  activeOpacity={PRESSED_OPACITY}
                  onPress={() => onOpen(txn)}
                  accessibilityRole="button"
                  accessibilityLabel={`${label}, ${direction === 1 ? "in" : direction === -1 ? "out" : "moved"} ${formatRM(txn.amount)}. Edit`}
                  className="min-h-11 flex-row items-center py-2.5"
                  style={
                    i < visible.length - 1 ? { borderBottomWidth: 1, borderBottomColor: palette.hairlineSoft } : undefined
                  }
                >
                  <View className="flex-1 pr-4">
                    <Text className="font-sans-semibold text-[15px] leading-5 text-ink" numberOfLines={1}>
                      {label}
                    </Text>
                    <Text className="mt-0.5 font-sans text-[13px] leading-5 text-ink-soft" numberOfLines={1}>
                      {subtitle}
                    </Text>
                  </View>
                  <Text
                    className="font-sans-semibold text-[15px] leading-5"
                    style={{ fontVariant: ["tabular-nums"], color: direction === 1 ? palette.verdigrisLt : palette.ink }}
                  >
                    {sign}
                    {formatRM(txn.amount)}
                  </Text>
                </TouchableOpacity>
              );
            })}
            {rows.length > FIRST_ROWS && (
              <TouchableOpacity
                activeOpacity={PRESSED_OPACITY}
                onPress={() => setExpanded((e) => !e)}
                accessibilityRole="button"
                className="min-h-11 items-center justify-center pt-2"
              >
                <Text className="font-sans-semibold text-[14px] leading-5 text-verdigris-lt">
                  {expanded ? "Show fewer" : `Show all ${rows.length}`}
                </Text>
              </TouchableOpacity>
            )}
          </>
        )}
      </Plate>
    </Animated.View>
  );
}

function shortDate(iso: string): string | null {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d.toLocaleDateString("en-MY", { day: "numeric", month: "short" });
}
