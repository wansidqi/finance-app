import { AllDevTools } from "@/components/dev/all-dev-tools";
import { DevTools } from "@/components/dev/dev-tools";
import { ConfirmDeleteModal } from "@/components/modal/confirm-delete-modal";
import { ErrorModal } from "@/components/modal/error-modal";
import { useErrorModal } from "@/components/modal/useErrorModal";
import { IconButton } from "@/components/silver/icon-button";
import { PageAddButton } from "@/components/silver/page-add";
import { Plate } from "@/components/silver/plate";
import { DOCK_CLEARANCE, ScreenFrame } from "@/components/silver/screen-frame";
import { SilverButton } from "@/components/silver/silver-button";
import { FlowSummary } from "@/components/transactions/flow-summary";
import { TransactionsPeriodSkeleton, TransactionsSkeletonLoader } from "@/components/transactions/skeleton-loader";
import { AddTransactionModal } from "@/components/transactions/add-transaction-modal";
import { CaptureSetupSheet } from "@/components/transactions/capture-setup-sheet";
import { DueRepeats, RepeatList } from "@/components/transactions/repeats";
import {
  categoryLabel,
  INCOME_CATEGORY_ICONS,
  SPENDING_CATEGORY_ICONS,
  TRANSACTION_TYPE_LABELS,
} from "@/components/transactions/category";
import {
  inPeriod,
  monthHeading,
  Period,
  PERIOD_KINDS,
  PeriodKind,
  periodContaining,
  periodLabel,
  periodNearName,
  shiftPeriod,
  stepBounds,
} from "@/components/transactions/period";
import { duration, haptic, PRESSED_OPACITY } from "@/constants/motion";
import { CONTENT_INSET, palette } from "@/constants/palette";
import { useFormatRM } from "@/hooks/use-format-rm";
import { INFLOW_TRANSACTION_TYPES, TransactionInterface } from "@/interface/transaction";
import { captureHealth, captureMode, listenerLog } from "@/modules/transaction-capture";
import { useAcknowledgeTransaction, useDeleteTransaction, useGetTransactions } from "@/services/transaction";
import { useLinkableAccounts } from "@/services/transaction-capture";
import { useRepeats } from "@/services/recurring";
import { Ionicons } from "@expo/vector-icons";
import { ReactNode, useEffect, useMemo, useState } from "react";
import { Alert, AppState, ScrollView, Text, TouchableOpacity, View } from "react-native";
import Animated, { FadeIn, LinearTransition, useReducedMotion } from "react-native-reanimated";

const INFLOW_TYPES = INFLOW_TRANSACTION_TYPES;
/** Rows rendered before "Show more"; a year or everything can run to hundreds. */
const PAGE_SIZE = 60;
/** Opaque stand-in for the screen's top gradient, so a pinned heading hides the rows scrolling under it. */
const STICKY_BG = "#072024";

/** + for money in, - for money out, 0 for a transfer between the user's own lines. */
function signedAmount(t: TransactionInterface): number {
  if (t.type === "transfer") return 0;
  return INFLOW_TYPES.includes(t.type) ? t.amount : -t.amount;
}

function flowOf(list: TransactionInterface[]) {
  let totalIn = 0;
  let totalOut = 0;
  for (const t of list) {
    const s = signedAmount(t);
    if (s > 0) totalIn += s;
    else totalOut -= s;
  }
  return { totalIn, totalOut };
}

/** "this month", "last week", "in March 2025", "in 2024". */
function emptyPhrase(p: Period): string {
  const near = periodNearName(p, new Date());
  if (near) return near.toLowerCase();
  return p.kind === "week" ? `in the week of ${periodLabel(p)}` : `in ${periodLabel(p)}`;
}

export function Transactions() {
  const { formatRM, hideAmounts, setHideAmounts } = useFormatRM();
  const { data: transactions = [], isLoading } = useGetTransactions();

  const [addVisible, setAddVisible] = useState(false);
  const [editingTxn, setEditingTxn] = useState<TransactionInterface | null>(null);
  const [deletingTxnId, setDeletingTxnId] = useState<number | null>(null);
  const [setupVisible, setSetupVisible] = useState(false);
  const [previewSkeleton, setPreviewSkeleton] = useState(false);
  const [list, setList] = useState<ListKind>("all");
  const { data: repeats = [] } = useRepeats();
  const canCapture = captureMode() != null;
  const captureIssue = useCaptureIssue(canCapture && !setupVisible);

  const { data: accounts = [] } = useLinkableAccounts();
  const accountNames = useMemo(
    () => new Map(accounts.map((a) => [a.allocation_id, a.display_name])),
    [accounts],
  );

  const { error, isVisible, hideError, showError } = useErrorModal();
  const { mutateAsync: deleteTransaction, isPending: isDeleting } = useDeleteTransaction();
  const { mutateAsync: acknowledgeTransaction } = useAcknowledgeTransaction();

  const [period, setPeriod] = useState<Period>(() => periodContaining("month", new Date()));
  const [shown, setShown] = useState(PAGE_SIZE);

  const inView = useMemo(
    () => transactions.filter((t) => inPeriod(period, t.occurred_at)),
    [transactions, period],
  );
  const bounds = useMemo(
    () => stepBounds(period, transactions.map((t) => t.occurred_at), new Date()),
    [transactions, period],
  );
  const earliest = useMemo(() => {
    let min = Infinity;
    for (const t of transactions) {
      const ms = new Date(t.occurred_at).getTime();
      if (!Number.isNaN(ms) && ms < min) min = ms;
    }
    return Number.isFinite(min) ? new Date(min) : null;
  }, [transactions]);

  const changeKind = (kind: PeriodKind) => {
    if (kind === period.kind) return;
    haptic.select();
    // Keep looking at the same stretch of time: from 2025 to Month lands on December 2025, not this month.
    const now = new Date();
    const anchor = period.kind === "all" ? now : new Date(Math.min(period.end.getTime() - 1, now.getTime()));
    setPeriod(periodContaining(kind, anchor));
    setShown(PAGE_SIZE);
  };
  const step = (delta: number) => {
    haptic.select();
    setPeriod((p) => shiftPeriod(p, delta));
    setShown(PAGE_SIZE);
  };

  const { totalIn, totalOut } = useMemo(() => flowOf(inView), [inView]);
  const netFlow = totalIn - totalOut;

  // A week or month groups by day; a year or everything groups by month, so the list stays scannable.
  const byMonth = period.kind === "year" || period.kind === "all";
  const visible = useMemo(() => inView.slice(0, shown), [inView, shown]);
  const groups = useMemo(() => {
    const out: {
      key: string;
      label: string;
      items: { txn: TransactionInterface; index: number }[];
      net: number;
    }[] = [];
    visible.forEach((txn, index) => {
      const d = new Date(txn.occurred_at);
      const valid = !Number.isNaN(d.getTime());
      const key = !valid ? "unknown" : byMonth ? `${d.getFullYear()}-${d.getMonth()}` : d.toDateString();
      let g = out[out.length - 1];
      if (!g || g.key !== key) {
        g = {
          key,
          label: !valid
            ? "No date"
            : byMonth
              ? monthHeading(d)
              : d.toLocaleDateString("en-MY", { weekday: "short", day: "numeric", month: "short" }),
          items: [],
          net: 0,
        };
        out.push(g);
      }
      g.items.push({ txn, index });
      g.net += signedAmount(txn);
    });
    return out;
  }, [visible, byMonth]);

  // A group cut by "Show more" would show a partial total, so only full groups carry one.
  const lastGroupComplete = visible.length === inView.length;

  const handleDelete = async () => {
    if (deletingTxnId == null) return;
    try {
      await deleteTransaction(deletingTxnId);
      setDeletingTxnId(null);
    } catch (err: any) {
      showError(err?.response?.data ?? { message: err?.message ?? "Failed to delete transaction" });
    }
  };

  // A possible-duplicate chip: the user either keeps the row (clears the
  // server flag) or deletes it through the usual confirmation.
  const handleDuplicatePress = (txn: TransactionInterface) => {
    Alert.alert(
      "Possible duplicate",
      "A similar payment was recorded from another device around the same time. Keep this one, or delete it?",
      [
        {
          text: "Keep",
          onPress: async () => {
            try {
              await acknowledgeTransaction(txn.id);
            } catch (err: any) {
              showError(err?.response?.data ?? { message: err?.message ?? "Failed to update transaction" });
            }
          },
        },
        { text: "Delete", style: "destructive", onPress: () => setDeletingTxnId(txn.id) },
        { text: "Cancel", style: "cancel" },
      ],
    );
  };

  const openAdd = () => {
    setEditingTxn(null);
    setAddVisible(true);
  };

  const openEdit = (txn: TransactionInterface) => {
    setEditingTxn(txn);
    setAddVisible(true);
  };

  const loading = isLoading || previewSkeleton;
  const hasData = !loading && transactions.length > 0;
  // Sign sits between the "RM" mark and the digits; the hidden mask is left as is.
  const netAmount = hideAmounts
    ? formatRM(Math.abs(netFlow), { decimals: true })
    : `RM${netFlow < 0 ? "-" : ""}${formatRM(Math.abs(netFlow), { decimals: true }).replace(/^RM\s?/, "")}`;

  // ScrollView children are built flat: sticky headings must be direct children of the scroll view.
  const body: ReactNode[] = [];
  const sticky: number[] = [];
  if (loading) {
    body.push(<TransactionsSkeletonLoader key="skeleton" />);
  } else if (hasData) {
    body.push(
      <View key="flow" className="mt-2">
        <FlowSummary
          netAmount={netAmount}
          netFlow={netFlow}
          totalIn={totalIn}
          totalOut={totalOut}
          formatAmount={(n) => formatRM(n, { decimals: true })}
        />
      </View>,
      <DueRepeats key="due" className="mt-7" />,
      <ListSwitch key="switch" value={list} onChange={setList} counts={{ all: inView.length, repeating: repeats.length }} />,
    );
    if (list === "repeating") {
      body.push(<RepeatList key="repeats" bare />);
    } else if (inView.length === 0) {
      body.push(
        <Plate key="empty">
          <Text className="font-sans text-[14px] leading-5 text-ink-soft">Nothing recorded {emptyPhrase(period)}.</Text>
          <View className="mt-3">
            <SilverButton label="Add a transaction" variant="secondary" onPress={openAdd} />
          </View>
        </Plate>,
      );
    } else {
      groups.forEach((g, gi) => {
        const showNet = gi < groups.length - 1 || lastGroupComplete;
        sticky.push(body.length);
        body.push(
          <GroupHeading
            key={`h-${g.key}`}
            label={g.label}
            strong={byMonth}
            first={gi === 0}
            net={showNet ? g.net : null}
            formatNet={(n) =>
              hideAmounts
                ? formatRM(Math.abs(n))
                : `${n > 0 ? "+" : n < 0 ? "-" : ""}${formatRM(Math.abs(n), { decimals: true })}`
            }
          />,
          // One plate per day/month: the list reads as short groups, not one long slab.
          <Plate key={`p-${g.key}`} padded={false} radius={16}>
            {g.items.map(({ txn, index }, i) => (
              <TransactionListItem
                key={txn.id}
                index={index}
                last={i === g.items.length - 1}
                transaction={txn}
                showDate={byMonth}
                accountName={txn.allocation_id != null ? accountNames.get(txn.allocation_id) : undefined}
                toAccountName={txn.to_allocation_id != null ? accountNames.get(txn.to_allocation_id) : undefined}
                onPress={() => openEdit(txn)}
                onDuplicatePress={() => handleDuplicatePress(txn)}
              />
            ))}
          </Plate>,
        );
      });
      if (visible.length < inView.length) {
        body.push(
          <View key="more" className="mt-5">
            <SilverButton
              label={`Show ${Math.min(PAGE_SIZE, inView.length - visible.length)} more`}
              variant="secondary"
              full
              onPress={() => setShown((n) => n + PAGE_SIZE)}
            />
          </View>,
        );
      }
    }
  } else {
    body.push(
      <Plate key="intro">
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
      </Plate>,
    );
  }

  return (
    <ScreenFrame
      title="Transactions"
      right={
        <>
          <DevTools>
            <AllDevTools skeleton={{ active: previewSkeleton, onToggle: () => setPreviewSkeleton((v) => !v) }} />
          </DevTools>
          {canCapture && (
            <IconButton
              icon="flash-outline"
              label={
                captureIssue === "disconnected"
                  ? "Capture payments automatically: not connected"
                  : captureIssue === "missed"
                    ? "Capture payments automatically: some alerts were missed"
                    : "Capture payments automatically"
              }
              alert={captureIssue != null}
              onPress={() => setSetupVisible(true)}
            />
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

      {/* The period stays pinned above the list, so the stretch of time on screen is never out of view. */}
      {(loading || hasData) && (
        <View style={{ paddingHorizontal: CONTENT_INSET, paddingTop: 8, paddingBottom: 4 }}>
          {loading ? (
            <TransactionsPeriodSkeleton />
          ) : (
            <PeriodBar
              period={period}
              onKind={changeKind}
              onStep={step}
              canBack={bounds.canBack}
              canForward={bounds.canForward}
              since={earliest}
            />
          )}
        </View>
      )}

      <ScrollView
        contentContainerStyle={{ paddingHorizontal: CONTENT_INSET, paddingTop: 8, paddingBottom: DOCK_CLEARANCE }}
        showsVerticalScrollIndicator={false}
        stickyHeaderIndices={sticky}
      >
        {body}
      </ScrollView>


      <AddTransactionModal
        visible={addVisible}
        onClose={() => setAddVisible(false)}
        transaction={editingTxn}
        onDelete={() => {
          // Close the sheet first so the confirmation isn't stacked on top of it.
          const id = editingTxn?.id;
          setAddVisible(false);
          if (id != null) setDeletingTxnId(id);
        }}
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

/**
 * Android: whether the capture button should carry a dot. "disconnected" while
 * alerts aren't arriving; "missed" after a stretch they weren't, until the user
 * opens the sheet. Re-checked every few seconds and on returning to the app.
 */
function useCaptureIssue(active: boolean): "disconnected" | "missed" | null {
  const [issue, setIssue] = useState<"disconnected" | "missed" | null>(null);
  useEffect(() => {
    if (!active) return;
    const check = () => {
      const health = captureHealth();
      if (health === "disconnected") return setIssue("disconnected");
      setIssue(health === "connected" && listenerLog()?.gapUnseen ? "missed" : null);
    };
    check();
    const timer = setInterval(check, 4000);
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "active") check();
    });
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, [active]);
  return issue;
}

/**
 * The time the screen covers: Week, Month, Year or All, then the period itself
 * with steps back and forward. In All the label stays so nothing below jumps.
 */
function PeriodBar({
  period,
  onKind,
  onStep,
  canBack,
  canForward,
  since,
}: {
  period: Period;
  onKind: (k: PeriodKind) => void;
  onStep: (delta: number) => void;
  canBack: boolean;
  canForward: boolean;
  since: Date | null;
}) {
  const isAll = period.kind === "all";
  const near = periodNearName(period, new Date());
  const title = isAll ? "All time" : periodLabel(period);
  const sub = isAll ? (since ? `Since ${monthHeading(since)}` : null) : near;
  const unit = period.kind;

  return (
    <View>
      <View
        accessibilityRole="tablist"
        accessibilityLabel="Period"
        className="flex-row rounded-full p-1"
        style={{ borderWidth: 1, borderColor: palette.hairlineSoft, backgroundColor: palette.plate }}
      >
        {PERIOD_KINDS.map(({ key, label }) => {
          const selected = key === period.kind;
          return (
            <TouchableOpacity
              key={key}
              activeOpacity={PRESSED_OPACITY}
              onPress={() => onKind(key)}
              accessibilityRole="tab"
              accessibilityState={{ selected }}
              className={`min-h-[40px] flex-1 items-center justify-center rounded-full ${selected ? "bg-verdigris-deep" : ""}`}
            >
              <Text
                maxFontSizeMultiplier={1.3}
                className={`text-[14px] leading-5 ${selected ? "font-sans-semibold text-ink-bright" : "font-sans text-ink-soft"}`}
              >
                {label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      <View className="mt-3 flex-row items-center">
        <StepButton
          icon="chevron-back"
          label={`Previous ${unit}`}
          hidden={isAll}
          enabled={canBack}
          onPress={() => onStep(-1)}
        />
        <View className="flex-1 items-center" accessibilityRole="header" accessible>
          <Text
            className="font-sans-semibold text-[17px] leading-6 text-ink-bright"
            style={{ fontVariant: ["tabular-nums"] }}
            numberOfLines={1}
            maxFontSizeMultiplier={1.3}
          >
            {title}
          </Text>
          {sub ? (
            <Text className="font-sans text-[13px] leading-[18px] text-ink-soft" maxFontSizeMultiplier={1.3}>
              {sub}
            </Text>
          ) : null}
        </View>
        <StepButton
          icon="chevron-forward"
          label={`Next ${unit}`}
          hidden={isAll}
          enabled={canForward}
          onPress={() => onStep(1)}
        />
      </View>
    </View>
  );
}

function StepButton({
  icon,
  label,
  hidden,
  enabled,
  onPress,
}: {
  icon: "chevron-back" | "chevron-forward";
  label: string;
  hidden: boolean;
  enabled: boolean;
  onPress: () => void;
}) {
  // Hidden keeps its 44px so the label stays centred on the same axis in every period.
  if (hidden) return <View className="h-11 w-11" />;
  return (
    <TouchableOpacity
      activeOpacity={PRESSED_OPACITY}
      onPress={onPress}
      disabled={!enabled}
      hitSlop={6}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !enabled }}
      className="h-11 w-11 items-center justify-center"
      style={{ opacity: enabled ? 1 : 0.3 }}
    >
      <Ionicons name={icon} size={20} color={palette.verdigrisLt} />
    </TouchableOpacity>
  );
}

/** A day (week, month) or month (year, all) heading, with that group's net on the right. */
function GroupHeading({
  label,
  strong,
  first,
  net,
  formatNet,
}: {
  label: string;
  /** Month headings in a long list carry more weight than day headings. */
  strong: boolean;
  first: boolean;
  /** Null when the group is cut short by "Show more". */
  net: number | null;
  formatNet: (n: number) => string;
}) {
  const spacing = first ? "pt-1" : "pt-6";
  const text = strong
    ? "font-sans-semibold text-[15px] leading-5 text-ink-bright"
    : "font-sans-semibold text-[13px] leading-5 text-ink-soft";
  return (
    <View
      className={`flex-row items-baseline justify-between px-1 pb-2.5 ${spacing}`}
      style={{ backgroundColor: STICKY_BG }}
      accessibilityRole="header"
      accessible
      accessibilityLabel={net == null ? label : `${label}, net ${formatNet(net)}`}
    >
      <Text className={text} maxFontSizeMultiplier={1.3}>
        {label}
      </Text>
      {net != null && net !== 0 ? (
        <Text
          className="font-sans-medium text-[13px] leading-5 text-ink-soft"
          style={{ fontVariant: ["tabular-nums"] }}
          maxFontSizeMultiplier={1.3}
        >
          {formatNet(net)}
        </Text>
      ) : null}
    </View>
  );
}

type ListKind = "all" | "repeating";

/**
 * All transactions, or the repeats. Underlined section tabs rather than pills, so it reads as the
 * title of the list below and stays clearly secondary to the period control above it.
 */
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
    { key: "all", label: "Transactions" },
    { key: "repeating", label: "Repeating" },
  ];
  return (
    <View
      accessibilityRole="tablist"
      className="mb-2 mt-7 flex-row gap-7"
      style={{ borderBottomWidth: 1, borderBottomColor: palette.hairlineSoft }}
    >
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
            className="min-h-[44px] flex-row items-center gap-2"
            // The active underline sits over the shared baseline.
            style={{
              marginBottom: -1,
              borderBottomWidth: 2,
              borderBottomColor: selected ? palette.verdigrisLt : "transparent",
            }}
          >
            <Text
              maxFontSizeMultiplier={1.3}
              numberOfLines={1}
              className={`shrink text-[15px] leading-5 ${selected ? "font-sans-semibold text-ink-bright" : "font-sans text-ink-soft"}`}
            >
              {label}
            </Text>
            <View
              className="min-w-[22px] items-center rounded-full px-1.5"
              style={{ backgroundColor: selected ? palette.verdigrisDeep : palette.plate }}
            >
              <Text
                maxFontSizeMultiplier={1.3}
                className={`text-[12px] leading-5 ${selected ? "font-sans-semibold text-ink-bright" : "font-sans text-ink-soft"}`}
                style={{ fontVariant: ["tabular-nums"] }}
              >
                {counts[key]}
              </Text>
            </View>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

function rowIcon(type: TransactionInterface["type"], category: TransactionInterface["category"]) {
  if (type === "transfer") return "swap-horizontal-outline" as const;
  if (type === "income") {
    return (category && INCOME_CATEGORY_ICONS[category as keyof typeof INCOME_CATEGORY_ICONS]) || "arrow-down-outline";
  }
  return (category && SPENDING_CATEGORY_ICONS[category as keyof typeof SPENDING_CATEGORY_ICONS]) || "arrow-up-outline";
}

function TransactionListItem({
  transaction,
  accountName,
  toAccountName,
  index,
  last,
  showDate,
  onPress,
  onDuplicatePress,
}: {
  transaction: TransactionInterface;
  /** Put the day in the subtitle, for lists grouped by month. */
  showDate?: boolean;
  /** Linked account (a transfer's From line), if any. */
  accountName?: string;
  /** A transfer's To line. */
  toAccountName?: string;
  index: number;
  /** Last row of its group: no divider under it. */
  last: boolean;
  onPress: () => void;
  /** Offers Keep/Delete for the possible-duplicate chip; shown only when flagged. */
  onDuplicatePress?: () => void;
}) {
  const { formatRM } = useFormatRM();
  const reduced = useReducedMotion();
  const { type, amount, description, note, category } = transaction;
  const isTransfer = type === "transfer";
  const isIn = INFLOW_TYPES.includes(type);
  const label = description || (category ? categoryLabel(type, category) : TRANSACTION_TYPE_LABELS[type]);
  const day = showDate ? new Date(transaction.occurred_at) : null;
  const subtitle = [
    day && !Number.isNaN(day.getTime())
      ? day.toLocaleDateString("en-MY", { weekday: "short", day: "numeric" })
      : null,
    isTransfer
      ? `${accountName ?? "?"} → ${toAccountName ?? "?"}`
      : description && category
        ? categoryLabel(type, category)
        : null,
    isTransfer ? null : (accountName ?? null),
    transaction.capture_source ? "Auto" : null,
  ]
    .filter(Boolean)
    .join(" · ");
  // A transfer is neither money in nor out, so it carries no sign.
  const sign = isTransfer ? "" : isIn ? "+" : "-";

  return (
    <Animated.View
      entering={reduced || index >= 6 ? undefined : FadeIn.delay(index * 40).duration(duration.base)}
      layout={reduced ? undefined : LinearTransition.duration(duration.base)}
      style={last ? undefined : { borderBottomWidth: 1, borderBottomColor: palette.hairlineSoft }}
    >
      <TouchableOpacity
        activeOpacity={PRESSED_OPACITY}
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={`Edit ${label}`}
        className="min-h-[68px] flex-row items-center gap-3.5 px-4 py-3.5"
      >
        <View
          className="h-9 w-9 items-center justify-center rounded-full"
          style={{ backgroundColor: palette.plateHi }}
        >
          <Ionicons name={rowIcon(type, category)} size={17} color={isIn ? palette.verdigrisLt : palette.inkSoft} />
        </View>
        <View className="flex-1 gap-0.5">
          <Text numberOfLines={1} className="font-sans-semibold text-[15px] leading-5 text-ink">
            {label}
          </Text>
          {subtitle ? (
            <Text numberOfLines={1} className="font-sans text-[13px] leading-[18px] text-ink-soft" maxFontSizeMultiplier={1.3}>
              {subtitle}
            </Text>
          ) : null}
          {note ? (
            <Text numberOfLines={1} className="font-sans text-[12px] leading-4 text-ink-faint" maxFontSizeMultiplier={1.3}>
              {note}
            </Text>
          ) : null}
          {transaction.attention === "possible_duplicate" && onDuplicatePress ? (
            <TouchableOpacity
              activeOpacity={PRESSED_OPACITY}
              onPress={onDuplicatePress}
              accessibilityRole="button"
              accessibilityLabel="Possible duplicate. Tap for options"
              className="mt-0.5 flex-row items-center gap-1 self-start rounded-full px-2 py-0.5"
              style={{ backgroundColor: palette.plateHi, borderWidth: 1, borderColor: palette.hairlineSoft }}
            >
              <Ionicons name="copy-outline" size={11} color={palette.gold} />
              <Text maxFontSizeMultiplier={1.3} className="font-sans-semibold text-[11px] leading-4 text-ink-soft">
                Possible duplicate
              </Text>
            </TouchableOpacity>
          ) : null}
        </View>
        <Text
          className={`font-sans-semibold text-[15px] leading-5 ${isIn ? "text-verdigris-lt" : "text-ink"}`}
          style={{ fontVariant: ["tabular-nums"] }}
        >
          {sign}
          {formatRM(amount, { decimals: true })}
        </Text>
      </TouchableOpacity>
    </Animated.View>
  );
}
