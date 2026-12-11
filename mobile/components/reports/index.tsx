import { AllDevTools } from "@/components/dev/all-dev-tools";
import { DevTools } from "@/components/dev/dev-tools";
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
  Period,
  PeriodKind,
  periodContaining,
  periodLabel,
  periodNearName,
  shiftPeriod,
  stepBounds,
} from "@/components/transactions/period";
import {
  buildPeriodHistory,
  buildPeriodReport,
  ExpenseSliceKey,
  foldSlices,
  IncomeSliceKey,
  uncategorisedInPeriod,
  zakatPaidInYear,
} from "@/local/report";
import { useGetReliefSummary } from "@/services/tax-relief";
import { useGetTransactions } from "@/services/transaction";
import { useGetZakatCategories } from "@/services/zakat";
import { Ionicons } from "@expo/vector-icons";
import { ReactNode, useMemo, useState } from "react";
import { ScrollView, Text, TouchableOpacity, View } from "react-native";
import { Donut, DonutSlice } from "./donut";
import { ChartPoint, HistoryChart } from "./history-chart";
import { ReportsSkeletonLoader } from "./skeleton-loader";

type Tab = "expenses" | "income" | "savings";
const TABS: { id: Tab; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { id: "expenses", label: "Expenses", icon: "arrow-up-circle-outline" },
  { id: "income", label: "Income", icon: "arrow-down-circle-outline" },
  { id: "savings", label: "Savings", icon: "wallet-outline" },
];

/** Daily, weekly and monthly views; the same switch as Activity, minus year and all. */
const REPORT_KINDS: { key: PeriodKind; label: string; history: string; bars: number }[] = [
  { key: "day", label: "Day", history: "Daily history", bars: 7 },
  { key: "week", label: "Week", history: "Weekly history", bars: 6 },
  { key: "month", label: "Month", history: "Monthly history", bars: 6 },
];

const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAYS_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** "today", "this week", "this month"; "on this day" or "in this week/month" when looking further away. */
function periodPhrase(p: Period, now: Date): string {
  const current = periodContaining(p.kind, now).start.getTime() === p.start.getTime();
  if (current) return p.kind === "day" ? "today" : `this ${p.kind}`;
  return p.kind === "day" ? "on this day" : `in this ${p.kind}`;
}

function chartPoint(p: { start: Date; kind: PeriodKind; income: number; expenses: number }): ChartPoint {
  const label =
    p.kind === "day"
      ? DAYS_SHORT[p.start.getDay()]
      : p.kind === "week"
        ? `${p.start.getDate()} ${MONTHS_SHORT[p.start.getMonth()]}`
        : MONTHS_SHORT[p.start.getMonth()];
  return { key: String(p.start.getTime()), label, name: periodLabel(periodContaining(p.kind, p.start)), income: p.income, expenses: p.expenses };
}

/** Slices drawn in the ring; the rest fold into "Others". */
const MAX_SLICES = 5;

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

  const [period, setPeriod] = useState<Period>(() => periodContaining("month", new Date()));
  const [previewSkeleton, setPreviewSkeleton] = useState(false);
  const [tab, setTab] = useState<Tab>("expenses");
  const [selectedSlice, setSelectedSlice] = useState<string | null>(null);
  const kindInfo = REPORT_KINDS.find((k) => k.key === period.kind) ?? REPORT_KINDS[2];
  const now = new Date();
  const phrase = periodPhrase(period, now);

  const report = useMemo(() => buildPeriodReport(transactions, period), [transactions, period]);
  const bounds = useMemo(
    () => stepBounds(period, transactions.map((t) => t.occurred_at), new Date()),
    [transactions, period],
  );
  // The history window ends at the selected period, or at the current one when looking further back would hide it.
  const history = useMemo(() => {
    const current = periodContaining(period.kind, new Date());
    let ahead = 0;
    for (let p = period; p.start.getTime() < current.start.getTime() && ahead < kindInfo.bars; p = shiftPeriod(p, 1)) ahead++;
    const end = ahead < kindInfo.bars ? current : period;
    return buildPeriodHistory(transactions, end, kindInfo.bars).map(chartPoint);
  }, [transactions, period, kindInfo.bars]);
  const untagged = useMemo(() => uncategorisedInPeriod(transactions, period), [transactions, period]);

  const changePeriod = (next: Period) => {
    setPeriod(next);
    setSelectedSlice(null);
  };
  const changeKind = (kind: PeriodKind) => {
    if (kind === period.kind) return;
    haptic.select();
    // Keep looking at the same stretch of time: from a past month to Week lands on its last week, not this week.
    const anchor = new Date(Math.min(period.end.getTime() - 1, Date.now()));
    changePeriod(periodContaining(kind, anchor));
  };
  const stepPeriod = (delta: number) => {
    haptic.select();
    changePeriod(shiftPeriod(period, delta));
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
        empty: `No expenses recorded ${phrase}.`,
      };
    }
    if (tab === "income") {
      return {
        slices: paint(foldSlices(report.income.slices, MAX_SLICES, "other" as IncomeSliceKey), "other"),
        labels: INCOME_LABELS as Record<string, string>,
        total: report.income.total,
        totalLabel: "Total income",
        empty: `No income recorded ${phrase}.`,
      };
    }
    // Savings: where the period's income went.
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
      empty: `No income recorded ${phrase}, so there is nothing to split.`,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, report]);

  const selected = chart.slices.find((s) => s.key === selectedSlice) ?? null;
  const centerLabel = selected ? chart.labels[selected.key] : chart.totalLabel;
  const centerValue = selected ? money(selected.amount) : money(Math.abs(chart.total));
  const hasAny = transactions.length > 0;
  const loading = isLoading || previewSkeleton;

  return (
    <ScreenFrame
      title="Reports"
      right={
        <>
          <IconButton
            icon={hideAmounts ? "eye-off-outline" : "eye-outline"}
            label={hideAmounts ? "Show amounts" : "Hide amounts"}
            onPress={() => setHideAmounts(!hideAmounts)}
          />
          <DevTools>
            <AllDevTools skeleton={{ active: previewSkeleton, onToggle: () => setPreviewSkeleton((v) => !v) }} />
          </DevTools>
        </>
      }
    >
      <ScrollView
        contentContainerStyle={{ paddingHorizontal: CONTENT_INSET, paddingTop: 8, paddingBottom: DOCK_CLEARANCE }}
        showsVerticalScrollIndicator={false}
      >
        {!loading && !hasAny ? (
          <Plate>
            <Text className="font-sans text-[14px] leading-5 text-ink-soft">
              Reports are built from your transactions. Record some income and expenses in Activity and they will show
              up here by day, week and month.
            </Text>
            <View className="mt-3">
              <SilverButton label="Go to Activity" variant="secondary" onPress={() => nav.open("activity")} />
            </View>
          </Plate>
        ) : (
          <>
            <PeriodBar
              period={period}
              onKind={changeKind}
              onStep={stepPeriod}
              canBack={bounds.canBack}
              canForward={bounds.canForward}
            />

            <Segmented value={tab} onChange={changeTab} />

            {loading ? (
              <ReportsSkeletonLoader />
            ) : (
              <>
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
                    ? `You spent ${money(-report.savings.net)} more than you earned ${phrase}.`
                    : `You kept ${Math.round((report.savings.net / report.savings.income) * 100)}% of your income ${phrase}.`}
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

            <SectionTitle>{kindInfo.history}</SectionTitle>
            <Plate>
              <View className="mb-3 flex-row gap-4">
                <LegendKey color={colors[0]} label="Income" />
                <LegendKey color={palette.gold} label="Expenses" />
              </View>
              <HistoryChart
                points={history}
                selectedKey={String(period.start.getTime())}
                onSelect={(key) => changePeriod(periodContaining(period.kind, new Date(Number(key))))}
                incomeColor={colors[0]}
                expenseColor={palette.gold}
                hideAmounts={hideAmounts}
              />
              <View className="mt-3 flex-row justify-between" style={{ borderTopWidth: 1, borderTopColor: palette.hairlineSoft, paddingTop: 10 }}>
                <Figure label="Income" value={money(report.savings.income)} />
                <Figure label="Expenses" value={money(report.savings.expenses)} />
                <Figure label="Net" value={`${report.savings.net < 0 ? "-" : ""}${money(Math.abs(report.savings.net))}`} />
              </View>
            </Plate>

            <ZakatAndTax year={period.start.getFullYear()} transactions={transactions} money={money} />
              </>
            )}
          </>
        )}
      </ScrollView>
    </ScreenFrame>
  );
}

/** Day / Week / Month switch (same pill as Activity), then the period itself with steps back and forward. */
function PeriodBar({
  period,
  onKind,
  onStep,
  canBack,
  canForward,
}: {
  period: Period;
  onKind: (k: PeriodKind) => void;
  onStep: (delta: number) => void;
  canBack: boolean;
  canForward: boolean;
}) {
  const near = periodNearName(period, new Date());
  const unit = period.kind;
  const step = (icon: "chevron-back" | "chevron-forward", delta: number, enabled: boolean) => (
    <TouchableOpacity
      activeOpacity={PRESSED_OPACITY}
      onPress={() => onStep(delta)}
      disabled={!enabled}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel={`${delta < 0 ? "Previous" : "Next"} ${unit}`}
      accessibilityState={{ disabled: !enabled }}
      className="h-11 w-11 items-center justify-center"
      style={{ opacity: enabled ? 1 : 0.3 }}
    >
      <Ionicons name={icon} size={20} color={palette.ink} />
    </TouchableOpacity>
  );

  return (
    <View>
      <View
        accessibilityRole="tablist"
        accessibilityLabel="Period"
        className="flex-row rounded-full p-1"
        style={{ borderWidth: 1, borderColor: palette.hairlineSoft, backgroundColor: palette.plate }}
      >
        {REPORT_KINDS.map(({ key, label }) => {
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
        {step("chevron-back", -1, canBack)}
        <View className="flex-1 items-center" accessibilityRole="header" accessible>
          <Text
            className="font-sans-semibold text-[17px] leading-6 text-ink-bright"
            style={{ fontVariant: ["tabular-nums"] }}
            numberOfLines={1}
            maxFontSizeMultiplier={1.3}
          >
            {periodLabel(period)}
          </Text>
          {near ? (
            <Text className="font-sans text-[12px] leading-4 text-ink-soft" maxFontSizeMultiplier={1.3}>
              {near}
            </Text>
          ) : null}
        </View>
        {step("chevron-forward", 1, canForward)}
      </View>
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
