import { useEffect, useMemo, useRef, useState } from 'react'
import { List, ListDataSource, TapGestureRecognizer, Text, View, type ListRenderers } from 'nitro-ui-renderer'
import { fontDisplay, fontSansSemiBold } from '../theme/fonts'
import { SilverButton } from '../components/silver/silver-button'
import { chipLayout, chipStyle, chipText } from '../components/silver/field-styles'
import { haptic } from '../constants/motion'
import { palette } from '../constants/palette'
import {
  periodContaining,
  shiftPeriod,
  type Period,
  type PeriodKind,
} from '../components/transactions/period'
import type { TransactionCategory, TransactionInterface } from '../interface/transaction'
import { round2 } from '../local/money'
import {
  buildHistory,
  buildMonthReport,
  buildPeriodHistory,
  buildPeriodReport,
  foldSlices,
  shiftMonth,
  toYearMonth,
  type ExpenseSliceKey,
  type IncomeSliceKey,
  type Slice,
  type YearMonth,
} from '../local/report'
import { getAllTransactions } from '../local/transaction-service'

// Reports (read-only): income / expenses / net summary for the selected
// period, expense and income breakdowns by category (top slices via
// foldSlices, the rest folded into "Other"), and a short history. Month mode
// (the default) is exactly the original behavior: month stepper +
// buildMonthReport + 6-month buildHistory. Day/Week modes below it step by
// day/week and use buildPeriodReport / buildPeriodHistory, mirroring the
// mobile Reports period tabs (history bars: day 7, week 6, month 6).
// All numbers are computed in-screen from getAllTransactions() via
// local/report -- the same definitions Activity uses.
// Rendering follows TransactionsScreen: `List` (native recycled cells via
// ListDataSource) with one row type per section, instead of ScrollView,
// because the breakdown/history rows are an unbounded category list.
// TODO(real port): donut / history charts, savings (invested/kept)
// breakdown, hide-amounts privacy toggle, pull-to-refresh, and
// remount/rebind on theme change.

type SummaryData = { incomeLabel: string; expensesLabel: string; netLabel: string; netColor: string; countLabel: string }
type HeadingData = { title: string }
type SliceData = { label: string; amountLabel: string; shareLabel: string; amountColor: string }
type HistoryData = { label: string; incomeLabel: string; expensesLabel: string }

type Rows = {
  summary: SummaryData
  heading: HeadingData
  slice: SliceData
  history: HistoryData
}

const renderers: ListRenderers<Rows> = {
  summary: ({ item }) => {
    const d = item.data
    return (
      <View
        layout={{ padding: 12, marginBottom: 8 }}
        style={{ background: palette.plate, borderColor: palette.hairlineSoft, cornerRadius: 12 }}
      >
        <View layout={{ flexDirection: 'row', alignItems: 'center' }}>
          <View layout={{ flex: 1 }}>
            <Text color={palette.inkSoft} fontSize={12} numberOfLines={1} iosRenderer="core-text">Income</Text>
            <Text color={palette.verdigrisLt} fontSize={15} fontWeight="semibold" layout={{ marginTop: 2 }} numberOfLines={1} iosRenderer="core-text">
              {d.incomeLabel}
            </Text>
          </View>
          <View layout={{ flex: 1 }}>
            <Text color={palette.inkSoft} fontSize={12} numberOfLines={1} iosRenderer="core-text">Expenses</Text>
            <Text color={palette.ember} fontSize={15} fontWeight="semibold" layout={{ marginTop: 2 }} numberOfLines={1} iosRenderer="core-text">
              {d.expensesLabel}
            </Text>
          </View>
          <View layout={{ flex: 1, alignItems: 'flex-end' }}>
            <Text color={palette.inkSoft} fontSize={12} numberOfLines={1} iosRenderer="core-text">Net</Text>
            <Text color={d.netColor} fontSize={15} fontWeight="semibold" layout={{ marginTop: 2 }} numberOfLines={1} iosRenderer="core-text">
              {d.netLabel}
            </Text>
          </View>
        </View>
        <Text color={palette.inkFaint} fontSize={11} layout={{ marginTop: 6 }} numberOfLines={1} iosRenderer="core-text">
          {d.countLabel}
        </Text>
      </View>
    )
  },
  heading: ({ item }) => (
    <Text color={palette.inkBright} font={fontSansSemiBold} fontSize={17} layout={{ marginTop: 12, marginBottom: 8 }} numberOfLines={1} iosRenderer="core-text">
      {item.data.title}
    </Text>
  ),
  slice: ({ item }) => {
    const d = item.data
    return (
      <View
        layout={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 10, marginBottom: 8 }}
        style={{ background: palette.plate, borderColor: palette.hairlineSoft, cornerRadius: 12 }}
      >
        <View layout={{ flex: 1 }}>
          <Text color={palette.inkBright} fontSize={15} fontWeight="semibold" numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
            {d.label}
          </Text>
          {d.shareLabel.length > 0 ? (
            <Text color={palette.inkSoft} fontSize={12} layout={{ marginTop: 2 }} numberOfLines={1} iosRenderer="core-text">
              {d.shareLabel}
            </Text>
          ) : null}
        </View>
        <Text color={d.amountColor} fontSize={15} fontWeight="semibold" numberOfLines={1} iosRenderer="core-text">
          {d.amountLabel}
        </Text>
      </View>
    )
  },
  history: ({ item }) => {
    const d = item.data
    return (
      <View
        layout={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 10, marginBottom: 8 }}
        style={{ background: palette.plate, borderColor: palette.hairlineSoft, cornerRadius: 12 }}
      >
        <Text color={palette.inkBright} fontSize={15} fontWeight="semibold" layout={{ flex: 1 }} numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
          {d.label}
        </Text>
        <View layout={{ alignItems: 'flex-end' }}>
          <Text color={palette.verdigrisLt} fontSize={13} fontWeight="medium" numberOfLines={1} iosRenderer="core-text">
            {d.incomeLabel}
          </Text>
          <Text color={palette.ember} fontSize={13} fontWeight="medium" layout={{ marginTop: 2 }} numberOfLines={1} iosRenderer="core-text">
            {d.expensesLabel}
          </Text>
        </View>
      </View>
    )
  },
}

function createDataSource() {
  return new ListDataSource<Rows>({
    isContentEqualByType: {
      summary: (before, after) =>
        before.data.incomeLabel === after.data.incomeLabel &&
        before.data.expensesLabel === after.data.expensesLabel &&
        before.data.netLabel === after.data.netLabel &&
        before.data.netColor === after.data.netColor &&
        before.data.countLabel === after.data.countLabel,
      heading: (before, after) => before.data.title === after.data.title,
      slice: (before, after) =>
        before.data.label === after.data.label &&
        before.data.amountLabel === after.data.amountLabel &&
        before.data.shareLabel === after.data.shareLabel &&
        before.data.amountColor === after.data.amountColor,
      history: (before, after) =>
        before.data.label === after.data.label &&
        before.data.incomeLabel === after.data.incomeLabel &&
        before.data.expensesLabel === after.data.expensesLabel,
    },
  })
}

// Category labels mirror TransactionsScreen / mobile category.ts; the slice
// keys here are ExpenseSliceKey / IncomeSliceKey from local/report, where
// "debt" spending already arrives as "commitments".
const EXPENSE_LABELS: Partial<Record<ExpenseSliceKey, string>> = {
  food: 'Food & drinks',
  groceries: 'Groceries',
  transport: 'Transport',
  bills: 'Bills & utilities',
  shopping: 'Shopping',
  health: 'Health',
  education: 'Education',
  family: 'Family & kids',
  entertainment: 'Entertainment',
  travel: 'Travel',
  giving: 'Sadaqah & gifts',
  commitments: 'Commitments',
  zakat: 'Zakat',
  other: 'Others',
}

const INCOME_LABELS: Partial<Record<IncomeSliceKey, string>> = {
  salary: 'Salary',
  business: 'Business & side income',
  dividend: 'Dividends',
  interest: 'Interest & hibah',
  gift: 'Gifts received',
  refund: 'Refunds & cashback',
  other: 'Others',
}

/** Category labels are keyed by the shared TransactionCategory union in
 *  TransactionsScreen; slice keys are subsets of it, so a key missing from
 *  the maps above falls back to the raw key. */
function sliceLabel(
  labels: Partial<Record<string, string>>,
  key: string,
): string {
  return labels[key] ?? key
}

/** RM formatting (mirrors mobile useFormatRM without the hide-amounts mask). */
function formatRM(value: number): string {
  const rounded = round2(value)
  const hasSen = Math.round(Math.abs(rounded) * 100) % 100 !== 0
  const body = Math.abs(rounded).toLocaleString('en-US', {
    minimumFractionDigits: hasSen ? 2 : 0,
    maximumFractionDigits: hasSen ? 2 : 0,
  })
  return `RM${body}`
}

function formatSignedRM(value: number): string {
  const rounded = round2(value)
  if (rounded === 0) return formatRM(0)
  return `${rounded < 0 ? '−' : '+'}${formatRM(rounded)}`
}

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const MONTHS_FULL = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
]

function monthLabel(ym: YearMonth): string {
  return `${MONTHS_FULL[ym.month]} ${ym.year}`
}

// Day / Week / Month switch, same kinds and bar counts as mobile Reports'
// REPORT_KINDS (day 7, week 6, month 6). The history title keeps this
// screen's existing "Last N months" wording for month mode.
const REPORT_KINDS: { key: PeriodKind; label: string; bars: number; historyTitle: string }[] = [
  { key: 'day', label: 'Day', bars: 7, historyTitle: 'Last 7 days' },
  { key: 'week', label: 'Week', bars: 6, historyTitle: 'Last 6 weeks' },
  { key: 'month', label: 'Month', bars: 6, historyTitle: 'Last 6 months' },
]

const DAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

/** "12 Dec 2026" from a period start (or any date). */
function dayLabel(d: Date): string {
  return `${d.getDate()} ${MONTHS_SHORT[d.getMonth()]} ${d.getFullYear()}`
}

/** "Mon 8 Dec 2026" -- the day form of mobile's history-chart point label. */
function dayHistoryLabel(d: Date): string {
  return `${DAYS_SHORT[d.getDay()]} ${d.getDate()} ${MONTHS_SHORT[d.getMonth()]} ${d.getFullYear()}`
}

/** "8–14 Dec 2026" (Monday..Sunday) from a week period's start/end. */
function weekLabel(p: Period): string {
  const a = p.start
  const b = new Date(p.end.getFullYear(), p.end.getMonth(), p.end.getDate() - 1)
  if (a.getFullYear() !== b.getFullYear()) return `${dayLabel(a)}–${dayLabel(b)}`
  if (a.getMonth() !== b.getMonth()) {
    return `${a.getDate()} ${MONTHS_SHORT[a.getMonth()]}–${b.getDate()} ${MONTHS_SHORT[b.getMonth()]} ${b.getFullYear()}`
  }
  return `${a.getDate()}–${b.getDate()} ${MONTHS_SHORT[b.getMonth()]} ${b.getFullYear()}`
}

function periodStepperLabel(p: Period): string {
  return p.kind === 'week' ? weekLabel(p) : dayLabel(p.start)
}

/** One segmented-pill option: TapGestureRecognizer on the chip box (the
 *  transaction-sheet Chip pattern, using the shared field-styles chips). */
function PeriodChip({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  const latest = useRef(onPress)
  latest.current = onPress
  const tap = useMemo(() => {
    const recognizer = new TapGestureRecognizer()
    recognizer.onTap = () => {
      haptic.select()
      latest.current()
    }
    return recognizer
  }, [])
  return (
    <View layout={chipLayout()} style={chipStyle(selected)} gestureRecognizers={[tap]}>
      <Text {...chipText(selected)}>{label}</Text>
    </View>
  )
}

function shareLabel(share: number): string {
  return `${Math.round(share * 100)}%`
}

/** At most 6 rows: the largest named slices plus everything else folded
 *  into "other" (already last) via foldSlices. */
function sliceRows<K extends string>(
  slices: Slice<K>[],
  labels: Partial<Record<K, string>> | Partial<Record<TransactionCategory, string>>,
  amountColor: string,
  emptyLabel: string,
): SliceData[] {
  const folded = foldSlices(slices, 6, 'other' as K)
  if (folded.length === 0) {
    return [{ label: emptyLabel, amountLabel: formatRM(0), shareLabel: '', amountColor: palette.inkFaint }]
  }
  return folded.map((s) => ({
    label: sliceLabel(labels as Partial<Record<string, string>>, s.key),
    amountLabel: formatRM(s.amount),
    shareLabel: shareLabel(s.share),
    amountColor,
  }))
}

type LoadState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; totalCount: number }

export function ReportsScreen() {
  const [dataSource] = useState(createDataSource)
  const [state, setState] = useState<LoadState>({ status: 'loading' })
  const [transactions, setTransactions] = useState<TransactionInterface[]>([])
  const [ym, setYm] = useState<YearMonth>(() => toYearMonth(new Date()))
  // Period switcher state: month mode keeps using `ym` above exactly as
  // before; day/week modes derive their Period from this anchor date.
  const [periodKind, setPeriodKind] = useState<PeriodKind>('month')
  const [anchor, setAnchor] = useState<Date>(() => new Date())
  const currentYm = useMemo(() => toYearMonth(new Date()), [])
  const atCurrentMonth = ym.year === currentYm.year && ym.month === currentYm.month
  const kindInfo = REPORT_KINDS.find((k) => k.key === periodKind) ?? REPORT_KINDS[2]
  const period = useMemo<Period | null>(
    () => (periodKind === 'month' ? null : periodContaining(periodKind, anchor)),
    [periodKind, anchor],
  )
  const atCurrentPeriod =
    periodKind === 'month'
      ? atCurrentMonth
      : !!period && period.start.getTime() === periodContaining(periodKind, new Date()).start.getTime()

  // Switch kind keeping the same stretch of time in view (mobile changeKind):
  // anchor on the current period's last instant, clamped to now, so a past
  // month lands on its last day/week and this month lands on today/this week.
  // Switching to Month re-seeds `ym` from that anchor; Month itself is
  // otherwise untouched.
  const changeKind = (kind: PeriodKind) => {
    if (kind === periodKind || state.status !== 'ready') return
    const current: Period =
      periodKind === 'month' ? periodContaining('month', new Date(ym.year, ym.month, 1)) : period!
    const effective = new Date(Math.min(current.end.getTime() - 1, Date.now()))
    setAnchor(effective)
    if (kind === 'month') setYm(toYearMonth(effective))
    setPeriodKind(kind)
  }

  const stepPeriod = (delta: number) => {
    if (periodKind === 'month') {
      setYm((cur) => shiftMonth(cur, delta))
    } else if (period) {
      setAnchor(shiftPeriod(period, delta).start)
    }
  }

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const txns = await getAllTransactions()
        if (cancelled) return
        setTransactions(txns)
        setState({ status: 'ready', totalCount: txns.length })
      } catch (err) {
        if (!cancelled) {
          setState({ status: 'error', message: err instanceof Error ? err.message : String(err) })
        }
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  // Rebuild all rows whenever the transaction set or the selected period
  // changes. Computations themselves live in local/report. Month mode is
  // the original path (buildMonthReport + buildHistory + monthLabel);
  // day/week use buildPeriodReport/buildPeriodHistory over `period`.
  useEffect(() => {
    if (state.status !== 'ready') return
    const isMonth = periodKind === 'month'
    const report = isMonth ? buildMonthReport(transactions, ym) : buildPeriodReport(transactions, period!)
    const periodText = isMonth ? monthLabel(ym) : periodStepperLabel(period!)
    const net = report.savings.net
    const rows: Array<
      | { type: 'summary'; key: string; data: SummaryData; height: number }
      | { type: 'heading'; key: string; data: HeadingData; height: number }
      | { type: 'slice'; key: string; data: SliceData; height: number }
      | { type: 'history'; key: string; data: HistoryData; height: number }
    > = [
      {
        type: 'summary',
        key: 'summary',
        height: 92,
        data: {
          incomeLabel: formatRM(report.income.total),
          expensesLabel: formatRM(report.expenses.total),
          netLabel: formatSignedRM(net),
          netColor: net < 0 ? palette.ember : palette.verdigrisLt,
          countLabel: `${report.transactionCount} ${report.transactionCount === 1 ? 'transaction' : 'transactions'} in ${periodText}`,
        },
      },
      { type: 'heading', key: 'expenses-heading', height: 44, data: { title: 'Expenses' } },
      ...sliceRows(
        report.expenses.slices,
        EXPENSE_LABELS,
        palette.ember,
        isMonth ? 'No expenses this month' : `No expenses this ${periodKind}`,
      ).map((data, i) => ({ type: 'slice' as const, key: `expense-${i}`, data, height: 60 })),
      { type: 'heading', key: 'income-heading', height: 44, data: { title: 'Income' } },
      ...sliceRows(
        report.income.slices,
        INCOME_LABELS,
        palette.verdigrisLt,
        isMonth ? 'No income this month' : `No income this ${periodKind}`,
      ).map((data, i) => ({
        type: 'slice' as const,
        key: `income-${i}`,
        data,
        height: 60,
      })),
      { type: 'heading', key: 'history-heading', height: 44, data: { title: kindInfo.historyTitle } },
      ...(isMonth
        ? buildHistory(transactions, ym, 6).map((p) => ({
            type: 'history' as const,
            key: `history-${p.year}-${p.month}`,
            data: {
              label: `${MONTHS_SHORT[p.month]} ${p.year}`,
              incomeLabel: `In ${formatRM(p.income)}`,
              expensesLabel: `Out ${formatRM(p.expenses)}`,
            },
            height: 60,
          }))
        : buildPeriodHistory(transactions, period!, kindInfo.bars).map((p) => ({
            type: 'history' as const,
            key: `history-${p.start.getTime()}`,
            data: {
              label:
                p.kind === 'day'
                  ? dayHistoryLabel(p.start)
                  : weekLabel(periodContaining('week', p.start)),
              incomeLabel: `In ${formatRM(p.income)}`,
              expensesLabel: `Out ${formatRM(p.expenses)}`,
            },
            height: 60,
          }))),
    ]
    dataSource.replaceData(rows)
  }, [dataSource, state.status, transactions, ym, periodKind, period, kindInfo.bars])

  return (
    <View layout={{ flex: 1 }} style={{ background: palette.ground }}>
      <View layout={{ paddingHorizontal: 20, paddingTop: 16, paddingBottom: 8 }}>
        <Text color={palette.inkBright} font={fontDisplay} fontSize={26} numberOfLines={1} iosRenderer="core-text">
          Reports
        </Text>
        <View layout={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
          {REPORT_KINDS.map((k) => (
            <PeriodChip key={k.key} label={k.label} selected={periodKind === k.key} onPress={() => changeKind(k.key)} />
          ))}
        </View>
        <View layout={{ flexDirection: 'row', alignItems: 'center', marginTop: 8 }}>
          <SilverButton label="‹" variant="secondary" disabled={state.status !== 'ready'} onPress={() => stepPeriod(-1)} />
          <Text
            color={palette.inkBright}
            fontSize={16}
            fontWeight="semibold"
            layout={{ flex: 1, marginHorizontal: 8 }}
            numberOfLines={1}
            ellipsizeMode="tail"
            iosRenderer="core-text"
          >
            {periodKind === 'month' || !period ? monthLabel(ym) : periodStepperLabel(period)}
          </Text>
          <SilverButton label="›" variant="secondary" disabled={state.status !== 'ready' || atCurrentPeriod} onPress={() => stepPeriod(1)} />
        </View>
      </View>

      {state.status === 'loading' ? (
        <View layout={{ flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 24 }}>
          <Text color={palette.inkSoft} numberOfLines={1} iosRenderer="core-text">Loading reports…</Text>
        </View>
      ) : state.status === 'error' ? (
        <View layout={{ flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 24 }}>
          <Text color={palette.ember} fontWeight="semibold" numberOfLines={1} iosRenderer="core-text">Couldn’t load reports</Text>
          <Text color={palette.inkSoft} layout={{ marginTop: 8 }} numberOfLines={4}>{state.message}</Text>
        </View>
      ) : state.totalCount === 0 ? (
        <View layout={{ flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 24 }}>
          <Text color={palette.ink} fontWeight="semibold" numberOfLines={1} iosRenderer="core-text">No transactions yet</Text>
          <Text color={palette.inkSoft} layout={{ marginTop: 8 }} numberOfLines={2}>Income, spending and history by day, week and month will appear here once you add transactions.</Text>
        </View>
      ) : (
        <List
          dataSource={dataSource}
          renderers={renderers}
          estimatedItemSize={60}
          contentPadding={{ top: 8, right: 20, bottom: 24, left: 20 }}
          layout={{ flex: 1 }}
        />
      )}
    </View>
  )
}
