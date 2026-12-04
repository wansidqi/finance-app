import { ConfirmDeleteModal } from "@/components/modal/confirm-delete-modal";
import { ErrorModal } from "@/components/modal/error-modal";
import { useErrorModal } from "@/components/modal/useErrorModal";
import { HeroCard } from "@/components/silver/hero-card";
import { IconButton } from "@/components/silver/icon-button";
import { MeasureList, MeasureRow } from "@/components/silver/measure";
import { Plate } from "@/components/silver/plate";
import { DOCK_CLEARANCE, ScreenFrame } from "@/components/silver/screen-frame";
import { SilverButton } from "@/components/silver/silver-button";
import { VerdictFigure } from "@/components/silver/verdict-figure";
import { AddTransactionModal } from "@/components/transactions/add-transaction-modal";
import { TRANSACTION_TYPE_LABELS } from "@/components/transactions/category";
import { duration, PRESSED_OPACITY } from "@/constants/motion";
import { CONTENT_INSET, palette } from "@/constants/palette";
import { useFormatRM } from "@/hooks/use-format-rm";
import { TransactionInterface, TransactionType } from "@/interface/transaction";
import { useDeleteTransaction, useGetTransactions } from "@/services/transaction";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useMemo, useState } from "react";
import { ScrollView, Text, TouchableOpacity, View } from "react-native";
import Animated, { FadeIn, LinearTransition, useReducedMotion } from "react-native-reanimated";

const INFLOW_TYPES: TransactionType[] = ["income", "dividend", "interest", "investment_sale"];

export function Transactions() {
  const router = useRouter();
  const { formatRM, hideAmounts, setHideAmounts } = useFormatRM();
  const { data: transactions = [], isLoading } = useGetTransactions();

  const [addVisible, setAddVisible] = useState(false);
  const [editingTxn, setEditingTxn] = useState<TransactionInterface | null>(null);
  const [deletingTxnId, setDeletingTxnId] = useState<number | null>(null);

  const { error, isVisible, hideError, showError } = useErrorModal();
  const { mutateAsync: deleteTransaction, isPending: isDeleting } = useDeleteTransaction();

  const { totalIn, totalOut } = useMemo(() => {
    let inSum = 0;
    let outSum = 0;
    for (const t of transactions) {
      if (INFLOW_TYPES.includes(t.type)) inSum += t.amount;
      else outSum += t.amount;
    }
    return { totalIn: inSum, totalOut: outSum };
  }, [transactions]);

  const netFlow = totalIn - totalOut;

  // Consecutive transactions on the same calendar day share one quiet heading.
  const groups = useMemo(() => {
    const out: { key: string; label: string; items: { txn: TransactionInterface; index: number }[] }[] = [];
    transactions.forEach((txn, index) => {
      const d = new Date(txn.occurred_at);
      const valid = !Number.isNaN(d.getTime());
      const key = valid ? d.toDateString() : "unknown";
      let g = out[out.length - 1];
      if (!g || g.key !== key) {
        g = {
          key,
          label: valid
            ? d.toLocaleDateString("en-MY", { weekday: "short", day: "numeric", month: "short", year: "numeric" })
            : "",
          items: [],
        };
        out.push(g);
      }
      g.items.push({ txn, index });
    });
    return out;
  }, [transactions]);

  const handleDelete = async () => {
    if (deletingTxnId == null) return;
    try {
      await deleteTransaction(deletingTxnId);
      setDeletingTxnId(null);
    } catch (err: any) {
      showError(err?.response?.data ?? { message: err?.message ?? "Failed to delete transaction" });
    }
  };

  const openAdd = () => {
    setEditingTxn(null);
    setAddVisible(true);
  };

  const hasData = !isLoading && transactions.length > 0;
  // Sign sits between the "RM" mark and the digits; the hidden mask is left as is.
  const netAmount = hideAmounts
    ? formatRM(Math.abs(netFlow), { decimals: true })
    : `RM${netFlow < 0 ? "-" : ""}${formatRM(Math.abs(netFlow), { decimals: true }).replace(/^RM\s?/, "")}`;
  const max = Math.max(totalIn, totalOut, 1) * 1.15;

  return (
    <ScreenFrame
      title="Transactions"
      right={
        <>
          <IconButton
            icon={hideAmounts ? "eye-off-outline" : "eye-outline"}
            label={hideAmounts ? "Show amounts" : "Hide amounts"}
            onPress={() => setHideAmounts(!hideAmounts)}
          />
          <IconButton icon="ribbon-outline" label="Tax relief" onPress={() => router.push("/tax-relief")} />
          <IconButton icon="add" label="Add transaction" onPress={openAdd} />
        </>
      }
    >
      <ErrorModal visible={isVisible} error={error} onClose={hideError} />

      <ScrollView
        contentContainerStyle={{ paddingHorizontal: CONTENT_INSET, paddingTop: 8, paddingBottom: DOCK_CLEARANCE }}
        showsVerticalScrollIndicator={false}
      >
        {hasData ? (
          <>
            <HeroCard>
              <Text className="font-sans-medium text-[14px] leading-5 text-ink">Net flow</Text>
              <View className="mt-1">
                <VerdictFigure amount={netAmount} />
              </View>
              <Text className="mt-3 font-sans text-[14px] leading-5 text-ink">
                {netFlow < 0 ? "More went out than came in." : "More came in than went out."}
              </Text>
            </HeroCard>

            <View className="mb-2 mt-7 flex-row items-baseline justify-between">
              <Text className="font-sans-semibold text-[17px] leading-6 text-ink-bright">In and out</Text>
            </View>
            <Plate>
              <MeasureList max={max}>
                <MeasureRow
                  label="Total in"
                  status="Came in"
                  value={totalIn}
                  distance={formatRM(totalIn, { decimals: true })}
                  tone="ok"
                  index={0}
                />
                <MeasureRow
                  label="Total out"
                  status="Went out"
                  value={totalOut}
                  distance={formatRM(totalOut, { decimals: true })}
                  tone="plain"
                  index={1}
                />
              </MeasureList>
            </Plate>

            <View className="mb-2 mt-7 flex-row items-baseline justify-between">
              <Text className="font-sans-semibold text-[17px] leading-6 text-ink-bright">All transactions</Text>
              <Text className="font-sans text-[13px] leading-5 text-ink-soft" style={{ fontVariant: ["tabular-nums"] }}>
                {transactions.length}
              </Text>
            </View>
            <Plate>
              {groups.map((g, gi) => (
                <View key={g.key}>
                  {g.label ? (
                    <Text
                      className={`font-sans-medium text-[12px] leading-4 text-ink-faint ${gi === 0 ? "" : "mt-4"}`}
                      maxFontSizeMultiplier={1.3}
                    >
                      {g.label}
                    </Text>
                  ) : null}
                  {g.items.map(({ txn, index }) => (
                    <TransactionListItem
                      key={txn.id}
                      index={index}
                      transaction={txn}
                      onPress={() => {
                        setEditingTxn(txn);
                        setAddVisible(true);
                      }}
                      onDelete={() => setDeletingTxnId(txn.id)}
                    />
                  ))}
                </View>
              ))}
            </Plate>
          </>
        ) : (
          !isLoading && (
            <Plate>
              <Text className="font-sans text-[14px] leading-5 text-ink-soft">
                Income and expenses you record will appear here.
              </Text>
              <View className="mt-3">
                <SilverButton label="Add a transaction" variant="secondary" onPress={openAdd} />
              </View>
            </Plate>
          )
        )}
      </ScrollView>

      <AddTransactionModal
        visible={addVisible}
        onClose={() => setAddVisible(false)}
        transaction={editingTxn}
      />

      <ConfirmDeleteModal
        visible={deletingTxnId != null}
        title="Delete this transaction?"
        description="This can't be undone, and any attached receipts will be deleted too."
        onCancel={() => setDeletingTxnId(null)}
        onConfirm={handleDelete}
        isLoading={isDeleting}
      />
    </ScreenFrame>
  );
}

function TransactionListItem({
  transaction,
  index,
  onPress,
  onDelete,
}: {
  transaction: TransactionInterface;
  index: number;
  onPress: () => void;
  onDelete: () => void;
}) {
  const { formatRM } = useFormatRM();
  const reduced = useReducedMotion();
  const { type, amount, description, note } = transaction;
  const label = description || TRANSACTION_TYPE_LABELS[type];
  const sign = INFLOW_TYPES.includes(type) ? "+" : "-";

  return (
    <Animated.View
      entering={reduced || index >= 6 ? undefined : FadeIn.delay(index * 40).duration(duration.base)}
      layout={reduced ? undefined : LinearTransition.duration(duration.base)}
      className="flex-row items-center py-2"
      style={{ borderBottomWidth: 1, borderBottomColor: palette.hairlineSoft }}
    >
      <TouchableOpacity
        activeOpacity={PRESSED_OPACITY}
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={`Edit ${label}`}
        className="min-h-11 flex-1 flex-row items-center justify-between"
      >
        <View className="flex-1">
          <Text className="font-sans-semibold text-[15px] leading-5 text-ink">{label}</Text>
          <Text className="mt-0.5 font-sans text-[14px] leading-5 text-ink-soft">
            {TRANSACTION_TYPE_LABELS[type]}
          </Text>
          {note && (
            <Text className="mt-0.5 font-sans text-[12px] leading-4 text-ink-soft" maxFontSizeMultiplier={1.3}>
              {note}
            </Text>
          )}
        </View>
        <Text
          className="ml-4 font-sans-semibold text-[15px] leading-5 text-ink"
          style={{ fontVariant: ["tabular-nums"] }}
        >
          {sign}
          {formatRM(amount)}
        </Text>
      </TouchableOpacity>
      <TouchableOpacity
        activeOpacity={PRESSED_OPACITY}
        onPress={onDelete}
        hitSlop={4}
        accessibilityRole="button"
        accessibilityLabel="Delete transaction"
        className="ml-1 h-11 w-11 items-center justify-center"
      >
        <Ionicons name="trash-outline" size={18} color={palette.ember} />
      </TouchableOpacity>
    </Animated.View>
  );
}
