import { IconButton } from "@/components/silver/icon-button";
import { Plate } from "@/components/silver/plate";
import { DOCK_CLEARANCE, ScreenFrame } from "@/components/silver/screen-frame";
import { SilverButton } from "@/components/silver/silver-button";
import { INCOME_CATEGORY_LABELS, SPENDING_CATEGORY_LABELS } from "@/components/transactions/category";
import { haptic, PRESSED_OPACITY } from "@/constants/motion";
import { CONTENT_INSET, palette } from "@/constants/palette";
import { useDestinationNav } from "@/hooks/use-destination-nav";
import { useFormatRM } from "@/hooks/use-format-rm";
import {
  buildHistory,
  buildMonthReport,
  ExpenseSliceKey,
  foldSlices,
  IncomeSliceKey,
  sameMonth,
  shiftMonth,
  toYearMonth,
  uncategorisedCount,
  YearMonth,
  zakatPaidInYear,
} from "@/local/report";
import { useGetReliefSummary } from "@/services/tax-relief";
import { useGetTransactions } from "@/services/transaction";
import { useGetZakatCategories } from "@/services/zakat";
import { Ionicons } from "@expo/vector-icons";
import { ReactNode, useMemo, useState } from "react";
import { ScrollView, Text, TouchableOpacity, View } from "react-native";
import { Donut, DonutSlice } from "./donut";
import { HistoryChart } from "./history-chart";

type Tab = "expenses" | "income" | "savings";
const TABS: { id: Tab; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { id: "expenses", label: "Expenses", icon: "arrow-up-circle-outline" },
  { id: "income", label: "Income", icon: "arrow-down-circle-outline" },
  { id: "savings", label: "Savings", icon: "wallet-outline" },
];

const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

/** Slices drawn in the ring; the rest fold into "Others". */
const MAX_SLICES = 5;
const HISTORY_MONTHS = 6;

const EXPENSE_LABELS: Record<ExpenseSliceKey, string> = {
  ...SPENDING_CATEGORY_LABELS,
  commitments: "Commitments",
};

const INCOME_LABELS: Record<IncomeSliceKey, string> = INCOME_CATEGORY_LABELS;

/**
 * Series colours in fixed order, drawn from the active theme so charts follow
 * it. "Others" is always the neutral ink. Checked for colour-blind separation
 * against the default theme's plate; the legend names every slice regardless.
 */
function seriesColors() {
  return [palette.verdigrisLt, palette.copper, palette.gold, palette.verdigris];
}

export function Reports() {
  const nav = useDestinationNav();
  const { formatRM, hideAmounts, setHideAmounts } = useFormatRM();
  const { data: transactions = [], isLoading } = useGetTransactions();

  const thisMonth = toYearMonth(new Date());
  const [month, setMonth] = useState<YearMonth>(thisMonth);
  const [tab, setTab] = useState<Tab>("expenses");
  const [selectedSlice, setSelectedSlice] = useState<string | null>(null);

  const report = useMemo(() => buildMonthReport(transactions, month), [transactions, month]);
  // The history window ends at the selected month, or at this month when looking further back would hide it.
  const historyEnd = useMemo(() => {
    const ahead = (thisMonth.year - month.year) * 12 + (thisMonth.month - month.month);
    return ahead < HISTORY_MONTHS ? thisMonth : month;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [month.year, month.month, thisMonth.year, thisMonth.month]);
  const history = useMemo(() => buildHistory(transactions, historyEnd, HISTORY_MONTHS), [transactions, historyEnd]);
  const untagged = useMemo(() => uncategorisedCount(transactions, month), [transactions, month]);

  const atCurrentMonth = sameMonth(month, thisMonth);
  const changeMonth = (ym: YearMonth) => {
    setMonth(ym);
    setSelectedSlice(null);
  };
  const changeTab = (t: Tab) => {
    if (t === tab) return;
    haptic.select();
    setTab(t);
    setSelectedSlice(null);
  };

  const money = (n: number) => formatRM(n, { decimals: true });
  const colors = seriesColors();

  // Ring slices and legend rows for the active tab.
  const chart = useMemo(() => {
    const paint = <K extends string>(slices: { key: K; amount: number; share: number }[], otherKey: K | null) => {
      let next = 0;
      return slices.map((s) => ({
        ...s,
        color: s.key === otherKey ? palette.inkFaint : colors[next++ % colors.length],
      }));
    };

    if (tab === "expenses") {
      const slices = paint(foldSlices(report.expenses.slices, MAX_SLICES, "other" as ExpenseSliceKey), "other");
      return {
        slices,
        labels: EXPENSE_LABELS as Record<string, string>,
        total: report.expenses.total,
        totalLabel: "Total expenses",
        empty: "No expenses recorded this month.",
      };
    }
    if (tab === "income") {
      return {
        slices: paint(foldSlices(report.income.slices, MAX_SLICES, "other" as IncomeSliceKey), "other"),
        labels: INCOME_LABELS as Record<string, string>,
        total: report.income.total,
        totalLabel: "Total income",
        empty: "No income recorded this month.",
      };
    }
    // Savings: where this month's income went.
    const { income, expenses, invested, kept } = report.savings;
    const parts = [
      { key: "spent", amount: Math.min(expenses, income), color: palette.gold },
      { key: "invested", amount: Math.min(invested, Math.max(0, income - expenses)), color: palette.verdigris },
      { key: "kept", amount: Math.max(0, kept), color: palette.verdigrisLt },
    ].filter((p) => p.amount > 0);
    return {
      slices: parts.map((p) => ({ ...p, share: income > 0 ? p.amount / income : 0 })),
      labels: { spent: "Spent", invested: "Invested", kept: "Kept as cash" } as Record<string, string>,
      total: report.savings.net,
      totalLabel: report.savings.net < 0 ? "Overspent" : "Saved",
      empty: "No income recorded this month, so there is nothing to split.",
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, report]);

  const selected = chart.slices.find((s) => s.key === selectedSlice) ?? null;
  const centerLabel = selected ? chart.labels[selected.key] : chart.totalLabel;
  const centerValue = selected ? money(selected.amount) : money(Math.abs(chart.total));
  const hasAny = transactions.length > 0;

  return (
    <ScreenFrame
      title="Reports"
      right={
        <IconButton
          icon={hideAmounts ? "eye-off-outline" : "eye-outline"}
          label={hideAmounts ? "Show amounts" : "Hide amounts"}
          onPress={() => setHideAmounts(!hideAmounts)}
        />
      }
    >
      <ScrollView
        contentContainerStyle={{ paddingHorizontal: CONTENT_INSET, paddingTop: 8, paddingBottom: DOCK_CLEARANCE }}
        showsVerticalScrollIndicator={false}
      >
        {!isLoading && !hasAny ? (
          <Plate>
            <Text className="font-sans text-[14px] leading-5 text-ink-soft">
              Reports are built from your transactions. Record some income and expenses in Activity and they will show
              up here, month by month.
            </Text>
            <View className="mt-3">
              <SilverButton label="Go to Activity" variant="secondary" onPress={() => nav.open("activity")} />
            </View>
          </Plate>
        ) : (
          <>
            <MonthPicker
              month={month}
              canGoForward={!atCurrentMonth}
              onPrev={() => changeMonth(shiftMonth(month, -1))}
              onNext={() => changeMonth(shiftMonth(month, 1))}
            />

            <Segmented value={tab} onChange={changeTab} />

            <Plate className="mt-4">
              <View className="flex-row items-center gap-4">
                <Donut
                  slices={chart.slices as DonutSlice[]}
                  selected={selectedSlice}
                  onSelect={setSelectedSlice}
                  centerLabel={centerLabel}
                  centerValue={centerValue}
                />
                <View className="flex-1">
                  {chart.slices.length === 0 ? (
                    <Text className="font-sans text-[14px] leading-5 text-ink-soft">{chart.empty}</Text>
                  ) : (
                    chart.slices.map((s) => (
                      <LegendRow
                        key={s.key}
                        color={s.color}
                        label={chart.labels[s.key] ?? s.key}
                        amount={money(s.amount)}
                        share={s.share}
                        active={selectedSlice == null || selectedSlice === s.key}
                        onPress={() => setSelectedSlice(selectedSlice === s.key ? null : s.key)}
                      />
                    ))
                  )}
                </View>
              </View>

              {tab === "savings" && report.savings.income > 0 && (
                <Text className="mt-4 font-sans text-[13px] leading-5 text-ink-soft">
                  {report.savings.net < 0
                    ? `You spent ${money(-report.savings.net)} more than you earned this month.`
                    : `You kept ${Math.round((report.savings.net / report.savings.income) * 100)}% of your income this month.`}
                </Text>
              )}
              {tab === "expenses" && untagged > 0 && (
                <TouchableOpacity
                  activeOpacity={PRESSED_OPACITY}
                  onPress={() => nav.open("activity")}
                  accessibilityRole="button"
                  className="mt-4 min-h-11 flex-row items-center gap-2"
                >
                  <Ionicons name="pricetag-outline" size={16} color={palette.gold} />
                  <Text className="flex-1 font-sans text-[13px] leading-5 text-ink-soft">
                    {untagged} {untagged === 1 ? "expense has" : "expenses have"} no category and count as Others. Tap one
                    in Activity to give it a category.
                  </Text>
                  <Ionicons name="chevron-forward" size={16} color={palette.gold} />
                </TouchableOpacity>
              )}
            </Plate>

            <SectionTitle>Monthly history</SectionTitle>
            <Plate>
              <View className="mb-3 flex-row gap-4">
                <LegendKey color={colors[0]} label="Income" />
                <LegendKey color={palette.gold} label="Expenses" />
              </View>
              <HistoryChart
                points={history}
                selected={month}
                onSelect={changeMonth}
                incomeColor={colors[0]}
                expenseColor={palette.gold}
                hideAmounts={hideAmounts}
              />
              <View className="mt-3 flex-row justify-between" style={{ borderTopWidth: 1, borderTopColor: palette.hairlineSoft, paddingTop: 10 }}>
                <Figure label={`${MONTH_NAMES[month.month].slice(0, 3)} income`} value={money(report.savings.income)} />
                <Figure label="Expenses" value={money(report.savings.expenses)} />
                <Figure label="Net" value={`${report.savings.net < 0 ? "-" : ""}${money(Math.abs(report.savings.net))}`} />
              </View>
            </Plate>

            <ZakatAndTax year={month.year} transactions={transactions} money={money} />
          </>
        )}
      </ScrollView>
    </ScreenFrame>
  );
}

function MonthPicker({
  month,
  canGoForward,
  onPrev,
  onNext,
}: {
  month: YearMonth;
  canGoForward: boolean;
  onPrev: () => void;
  onNext: () => void;
}) {
  return (
    <View className="flex-row items-center justify-between">
      <TouchableOpacity
        activeOpacity={PRESSED_OPACITY}
        onPress={onPrev}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel="Previous month"
        className="h-11 w-11 items-center justify-center"
      >
        <Ionicons name="chevron-back" size={20} color={palette.gold} />
      </TouchableOpacity>
      <Text accessibilityRole="header" className="flex-1 text-center font-sans-semibold text-[17px] leading-6 text-ink-bright">
        {MONTH_NAMES[month.month]} {month.year}
      </Text>
      <TouchableOpacity
        activeOpacity={PRESSED_OPACITY}
        onPress={onNext}
        disabled={!canGoForward}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel="Next month"
        accessibilityState={{ disabled: !canGoForward }}
        className="h-11 w-11 items-center justify-center"
        style={{ opacity: canGoForward ? 1 : 0.3 }}
      >
        <Ionicons name="chevron-forward" size={20} color={palette.gold} />
      </TouchableOpacity>
    </View>
  );
}

/** Underlined tabs with an icon each, the same pattern as the Transactions / Repeating switch. */
function Segmented({ value, onChange }: { value: Tab; onChange: (t: Tab) => void }) {
  return (
    <View
      accessibilityRole="tablist"
      className="mt-4 flex-row"
      style={{ borderBottomWidth: 1, borderBottomColor: palette.hairlineSoft }}
    >
      {TABS.map((t) => {
        const selected = t.id === value;
        return (
          <TouchableOpacity
            key={t.id}
            activeOpacity={PRESSED_OPACITY}
            onPress={() => onChange(t.id)}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            className="min-h-[48px] flex-1 flex-row items-center justify-center gap-2"
            // The active underline sits over the shared baseline.
            style={{
              marginBottom: -1,
              borderBottomWidth: 2,
              borderBottomColor: selected ? palette.verdigrisLt : "transparent",
            }}
          >
            <Ionicons name={t.icon} size={18} color={selected ? palette.verdigrisLt : palette.inkSoft} />
            <Text
              maxFontSizeMultiplier={1.3}
              numberOfLines={1}
              className={`shrink text-[15px] leading-5 ${selected ? "font-sans-semibold text-ink-bright" : "font-sans text-ink-soft"}`}
            >
              {t.label}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

function LegendRow({
  color,
  label,
  amount,
  share,
  active,
  onPress,
}: {
  color: string;
  label: string;
  amount: string;
  share: number;
  active: boolean;
  onPress: () => void;
}) {
  const pct = `${Math.round(share * 100)}%`;
  return (
    <TouchableOpacity
      activeOpacity={PRESSED_OPACITY}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${label}, ${amount}, ${pct}`}
      className="min-h-[40px] flex-row items-center gap-2"
      style={{ opacity: active ? 1 : 0.45 }}
    >
      <View style={{ width: 10, height: 10, borderRadius: 3, backgroundColor: color }} />
      <View className="flex-1">
        <Text numberOfLines={1} className="font-sans-medium text-[13px] leading-[18px] text-ink" maxFontSizeMultiplier={1.3}>
          {label}
        </Text>
        <Text
          numberOfLines={1}
          className="font-sans text-[12px] leading-4 text-ink-soft"
          style={{ fontVariant: ["tabular-nums"] }}
          maxFontSizeMultiplier={1.3}
        >
          {amount}
        </Text>
      </View>
      <Text
        className="font-sans-semibold text-[13px] leading-[18px] text-ink"
        style={{ fontVariant: ["tabular-nums"] }}
        maxFontSizeMultiplier={1.3}
      >
        {pct}
      </Text>
    </TouchableOpacity>
  );
}

function LegendKey({ color, label }: { color: string; label: string }) {
  return (
    <View className="flex-row items-center gap-2">
      <View style={{ width: 10, height: 10, borderRadius: 3, backgroundColor: color }} />
      <Text className="font-sans text-[13px] leading-5 text-ink-soft" maxFontSizeMultiplier={1.3}>
        {label}
      </Text>
    </View>
  );
}

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <View className="flex-1">
      <Text className="font-sans text-[12px] leading-4 text-ink-faint" maxFontSizeMultiplier={1.3}>
        {label}
      </Text>
      <Text
        numberOfLines={1}
        adjustsFontSizeToFit
        className="mt-0.5 font-sans-semibold text-[14px] leading-5 text-ink"
        style={{ fontVariant: ["tabular-nums"] }}
      >
        {value}
      </Text>
    </View>
  );
}

function SectionTitle({ children }: { children: ReactNode }) {
  return <Text className="mb-3 mt-7 font-sans-semibold text-[17px] leading-6 text-ink-bright">{children}</Text>;
}

/** Zakat paid and due, and tax relief claimed, for the selected month's year. */
function ZakatAndTax({
  year,
  transactions,
  money,
}: {
  year: number;
  transactions: Parameters<typeof zakatPaidInYear>[0];
  money: (n: number) => string;
}) {
  const nav = useDestinationNav();
  const { data: zakat } = useGetZakatCategories();
  const { data: relief = [] } = useGetReliefSummary(year);

  const paid = useMemo(() => zakatPaidInYear(transactions, year), [transactions, year]);
  const due = (zakat ?? []).reduce(
    (sum, c) => (c.haul_status === "DUE" || c.haul_status === "OVERDUE" ? sum + c.zakat_due : sum),
    0,
  );
  const claimed = relief.reduce((s, r) => s + r.claimed, 0);
  const cap = relief.reduce((s, r) => s + r.cap, 0);
  const used = relief.filter((r) => r.claimed > 0).length;

  const rule = { borderBottomWidth: 1, borderBottomColor: palette.hairlineSoft } as const;

  return (
    <>
      <SectionTitle>Zakat and tax</SectionTitle>
      <Plate>
        <LinkRow
          icon="moon-outline"
          title={`Zakat paid in ${year}`}
          value={money(paid)}
          detail={due > 0 ? `${money(due)} due now` : "Nothing due right now"}
          onPress={() => nav.open("zakat")}
          style={rule}
        />
        <LinkRow
          icon="receipt-outline"
          title={`Tax relief claimed, YA${year}`}
          value={money(claimed)}
          detail={
            cap > 0
              ? `of ${money(cap)} across ${used} of ${relief.length} categories`
              : "No relief tagged yet"
          }
          onPress={() => nav.open("tax")}
        />
      </Plate>
      <Text className="mt-2 font-sans text-[12px] leading-4 text-ink-faint" maxFontSizeMultiplier={1.3}>
        Zakat paid counts transactions recorded as Zakat Payment.
      </Text>
    </>
  );
}

function LinkRow({
  icon,
  title,
  value,
  detail,
  onPress,
  style,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  value: string;
  detail: string;
  onPress: () => void;
  style?: object;
}) {
  return (
    <TouchableOpacity
      activeOpacity={PRESSED_OPACITY}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${title}, ${value}, ${detail}`}
      className="min-h-11 flex-row items-center gap-3 py-3"
      style={style}
    >
      <Ionicons name={icon} size={20} color={palette.gold} />
      <View className="flex-1">
        <Text className="font-sans text-[13px] leading-5 text-ink-soft">{title}</Text>
        <Text className="font-sans-semibold text-[16px] leading-6 text-ink-bright" style={{ fontVariant: ["tabular-nums"] }}>
          {value}
        </Text>
        <Text className="font-sans text-[12px] leading-4 text-ink-faint" maxFontSizeMultiplier={1.3}>
          {detail}
        </Text>
      </View>
      <Ionicons name="chevron-forward" size={16} color={palette.gold} />
    </TouchableOpacity>
  );
}
