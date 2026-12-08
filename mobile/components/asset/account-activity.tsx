import { IconButton } from "@/components/silver/icon-button";
import { Plate } from "@/components/silver/plate";
import { categoryLabel, TRANSACTION_TYPE_LABELS } from "@/components/transactions/category";
import { duration, PRESSED_OPACITY } from "@/constants/motion";
import { palette } from "@/constants/palette";
import { useFormatRM } from "@/hooks/use-format-rm";
import { INFLOW_TRANSACTION_TYPES, TransactionInterface } from "@/interface/transaction";
import { useGetTransactions } from "@/services/transaction";
import { useLinkableAccounts } from "@/services/transaction-capture";
import { Ionicons } from "@expo/vector-icons";
import { useMemo } from "react";
import { ScrollView, Text, TouchableOpacity, View } from "react-native";
import Animated, { FadeIn, useReducedMotion } from "react-native-reanimated";

/** Rows visible at once; more are reached by scrolling inside the box. */
const VISIBLE_ROWS = 5;
const ROW_H = 62;
/** Most rows loaded into the box; older ones are in Activity. */
const MAX_ROWS = 50;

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
  onViewAll,
  onAdd,
  title,
  showMonth = false,
}: {
  assetId: number;
  accountName: string;
  /** Heading; defaults to the account's name. */
  title?: string;
  /** Adds "This month: in X, out Y" under the heading. */
  showMonth?: boolean;
  onOpen: (txn: TransactionInterface) => void;
  onViewAll: () => void;
  /** Shows a "+" in the heading that adds a transaction to this account. */
  onAdd?: () => void;
}) {
  const { formatRM } = useFormatRM();
  const reduced = useReducedMotion();
  const { data: transactions = [] } = useGetTransactions();
  const { data: lines = [] } = useLinkableAccounts();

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

  const visible = rows.slice(0, MAX_ROWS);
  const month = useMemo(() => {
    const now = new Date();
    let inflow = 0;
    let outflow = 0;
    for (const { txn, direction } of rows) {
      const d = new Date(txn.occurred_at);
      if (d.getFullYear() !== now.getFullYear() || d.getMonth() !== now.getMonth()) continue;
      if (direction === 1) inflow += txn.amount;
      else if (direction === -1) outflow += txn.amount;
    }
    return { inflow, outflow };
  }, [rows]);

  return (
    <Animated.View key={assetId} entering={reduced ? undefined : FadeIn.duration(duration.base)} className="mt-5">
      <View className={`flex-row items-center justify-between ${onAdd ? "mb-1" : "mb-2"}`}>
        <Text className="mr-3 flex-1 font-sans-semibold text-[17px] leading-6 text-ink-bright" numberOfLines={1}>
          {title ?? accountName}
        </Text>
        <Text className="font-sans text-[13px] leading-5 text-ink-soft" style={{ fontVariant: ["tabular-nums"] }}>
          {rows.length === 1 ? "1 transaction" : `${rows.length} transactions`}
        </Text>
        {onAdd && (
          // The round plate sits 5px inside its 44px hit area; pull it out so its edge lines up with the plate below.
          <View className="ml-1" style={{ marginRight: -5 }}>
            <IconButton icon="add" label="Add transaction" onPress={onAdd} />
          </View>
        )}
      </View>

      {showMonth && rows.length > 0 && (
        <Text className="-mt-1 mb-2 font-sans text-[13px] leading-5 text-ink-soft" style={{ fontVariant: ["tabular-nums"] }}>
          This month: in <Text className="font-sans-semibold text-verdigris-lt">{formatRM(month.inflow, { decimals: true })}</Text>
          {"  ·  "}out <Text className="font-sans-semibold text-ink">{formatRM(month.outflow, { decimals: true })}</Text>
        </Text>
      )}

      <Plate>
        {rows.length === 0 ? (
          <Text className="font-sans text-[14px] leading-5 text-ink-soft">
            Nothing recorded in this account yet. Payments you add or capture with it appear here.
          </Text>
        ) : (
          <ScrollView
            nestedScrollEnabled
            showsVerticalScrollIndicator={rows.length > VISIBLE_ROWS}
            style={{ maxHeight: VISIBLE_ROWS * ROW_H }}
            // Keeps the amounts clear of the scrollbar when there are more rows than fit.
            contentContainerStyle={rows.length > VISIBLE_ROWS ? { paddingRight: 14 } : undefined}
            accessibilityHint={rows.length > VISIBLE_ROWS ? "Scroll for more transactions" : undefined}
          >
            {visible.map(({ txn, direction, subtitle }, i) => {
              const label = txn.description || TRANSACTION_TYPE_LABELS[txn.type];
              const sign = direction === 1 ? "+" : direction === -1 ? "−" : "";
              return (
                <TouchableOpacity
                  key={txn.id}
                  activeOpacity={PRESSED_OPACITY}
                  onPress={() => onOpen(txn)}
                  accessibilityRole="button"
                  accessibilityLabel={`${label}, ${direction === 1 ? "in" : direction === -1 ? "out" : "moved"} ${formatRM(txn.amount, { decimals: true })}. Edit`}
                  className="flex-row items-center py-2.5"
                  style={[
                    { minHeight: ROW_H },
                    i < visible.length - 1 ? { borderBottomWidth: 1, borderBottomColor: palette.hairlineSoft } : null,
                  ]}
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
                    {formatRM(txn.amount, { decimals: true })}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        )}
        <TouchableOpacity
          activeOpacity={PRESSED_OPACITY}
          onPress={onViewAll}
          accessibilityRole="link"
          accessibilityHint="Opens Activity"
          className="mt-2 min-h-11 flex-row items-center justify-center gap-1"
          style={{ borderTopWidth: 1, borderTopColor: palette.hairlineSoft }}
        >
          <Text className="font-sans-semibold text-[14px] leading-5 text-verdigris-lt">View all transactions</Text>
          <Ionicons name="chevron-forward" size={16} color={palette.verdigrisLt} />
        </TouchableOpacity>
      </Plate>
    </Animated.View>
  );
}

function shortDate(iso: string): string | null {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d.toLocaleDateString("en-MY", { day: "numeric", month: "short" });
}
