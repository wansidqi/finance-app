import { useEffect, useMemo, useState } from 'react'
import { List, ListDataSource, Text, View, type ListRenderers } from 'nitro-ui-renderer'
import { fontDisplay, fontSansSemiBold } from '../theme/fonts'
import { SilverButton } from '../components/silver/silver-button'
import { palette } from '../constants/palette'
import type { TransactionCategory, TransactionInterface } from '../interface/transaction'
import { round2 } from '../local/money'
import {
  buildHistory,
  buildMonthReport,
  foldSlices,
  shiftMonth,
  toYearMonth,
  type ExpenseSliceKey,
  type IncomeSliceKey,
  type Slice,
  type YearMonth,
} from '../local/report'
import { getAllTransactions } from '../local/transaction-service'

// Monthly Reports (read-only): income / expenses / net summary for the
// selected month, expense and income breakdowns by category (top slices via
// foldSlices, the rest folded into "Other"), and a 6-month history. All
// numbers are computed in-screen from getAllTransactions() via local/report
// (buildMonthReport / buildHistory) -- the same definitions Activity uses.
// Rendering follows TransactionsScreen: `List` (native recycled cells via
// ListDataSource) with one row type per section, instead of ScrollView,
// because the breakdown/history rows are an unbounded category list.
// TODO(real port): day/week period switcher (mobile Reports has
// day/week/month tabs over buildPeriodReport/buildPeriodHistory), donut /
// history charts, savings (invested/kept) breakdown, hide-amounts privacy
// toggle, pull-to-refresh, and remount/rebind on theme change.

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
  const currentYm = useMemo(() => toYearMonth(new Date()), [])
  const atCurrentMonth = ym.year === currentYm.year && ym.month === currentYm.month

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

  // Rebuild all rows whenever the transaction set or the selected month
  // changes. Computations themselves live in local/report.
  useEffect(() => {
    if (state.status !== 'ready') return
    const report = buildMonthReport(transactions, ym)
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
          countLabel: `${report.transactionCount} ${report.transactionCount === 1 ? 'transaction' : 'transactions'} in ${monthLabel(ym)}`,
        },
      },
      { type: 'heading', key: 'expenses-heading', height: 44, data: { title: 'Expenses' } },
      ...sliceRows(report.expenses.slices, EXPENSE_LABELS, palette.ember, 'No expenses this month').map(
        (data, i) => ({ type: 'slice' as const, key: `expense-${i}`, data, height: 60 }),
      ),
      { type: 'heading', key: 'income-heading', height: 44, data: { title: 'Income' } },
      ...sliceRows(report.income.slices, INCOME_LABELS, palette.verdigrisLt, 'No income this month').map((data, i) => ({
        type: 'slice' as const,
        key: `income-${i}`,
        data,
        height: 60,
      })),
      { type: 'heading', key: 'history-heading', height: 44, data: { title: 'Last 6 months' } },
      ...buildHistory(transactions, ym, 6).map((p) => ({
        type: 'history' as const,
        key: `history-${p.year}-${p.month}`,
        data: {
          label: `${MONTHS_SHORT[p.month]} ${p.year}`,
          incomeLabel: `In ${formatRM(p.income)}`,
          expensesLabel: `Out ${formatRM(p.expenses)}`,
        },
        height: 60,
      })),
    ]
    dataSource.replaceData(rows)
  }, [dataSource, state.status, transactions, ym])

  return (
    <View layout={{ flex: 1 }} style={{ background: palette.ground }}>
      <View layout={{ paddingHorizontal: 20, paddingTop: 16, paddingBottom: 8 }}>
        <Text color={palette.inkBright} font={fontDisplay} fontSize={26} numberOfLines={1} iosRenderer="core-text">
          Reports
        </Text>
        <View layout={{ flexDirection: 'row', alignItems: 'center', marginTop: 8 }}>
          <SilverButton label="‹" variant="secondary" disabled={state.status !== 'ready'} onPress={() => setYm((cur) => shiftMonth(cur, -1))} />
          <Text
            color={palette.inkBright}
            fontSize={16}
            fontWeight="semibold"
            layout={{ flex: 1, marginHorizontal: 8 }}
            numberOfLines={1}
            ellipsizeMode="tail"
            iosRenderer="core-text"
          >
            {monthLabel(ym)}
          </Text>
          <SilverButton label="›" variant="secondary" disabled={state.status !== 'ready' || atCurrentMonth} onPress={() => setYm((cur) => shiftMonth(cur, 1))} />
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
          <Text color={palette.inkSoft} layout={{ marginTop: 8 }} numberOfLines={2}>Monthly income, spending and history will appear here once you add transactions.</Text>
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
