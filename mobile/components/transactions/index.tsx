import { CaptureTestButton } from "@/components/dev/capture-test-button";
import { ConfirmDeleteModal } from "@/components/modal/confirm-delete-modal";
import { ErrorModal } from "@/components/modal/error-modal";
import { useErrorModal } from "@/components/modal/useErrorModal";
import { IconButton } from "@/components/silver/icon-button";
import { PageAddButton } from "@/components/silver/page-add";
import { Plate } from "@/components/silver/plate";
import { DOCK_CLEARANCE, ScreenFrame } from "@/components/silver/screen-frame";
import { SilverButton } from "@/components/silver/silver-button";
import { FlowCarousel } from "@/components/transactions/flow-carousel";
import { AddTransactionModal } from "@/components/transactions/add-transaction-modal";
import { CaptureSetupSheet } from "@/components/transactions/capture-setup-sheet";
import { DueRepeats, RepeatList } from "@/components/transactions/repeats";
import { categoryLabel, TRANSACTION_TYPE_LABELS } from "@/components/transactions/category";
import { duration, haptic, PRESSED_OPACITY } from "@/constants/motion";
import { CONTENT_INSET, palette } from "@/constants/palette";
import { useFormatRM } from "@/hooks/use-format-rm";
import { INFLOW_TRANSACTION_TYPES, TransactionInterface } from "@/interface/transaction";
import { captureMode } from "@/modules/transaction-capture";
import { useDeleteTransaction, useGetTransactions } from "@/services/transaction";
import { useLinkableAccounts } from "@/services/transaction-capture";
import { useRepeats } from "@/services/recurring";
import { Ionicons } from "@expo/vector-icons";
import { useMemo, useState } from "react";
import { ScrollView, Text, TouchableOpacity, View } from "react-native";
import Animated, { FadeIn, LinearTransition, useReducedMotion } from "react-native-reanimated";

const INFLOW_TYPES = INFLOW_TRANSACTION_TYPES;

export function Transactions() {
  const { formatRM, hideAmounts, setHideAmounts } = useFormatRM();
  const { data: transactions = [], isLoading } = useGetTransactions();

  const [addVisible, setAddVisible] = useState(false);
  const [editingTxn, setEditingTxn] = useState<TransactionInterface | null>(null);
  const [deletingTxnId, setDeletingTxnId] = useState<number | null>(null);
  const [setupVisible, setSetupVisible] = useState(false);
  const [list, setList] = useState<ListKind>("all");
  const { data: repeats = [] } = useRepeats();
  const canCapture = captureMode() != null;

  const { data: accounts = [] } = useLinkableAccounts();
  const accountNames = useMemo(
    () => new Map(accounts.map((a) => [a.allocation_id, a.display_name])),
    [accounts],
  );

  const { error, isVisible, hideError, showError } = useErrorModal();
  const { mutateAsync: deleteTransaction, isPending: isDeleting } = useDeleteTransaction();

  const { totalIn, totalOut } = useMemo(() => {
    let inSum = 0;
    let outSum = 0;
    for (const t of transactions) {
      // A transfer moves money between the user's own lines: neither in nor out.
      if (t.type === "transfer") continue;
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

  const openEdit = (txn: TransactionInterface) => {
    setEditingTxn(txn);
    setAddVisible(true);
  };

  const hasData = !isLoading && transactions.length > 0;
  // Sign sits between the "RM" mark and the digits; the hidden mask is left as is.
  const netAmount = hideAmounts
    ? formatRM(Math.abs(netFlow), { decimals: true })
    : `RM${netFlow < 0 ? "-" : ""}${formatRM(Math.abs(netFlow), { decimals: true }).replace(/^RM\s?/, "")}`;

  return (
    <ScreenFrame
      title="Transactions"
      right={
        <>
          {canCapture && <CaptureTestButton />}
          {canCapture && (
            <IconButton icon="flash-outline" label="Capture payments automatically" onPress={() => setSetupVisible(true)} />
          )}
          <IconButton
            icon={hideAmounts ? "eye-off-outline" : "eye-outline"}
            label={hideAmounts ? "Show amounts" : "Hide amounts"}
            onPress={() => setHideAmounts(!hideAmounts)}
          />
          <PageAddButton label="Add transaction" onPress={openAdd} />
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
            <FlowCarousel
              netAmount={netAmount}
              netFlow={netFlow}
              totalIn={totalIn}
              totalOut={totalOut}
              formatAmount={(n) => formatRM(n, { decimals: true })}
            />

            <DueRepeats className="mt-7" />

            <ListSwitch
              value={list}
              onChange={setList}
              counts={{ all: transactions.length, repeating: repeats.length }}
            />
            {list === "repeating" ? (
              <RepeatList bare />
            ) : (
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
                        accountName={txn.allocation_id != null ? accountNames.get(txn.allocation_id) : undefined}
                        toAccountName={txn.to_allocation_id != null ? accountNames.get(txn.to_allocation_id) : undefined}
                        onPress={() => openEdit(txn)}
                        onDelete={() => setDeletingTxnId(txn.id)}
                      />
                    ))}
                  </View>
                ))}
              </Plate>
            )}
          </>
        ) : (
          !isLoading && (
            <Plate>
              <Text className="font-sans text-[14px] leading-5 text-ink-soft">
                Income and expenses you record will appear here.
              </Text>
              <View className="mt-3 gap-2">
                <SilverButton label="Add a transaction" variant="secondary" onPress={openAdd} />
                {canCapture && (
                  <SilverButton
                    label="Capture payments automatically"
                    variant="text"
                    onPress={() => setSetupVisible(true)}
                  />
                )}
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

      <CaptureSetupSheet visible={setupVisible} onClose={() => setSetupVisible(false)} />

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

type ListKind = "all" | "repeating";

/** All transactions, or the monthly repeats: two equal segments, like the Type switch when adding. */
function ListSwitch({
  value,
  onChange,
  counts,
}: {
  value: ListKind;
  onChange: (v: ListKind) => void;
  counts: Record<ListKind, number>;
}) {
  const items: { key: ListKind; label: string }[] = [
    { key: "all", label: "All transactions" },
    { key: "repeating", label: "Repeating monthly" },
  ];
  return (
    <View accessibilityRole="tablist" className="mb-3 mt-7 flex-row gap-2">
      {items.map(({ key, label }) => {
        const selected = key === value;
        return (
          <TouchableOpacity
            key={key}
            activeOpacity={PRESSED_OPACITY}
            onPress={() => {
              if (selected) return;
              haptic.select();
              onChange(key);
            }}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            accessibilityLabel={`${label}, ${counts[key]}`}
            className={`min-h-[44px] flex-1 flex-row items-center justify-center gap-1.5 rounded-full border px-2 ${
              selected ? "border-verdigris-lt bg-verdigris-deep" : "border-verdigris-deep"
            }`}
          >
            <Text
              maxFontSizeMultiplier={1.3}
              numberOfLines={1}
              className={`shrink text-[14px] leading-5 ${selected ? "font-sans-semibold text-ink-bright" : "font-sans text-ink"}`}
            >
              {label}
            </Text>
            <Text
              maxFontSizeMultiplier={1.3}
              className={`text-[13px] leading-5 ${selected ? "font-sans-semibold text-ink-bright" : "font-sans text-ink-soft"}`}
              style={{ fontVariant: ["tabular-nums"] }}
            >
              {counts[key]}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

function TransactionListItem({
  transaction,
  accountName,
  toAccountName,
  index,
  onPress,
  onDelete,
}: {
  transaction: TransactionInterface;
  /** Linked account (a transfer's From line), if any. */
  accountName?: string;
  /** A transfer's To line. */
  toAccountName?: string;
  index: number;
  onPress: () => void;
  onDelete: () => void;
}) {
  const { formatRM } = useFormatRM();
  const reduced = useReducedMotion();
  const { type, amount, description, note, category } = transaction;
  const isTransfer = type === "transfer";
  const label = description || TRANSACTION_TYPE_LABELS[type];
  const subtitle = [
    isTransfer
      ? `${accountName ?? "?"} → ${toAccountName ?? "?"}`
      : category
        ? categoryLabel(type, category)
        : TRANSACTION_TYPE_LABELS[type],
    isTransfer ? null : (accountName ?? "No account"),
    transaction.capture_source ? "Auto" : null,
  ]
    .filter(Boolean)
    .join(" · ");
  // A transfer is neither money in nor out, so it carries no sign.
  const sign = isTransfer ? "" : INFLOW_TYPES.includes(type) ? "+" : "-";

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
          <Text className="mt-0.5 font-sans text-[14px] leading-5 text-ink-soft">{subtitle}</Text>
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
