import { useEffect, useMemo, useRef, useState } from 'react'
import { useAtom } from 'jotai'
import { List, ListDataSource, TapGestureRecognizer, Text, View, type ListRenderers } from 'nitro-ui-renderer'
import { SvgXml } from 'nitro-ui-svg'
import { fontDisplay, fontSansSemiBold } from '../theme/fonts'
import { IconButton } from '../components/silver/icon-button'
import { SilverButton } from '../components/silver/silver-button'
import { hideAmountsAtom } from '../state/privacy.state'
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
// Donut (expenses, mobile's fold-to-5 slices) and the savings
// invested/kept breakdown are rows in the same List; hide-amounts
// (hideAmountsAtom, eye toggle in the header) masks every amount at
// row-build time, and pull-to-refresh re-runs the transaction load via
// List's refreshControl.
// TODO(real port): history chart, remount/rebind on theme change.

type SummaryData = { incomeLabel: string; expensesLabel: string; netLabel: string; netColor: string; countLabel: string }
type HeadingData = { title: string }
type SliceData = { label: string; amountLabel: string; shareLabel: string; amountColor: string }
type HistoryData = { label: string; incomeLabel: string; expensesLabel: string }
type DonutSliceData = { key: string; label: string; amountLabel: string; share: number; color: string }
type DonutData = { slices: DonutSliceData[]; centerLabel: string; centerValue: string; emptyLabel: string }
type SavingsData = { investedLabel: string; keptLabel: string; netLabel: string; netColor: string; note: string }

type Rows = {
  summary: SummaryData
  heading: HeadingData
  donut: DonutData
  savings: SavingsData
  slice: SliceData
  history: HistoryData
}

// Donut geometry ported from mobile components/reports/donut.tsx: arc
// paths on a 132px ring (stroke-only, no fill), a 2px gap between slices,
// a full circle for a single slice, and the hairline track underneath.
// Rendered as one nitro-ui-svg SvgXml document (the veins.tsx pattern:
// explicit stroke colors, NO tintColor — tint would flatten every slice
// to one color). Colors are baked into the row data at build time.
const DONUT_SIZE = 132
const DONUT_THICKNESS = 18
const DONUT_GAP = 2

function polar(cx: number, cy: number, r: number, angle: number) {
  return { x: cx + r * Math.sin(angle), y: cy - r * Math.cos(angle) }
}

function arcPath(cx: number, cy: number, r: number, start: number, end: number) {
  const a = polar(cx, cy, r, start)
  const b = polar(cx, cy, r, end)
  const large = end - start > Math.PI ? 1 : 0
  const f = (n: number) => n.toFixed(2)
  return `M ${f(a.x)} ${f(a.y)} A ${f(r)} ${f(r)} 0 ${large} 1 ${f(b.x)} ${f(b.y)}`
}

function donutXml(slices: DonutSliceData[]): string {
  const r = (DONUT_SIZE - DONUT_THICKNESS) / 2
  const c = DONUT_SIZE / 2
  const gapAngle = slices.length > 1 ? DONUT_GAP / r : 0
  let angle = 0
  const arcs: string[] = []
  for (const s of slices) {
    const sweep = s.share * Math.PI * 2
    const start = angle + gapAngle / 2
    const end = angle + sweep - gapAngle / 2
    angle += sweep
    if (slices.length === 1) {
      arcs.push(`<circle cx="${c}" cy="${c}" r="${r}" stroke="${s.color}" stroke-width="${DONUT_THICKNESS}" fill="none"/>`)
    } else if (end > start) {
      arcs.push(`<path d="${arcPath(c, c, r, start, end)}" stroke="${s.color}" stroke-width="${DONUT_THICKNESS}" fill="none"/>`)
    }
  }
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${DONUT_SIZE} ${DONUT_SIZE}">` +
    `<circle cx="${c}" cy="${c}" r="${r}" stroke="${palette.inkFaint}" stroke-width="${DONUT_THICKNESS}" fill="none" opacity="0.35"/>` +
    arcs.join('') +
    `</svg>`
  )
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
  donut: ({ item }) => {
    const d = item.data
    return (
      <View
        layout={{ padding: 12, marginBottom: 8 }}
        style={{ background: palette.plate, borderColor: palette.hairlineSoft, cornerRadius: 12 }}
      >
        <View layout={{ flexDirection: 'row', alignItems: 'center' }}>
          <View layout={{ width: DONUT_SIZE, height: DONUT_SIZE }}>
            <SvgXml xml={donutXml(d.slices)} layout={{ width: DONUT_SIZE, height: DONUT_SIZE }} />
            <View
              layout={{
                position: 'absolute', top: DONUT_THICKNESS, left: DONUT_THICKNESS,
                right: DONUT_THICKNESS, bottom: DONUT_THICKNESS,
                alignItems: 'center', justifyContent: 'center',
              }}
            >
              <Text color={palette.inkSoft} fontSize={12} numberOfLines={1} iosRenderer="core-text">{d.centerLabel}</Text>
              <Text color={palette.inkBright} fontSize={16} fontWeight="semibold" layout={{ marginTop: 2 }} numberOfLines={1} iosRenderer="core-text">
                {d.centerValue}
              </Text>
            </View>
          </View>
          <View layout={{ flex: 1, marginLeft: 12 }}>
            {d.slices.length === 0 ? (
              <Text color={palette.inkSoft} fontSize={13} numberOfLines={2}>{d.emptyLabel}</Text>
            ) : (
              d.slices.map((s) => (
                <View key={s.key} layout={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 5 }}>
                  <View layout={{ width: 10, height: 10, marginRight: 8 }} style={{ background: s.color, cornerRadius: 3 }} />
                  <View layout={{ flex: 1 }}>
                    <Text color={palette.inkBright} fontSize={13} fontWeight="semibold" numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
                      {s.label}
                    </Text>
                    <Text color={palette.inkSoft} fontSize={12} numberOfLines={1} iosRenderer="core-text">
                      {s.amountLabel}
                    </Text>
                  </View>
                  <Text color={palette.inkBright} fontSize={13} fontWeight="semibold" numberOfLines={1} iosRenderer="core-text">
                    {shareLabel(s.share)}
                  </Text>
                </View>
              ))
            )}
          </View>
        </View>
      </View>
    )
  },
  savings: ({ item }) => {
    const d = item.data
    const row = (label: string, value: string, color: string) => (
      <View layout={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 6 }}>
        <Text color={palette.inkSoft} fontSize={14} layout={{ flex: 1 }} numberOfLines={1} iosRenderer="core-text">{label}</Text>
        <Text color={color} fontSize={15} fontWeight="semibold" numberOfLines={1} iosRenderer="core-text">{value}</Text>
      </View>
    )
    return (
      <View
        layout={{ padding: 12, marginBottom: 8 }}
        style={{ background: palette.plate, borderColor: palette.hairlineSoft, cornerRadius: 12 }}
      >
        {row('Invested', d.investedLabel, palette.verdigrisLt)}
        {row('Kept as cash', d.keptLabel, palette.inkBright)}
        {row('Net saved', d.netLabel, d.netColor)}
        <Text color={palette.inkSoft} fontSize={12} layout={{ marginTop: 4 }} numberOfLines={2}>{d.note}</Text>
      </View>
    )
  },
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
      donut: (before, after) =>
        before.data.centerLabel === after.data.centerLabel &&
        before.data.centerValue === after.data.centerValue &&
        before.data.emptyLabel === after.data.emptyLabel &&
        before.data.slices.length === after.data.slices.length &&
        before.data.slices.every((s, i) => {
          const o = after.data.slices[i]
          return !!o && s.key === o.key && s.label === o.label && s.amountLabel === o.amountLabel && s.share === o.share && s.color === o.color
        }),
      savings: (before, after) =>
        before.data.investedLabel === after.data.investedLabel &&
        before.data.keptLabel === after.data.keptLabel &&
        before.data.netLabel === after.data.netLabel &&
        before.data.netColor === after.data.netColor &&
        before.data.note === after.data.note,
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

/** Same mask as HomeScreen / hooks/use-format-rm, shown while amounts are hidden. */
const MASKED_AMOUNT = 'RM****'

/** RM formatting (mirrors mobile useFormatRM); masked when hideAmounts is on. */
function formatRM(value: number, hideAmounts = false): string {
  if (hideAmounts) return MASKED_AMOUNT
  const rounded = round2(value)
  const hasSen = Math.round(Math.abs(rounded) * 100) % 100 !== 0
  const body = Math.abs(rounded).toLocaleString('en-US', {
    minimumFractionDigits: hasSen ? 2 : 0,
    maximumFractionDigits: hasSen ? 2 : 0,
  })
  return `RM${body}`
}

function formatSignedRM(value: number, hideAmounts = false): string {
  if (hideAmounts) return MASKED_AMOUNT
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
  hideAmounts = false,
): SliceData[] {
  const folded = foldSlices(slices, 6, 'other' as K)
  if (folded.length === 0) {
    return [{ label: emptyLabel, amountLabel: formatRM(0, hideAmounts), shareLabel: '', amountColor: palette.inkFaint }]
  }
  return folded.map((s) => ({
    label: sliceLabel(labels as Partial<Record<string, string>>, s.key),
    amountLabel: formatRM(s.amount, hideAmounts),
    shareLabel: shareLabel(s.share),
    amountColor,
  }))
}

/** Mobile series colors (components/reports/index.tsx), in fixed order. */
function seriesColors(): string[] {
  return [palette.verdigrisLt, palette.copper, palette.gold, palette.verdigris]
}

/** Donut slices: mobile folds to MAX_SLICES=5 with "other" as the neutral ink. */
function donutSlices(
  slices: Slice<ExpenseSliceKey>[],
  hideAmounts: boolean,
): DonutSliceData[] {
  const colors = seriesColors()
  let next = 0
  return foldSlices(slices, 5, 'other' as ExpenseSliceKey).map((s) => ({
    key: s.key,
    label: sliceLabel(EXPENSE_LABELS, s.key),
    amountLabel: formatRM(s.amount, hideAmounts),
    share: s.share,
    color: s.key === 'other' ? palette.inkFaint : colors[next++ % colors.length],
  }))
}

type LoadState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; totalCount: number }

export function ReportsScreen() {
  const [dataSource] = useState(createDataSource)
  const [state, setState] = useState<LoadState>({ status: 'loading' })
  const [hideAmounts, setHideAmounts] = useAtom(hideAmountsAtom)
  const [reloadNonce, setReloadNonce] = useState(0)
  const [refreshing, setRefreshing] = useState(false)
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
      if (!cancelled) setRefreshing(false)
    })()
    return () => {
      cancelled = true
    }
  }, [reloadNonce])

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
    const { invested, kept } = report.savings
    const savingsNote =
      report.savings.income > 0
        ? net < 0
          ? `You spent ${formatRM(-net, hideAmounts)} more than you earned.`
          : `You kept ${Math.round((net / report.savings.income) * 100)}% of your income.`
        : 'No income recorded, so there is nothing to split.'
    const rows: Array<
      | { type: 'summary'; key: string; data: SummaryData; height: number }
      | { type: 'heading'; key: string; data: HeadingData; height: number }
      | { type: 'donut'; key: string; data: DonutData; height: number }
      | { type: 'savings'; key: string; data: SavingsData; height: number }
      | { type: 'slice'; key: string; data: SliceData; height: number }
      | { type: 'history'; key: string; data: HistoryData; height: number }
    > = [
      {
        type: 'summary',
        key: 'summary',
        height: 92,
        data: {
          incomeLabel: formatRM(report.income.total, hideAmounts),
          expensesLabel: formatRM(report.expenses.total, hideAmounts),
          netLabel: formatSignedRM(net, hideAmounts),
          netColor: net < 0 ? palette.ember : palette.verdigrisLt,
          countLabel: `${report.transactionCount} ${report.transactionCount === 1 ? 'transaction' : 'transactions'} in ${periodText}`,
        },
      },
      {
        type: 'donut',
        key: 'expenses-donut',
        height: 168,
        data: {
          slices: donutSlices(report.expenses.slices, hideAmounts),
          centerLabel: 'Total expenses',
          centerValue: formatRM(report.expenses.total, hideAmounts),
          emptyLabel: isMonth ? 'No expenses this month' : `No expenses this ${periodKind}`,
        },
      },
      { type: 'heading', key: 'savings-heading', height: 44, data: { title: 'Savings' } },
      {
        type: 'savings',
        key: 'savings-breakdown',
        height: 164,
        data: {
          investedLabel: formatRM(invested, hideAmounts),
          keptLabel: formatRM(kept, hideAmounts),
          netLabel: formatSignedRM(net, hideAmounts),
          netColor: net < 0 ? palette.ember : palette.verdigrisLt,
          note: savingsNote,
        },
      },
      { type: 'heading', key: 'expenses-heading', height: 44, data: { title: 'Expenses' } },
      ...sliceRows(
        report.expenses.slices,
        EXPENSE_LABELS,
        palette.ember,
        isMonth ? 'No expenses this month' : `No expenses this ${periodKind}`,
        hideAmounts,
      ).map((data, i) => ({ type: 'slice' as const, key: `expense-${i}`, data, height: 60 })),
      { type: 'heading', key: 'income-heading', height: 44, data: { title: 'Income' } },
      ...sliceRows(
        report.income.slices,
        INCOME_LABELS,
        palette.verdigrisLt,
        isMonth ? 'No income this month' : `No income this ${periodKind}`,
        hideAmounts,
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
              incomeLabel: `In ${formatRM(p.income, hideAmounts)}`,
              expensesLabel: `Out ${formatRM(p.expenses, hideAmounts)}`,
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
              incomeLabel: `In ${formatRM(p.income, hideAmounts)}`,
              expensesLabel: `Out ${formatRM(p.expenses, hideAmounts)}`,
            },
            height: 60,
          }))),
    ]
    dataSource.replaceData(rows)
  }, [dataSource, state.status, transactions, ym, periodKind, period, kindInfo.bars, hideAmounts])

  return (
    <View layout={{ flex: 1 }} style={{ background: palette.ground }}>
      <View layout={{ paddingHorizontal: 20, paddingTop: 16, paddingBottom: 8 }}>
        <View layout={{ flexDirection: 'row', alignItems: 'center' }}>
          <Text color={palette.inkBright} font={fontDisplay} fontSize={26} layout={{ flex: 1 }} numberOfLines={1} iosRenderer="core-text">
            Reports
          </Text>
          <IconButton
            icon={hideAmounts ? 'eye-off-outline' : 'eye-outline'}
            label={hideAmounts ? 'Show amounts' : 'Hide amounts'}
            onPress={() => setHideAmounts(!hideAmounts)}
          />
        </View>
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
          refreshControl={{
            refreshing,
            tintColor: palette.gold,
            onRefresh: () => {
              setRefreshing(true)
              setReloadNonce((n) => n + 1)
            },
          }}
          layout={{ flex: 1 }}
        />
      )}
    </View>
  )
}
