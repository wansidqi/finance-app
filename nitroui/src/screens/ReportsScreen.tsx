import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  ScrollView,
  ScrollViewContent,
  TapGestureRecognizer,
  View,
  useRootContext,
  type StyleProps,
  type ViewProps,
} from 'nitro-ui-renderer'
import { SvgXml } from 'nitro-ui-svg'
import { AppText } from '../components/silver/app-text'
import { IconButton } from '../components/silver/icon-button'
import { Plate } from '../components/silver/plate'
import { DOCK_CLEARANCE, ScreenFrame } from '../components/silver/screen-frame'
import { SilverButton } from '../components/silver/silver-button'
import { SilverIcon } from '../components/silver/silver-icon'
import { ErrorState } from '../components/silver/screen-state'
import { SkeletonLine, SkeletonPlate } from '../components/silver/skeleton'
import { INCOME_CATEGORY_LABELS, SPENDING_CATEGORY_LABELS } from '../components/transactions/category'
import {
  periodContaining,
  periodLabel,
  periodNearName,
  shiftPeriod,
  type Period,
  type PeriodKind,
} from '../components/transactions/period'
import { haptic } from '../constants/motion'
import { CONTENT_INSET, palette } from '../constants/palette'
import { useDestinationNav } from '../hooks/use-destination-nav'
import { useFormatRM } from '../hooks/use-format-rm'
import { useGetAllAllocations } from '../services/asset'
import { useGetReliefSummary } from '../services/tax-relief'
import { useGetTransactions } from '../services/transaction'
import { useGetZakatCategories } from '../services/zakat'
import {
  accountFlowsInPeriod,
  buildPeriodHistory,
  buildPeriodReport,
  foldSlices,
  prepareTransactions,
  splitKeptByAccountFlow,
  uncategorisedInPeriod,
  zakatPaidInYear,
  type ExpenseSliceKey,
  type IncomeSliceKey,
  type Slice,
} from '../local/report'

// Pixel-exact port of mobile/components/reports/index.tsx (+ donut.tsx,
// history-chart.tsx, skeleton-loader.tsx): ScreenFrame, period pill +
// stepper, underlined Expenses/Income/Savings tabs, donut plate with
// tappable legend, history-chart plate (bars + RMk axis), and the
// Zakat-and-tax link plate. All figures via useFormatRM (masked
// sign-less while amounts are hidden, a kept nitro fix).
//
// Adaptations (renderer limits): donut/history are fixed-geometry
// SvgXml/View charts (no measured onLayout width; the history bar width
// follows mobile's formula from the root-view width), donut arc taps
// have no SvgXml equivalent (legend taps remain, as in mobile), and the
// screen scrolls in a ScrollView like mobile rather than List cells.
// ErrorState retry is a deliberate addition: mobile has no screen-level
// error state for Reports.

type Tab = 'expenses' | 'income' | 'savings'
const TABS: { id: Tab; label: string; icon: string }[] = [
  { id: 'expenses', label: 'Expenses', icon: 'arrow-up-circle-outline' },
  { id: 'income', label: 'Income', icon: 'arrow-down-circle-outline' },
  { id: 'savings', label: 'Savings', icon: 'wallet-outline' },
]

const REPORT_KINDS: { key: PeriodKind; label: string; history: string; bars: number }[] = [
  { key: 'day', label: 'Day', history: 'Daily history', bars: 7 },
  { key: 'week', label: 'Week', history: 'Weekly history', bars: 6 },
  { key: 'month', label: 'Month', history: 'Monthly history', bars: 6 },
]

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const DAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

/** "today", "this week", "this month"; "on this day" or "in this week/month" when looking further away. */
function periodPhrase(p: Period, now: Date): string {
  const current = periodContaining(p.kind, now).start.getTime() === p.start.getTime()
  if (current) return p.kind === 'day' ? 'today' : `this ${p.kind}`
  return p.kind === 'day' ? 'on this day' : `in this ${p.kind}`
}

type ChartPoint = { key: string; label: string; name: string; income: number; expenses: number }

function chartPoint(p: { start: Date; kind: PeriodKind; income: number; expenses: number }): ChartPoint {
  const label =
    p.kind === 'day'
      ? DAYS_SHORT[p.start.getDay()]
      : p.kind === 'week'
        ? `${p.start.getDate()} ${MONTHS_SHORT[p.start.getMonth()]}`
        : MONTHS_SHORT[p.start.getMonth()]
  return { key: String(p.start.getTime()), label, name: periodLabel(periodContaining(p.kind, p.start)), income: p.income, expenses: p.expenses }
}

const MAX_SLICES = 5
/** Savings shows Spent + Invested plus up to 5 account slices (7 total). */
const MAX_SAVINGS_SLICES = 7

const EXPENSE_LABELS: Record<string, string> = { ...SPENDING_CATEGORY_LABELS, commitments: 'Commitments' }
const INCOME_LABELS: Record<string, string> = INCOME_CATEGORY_LABELS

/** Series colours in mobile's fixed order; "Others" is always the neutral ink. */
function seriesColors(): string[] {
  return [palette.verdigrisLt, palette.copper, palette.gold, palette.verdigris]
}

/** Distinct theme tokens for account slices; Spent/Invested keep gold/verdigris. */
function savingsAccountColors(): string[] {
  return [
    palette.verdigrisLt,
    palette.copper,
    palette.inkSoft,
    palette.goldDeep,
    palette.ember,
    palette.stock,
    palette.trackOff,
  ]
}

/** Root-view width in points (renderer has no useWindowDimensions; HomeScreen pattern). */
function useWindowWidth(): number {
  const controller = useRootContext()
  const [width, setWidth] = useState<number>(() => {
    try {
      return controller.view.getFrame().width
    } catch {
      return 0
    }
  })
  useEffect(() => {
    const initial = controller.view.getFrame().width
    if (initial > 0) setWidth(initial)
    const subscription = controller.addOnSizeChangedListener((size) => setWidth(size.width))
    return () => subscription.remove()
  }, [controller])
  return width
}

/** Mobile Pressable/TouchableOpacity row: a View carrying a tap recognizer. */
function TapBox({
  onPress,
  layout,
  style,
  disabled,
  children,
}: {
  onPress: () => void
  layout?: ViewProps['layout']
  style?: StyleProps
  disabled?: boolean
  children?: ReactNode
}) {
  const latest = useRef({ onPress, disabled })
  latest.current = { onPress, disabled }
  const tap = useMemo(() => {
    const recognizer = new TapGestureRecognizer()
    recognizer.onTap = () => {
      if (latest.current.disabled) return
      latest.current.onPress()
    }
    return recognizer
  }, [])
  return (
    <View isUserInteractionEnabled={!disabled} layout={layout} style={style} gestureRecognizers={[tap]}>
      {children}
    </View>
  )
}

// --- Donut (mobile components/reports/donut.tsx geometry) ---

type DonutSlice = { key: string; amount: number; share: number; color: string }

const DONUT_SIZE = 156
const DONUT_THICKNESS = 20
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

function donutXml(slices: DonutSlice[], selected: string | null): string {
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
    const dim = selected != null && selected !== s.key
    const opacity = dim ? ' opacity="0.3"' : ''
    if (slices.length === 1) {
      arcs.push(`<circle cx="${c}" cy="${c}" r="${r}" stroke="${s.color}" stroke-width="${DONUT_THICKNESS}" fill="none"${opacity}/>`)
    } else if (end > start) {
      arcs.push(`<path d="${arcPath(c, c, r, start, end)}" stroke="${s.color}" stroke-width="${DONUT_THICKNESS}" fill="none"${opacity}/>`)
    }
  }
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${DONUT_SIZE} ${DONUT_SIZE}">` +
    `<circle cx="${c}" cy="${c}" r="${r}" stroke="${palette.donutTrack}" stroke-width="${DONUT_THICKNESS}" fill="none"/>` +
    arcs.join('') +
    `</svg>`
  )
}

function Donut({ slices, selected, centerLabel, centerValue }: { slices: DonutSlice[]; selected: string | null; centerLabel: string; centerValue: string }) {
  return (
    <View layout={{ width: DONUT_SIZE, height: DONUT_SIZE }}>
      <SvgXml xml={donutXml(slices, selected)} layout={{ width: DONUT_SIZE, height: DONUT_SIZE }} />
      <View
        layout={{
          position: 'absolute',
          top: DONUT_THICKNESS,
          left: DONUT_THICKNESS,
          right: DONUT_THICKNESS,
          bottom: DONUT_THICKNESS,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <AppText color={palette.inkSoft} fontSize={12} lineHeight={16} numberOfLines={2} textAlign="center">
          {centerLabel}
        </AppText>
        <AppText color={palette.inkBright} fontWeight="semibold" fontSize={16} lineHeight={24} layout={{ marginTop: 2 }} numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
          {centerValue}
        </AppText>
      </View>
    </View>
  )
}

// --- History chart (mobile components/reports/history-chart.tsx) ---

const PLOT_HEIGHT = 140
const AXIS_WIDTH = 44
const BAR_GAP = 2

/** A round axis maximum at or above `value`: 1, 2, 2.5 or 5 times a power of ten. */
function niceMax(value: number): number {
  if (value <= 0) return 100
  const pow = 10 ** Math.floor(Math.log10(value))
  for (const step of [1, 2, 2.5, 5, 10]) if (step * pow >= value) return step * pow
  return 10 * pow
}

/** Mobile's axis tick format, lowercase k/m exactly as shipped. */
function compact(n: number): string {
  if (n >= 1_000_000) return `${+(n / 1_000_000).toFixed(1)}m`
  if (n >= 1000) return `${+(n / 1000).toFixed(1)}k`
  return String(Math.round(n))
}

function HistoryChart({
  points,
  selectedKey,
  onSelect,
  incomeColor,
  expenseColor,
  hideAmounts,
}: {
  points: ChartPoint[]
  selectedKey: string
  onSelect: (key: string) => void
  incomeColor: string
  expenseColor: string
  hideAmounts: boolean
}) {
  const windowWidth = useWindowWidth()
  const max = niceMax(Math.max(...points.map((p) => Math.max(p.income, p.expenses)), 0))
  const ticks = [0, max / 2, max]
  // Mobile measures the plot width via onLayout; the renderer cannot, so
  // derive it from the root width minus content inset (40) and plate
  // padding (36). Falls back to a typical phone width before measuring.
  const plotWidth = Math.max(0, (windowWidth > 0 ? windowWidth : 360) - 40 - 36 - AXIS_WIDTH)
  const groupWidth = points.length ? plotWidth / points.length : 0
  const barWidth = Math.max(4, Math.min(18, (groupWidth - 12) / 2))
  const y = (v: number) => PLOT_HEIGHT - (v / max) * PLOT_HEIGHT
  const barHeight = (v: number) => Math.max(0, Math.min(PLOT_HEIGHT, (v / max) * PLOT_HEIGHT))

  return (
    <View layout={{ height: PLOT_HEIGHT + 24, width: '100%' }}>
      {ticks.map((t) => (
        <View
          key={t}
          layout={{ position: 'absolute', left: AXIS_WIDTH, right: 0, top: y(t), height: 1 }}
          style={{ background: t === 0 ? palette.hairline : palette.hairlineSoft }}
        />
      ))}
      {!hideAmounts
        ? ticks.map((t) => (
            <AppText
              key={t}
              color={palette.inkFaint}
              fontSize={11}
              lineHeight={16}
              numberOfLines={1}
              textAlign="end"
              layout={{ position: 'absolute', left: 0, width: AXIS_WIDTH - 6, top: y(t) - 8 }}
            >
              {compact(t)}
            </AppText>
          ))
        : null}
      <View layout={{ position: 'absolute', left: AXIS_WIDTH, right: 0, top: 0, bottom: 0, flexDirection: 'row' }}>
        {points.map((p) => {
          const isSelected = p.key === selectedKey
          const opacity = isSelected ? 1 : 0.4
          return (
            <TapBox
              key={p.key}
              onPress={() => {
                if (isSelected) return
                haptic.select()
                onSelect(p.key)
              }}
              layout={{ flex: 1, alignItems: 'center' }}
            >
              <View layout={{ height: PLOT_HEIGHT, width: '100%', flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'center', gap: BAR_GAP }}>
                {/* Rounded tops only, square at the baseline: maskedCorners lists the corners to round. */}
                <View
                  layout={{ width: barWidth, height: barHeight(p.income) }}
                  style={{ background: incomeColor, cornerRadius: 4, maskedCorners: ['topLeft', 'topRight'], opacity }}
                />
                <View
                  layout={{ width: barWidth, height: barHeight(p.expenses) }}
                  style={{ background: expenseColor, cornerRadius: 4, maskedCorners: ['topLeft', 'topRight'], opacity }}
                />
              </View>
              <View layout={{ height: 24, alignItems: 'center', paddingTop: 4 }}>
                <AppText color={isSelected ? palette.inkBright : palette.inkFaint} fontWeight={isSelected ? 'semibold' : 'regular'} fontSize={12} lineHeight={16} numberOfLines={1}>
                  {p.label}
                </AppText>
              </View>
            </TapBox>
          )
        })}
      </View>
    </View>
  )
}

// --- Skeleton (mobile components/reports/skeleton-loader.tsx) ---

const SKELETON_RULE = { height: 1, width: '100%' } as const

function LegendRowSkeleton() {
  return (
    <View layout={{ minHeight: 40, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      <View layout={{ width: 10, height: 10 }} style={{ background: palette.plateHi, cornerRadius: 3 }} />
      <View layout={{ flex: 1 }}>
        <SkeletonLine width="60%" lineHeight={18} barHeight={11} />
        <SkeletonLine width="40%" lineHeight={16} barHeight={10} />
      </View>
      <SkeletonLine width={28} lineHeight={18} barHeight={11} />
    </View>
  )
}

function FigureSkeleton() {
  return (
    <View layout={{ flex: 1 }}>
      <SkeletonLine width={44} lineHeight={16} barHeight={10} />
      <SkeletonLine width={72} lineHeight={20} barHeight={13} layout={{ marginTop: 2 }} />
    </View>
  )
}

function LinkRowSkeleton({ rule }: { rule?: boolean }) {
  return (
    <View>
      <View layout={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 }}>
        <View layout={{ width: 20, height: 20 }} style={{ background: palette.plateHi, cornerRadius: 10 }} />
        <View layout={{ flex: 1 }}>
          <SkeletonLine width="55%" lineHeight={20} barHeight={12} />
          <SkeletonLine width={110} lineHeight={24} barHeight={16} />
          <SkeletonLine width="70%" lineHeight={16} barHeight={10} />
        </View>
        <View layout={{ width: 16, height: 16 }} style={{ background: palette.plateHi, cornerRadius: 4 }} />
      </View>
      {rule ? <View layout={SKELETON_RULE} style={{ background: palette.hairlineSoft }} /> : null}
    </View>
  )
}

function SectionTitleSkeleton({ width }: { width: number }) {
  return <SkeletonLine width={width} lineHeight={24} barHeight={16} layout={{ marginTop: 28, marginBottom: 12 }} />
}

function ReportsSkeleton() {
  return (
    <View>
      <SkeletonPlate layout={{ marginTop: 16 }}>
        <View layout={{ flexDirection: 'row', alignItems: 'center', gap: 16 }}>
          <View
            layout={{ width: DONUT_SIZE, height: DONUT_SIZE, borderWidth: DONUT_THICKNESS }}
            style={{ borderColor: palette.plateHi, cornerRadius: DONUT_SIZE / 2 }}
          />
          <View layout={{ flex: 1 }}>
            {Array.from({ length: 4 }, (_, i) => (
              <LegendRowSkeleton key={i} />
            ))}
          </View>
        </View>
      </SkeletonPlate>

      <SectionTitleSkeleton width={120} />
      <SkeletonPlate>
        <View layout={{ flexDirection: 'row', gap: 16, marginBottom: 12 }}>
          <SkeletonLine width={64} lineHeight={20} barHeight={12} />
          <SkeletonLine width={72} lineHeight={20} barHeight={12} />
        </View>
        <View layout={{ height: 164 }} style={{ background: palette.plateHi, cornerRadius: 8, opacity: 0.6 }} />
        <View layout={SKELETON_RULE} style={{ background: palette.hairlineSoft }} />
        <View layout={{ flexDirection: 'row', justifyContent: 'space-between', paddingTop: 10 }}>
          <FigureSkeleton />
          <FigureSkeleton />
          <FigureSkeleton />
        </View>
      </SkeletonPlate>

      <SectionTitleSkeleton width={110} />
      <SkeletonPlate>
        <LinkRowSkeleton rule />
        <LinkRowSkeleton />
      </SkeletonPlate>
      <SkeletonLine width="75%" lineHeight={16} barHeight={10} layout={{ marginTop: 8 }} />
    </View>
  )
}

// --- Small pieces (mobile geometry) ---

function SectionTitle({ children }: { children: string }) {
  return (
    <AppText color={palette.inkBright} fontWeight="semibold" fontSize={17} lineHeight={24} layout={{ marginBottom: 12, marginTop: 28 }}>
      {children}
    </AppText>
  )
}

function LegendRow({
  color,
  label,
  amount,
  share,
  active,
  onPress,
}: {
  color: string
  label: string
  amount: string
  share: number
  active: boolean
  onPress: () => void
}) {
  return (
    <TapBox onPress={onPress} layout={{ minHeight: 40, flexDirection: 'row', alignItems: 'center', gap: 8 }} style={{ opacity: active ? 1 : 0.45 }}>
      <View layout={{ width: 10, height: 10 }} style={{ background: color, cornerRadius: 3 }} />
      <View layout={{ flex: 1 }}>
        <AppText color={palette.ink} fontWeight="medium" fontSize={13} lineHeight={18} numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
          {label}
        </AppText>
        <AppText color={palette.inkSoft} fontSize={12} lineHeight={16} numberOfLines={1} iosRenderer="core-text">
          {amount}
        </AppText>
      </View>
      <AppText color={palette.ink} fontWeight="semibold" fontSize={13} lineHeight={18} numberOfLines={1} iosRenderer="core-text">
        {`${Math.round(share * 100)}%`}
      </AppText>
    </TapBox>
  )
}

function LegendKey({ color, label }: { color: string; label: string }) {
  return (
    <View layout={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      <View layout={{ width: 10, height: 10 }} style={{ background: color, cornerRadius: 3 }} />
      <AppText color={palette.inkSoft} fontSize={13} lineHeight={20}>
        {label}
      </AppText>
    </View>
  )
}

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <View layout={{ flex: 1 }}>
      <AppText color={palette.inkFaint} fontSize={12} lineHeight={16}>
        {label}
      </AppText>
      <AppText color={palette.ink} fontWeight="semibold" fontSize={14} lineHeight={20} layout={{ marginTop: 2 }} numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
        {value}
      </AppText>
    </View>
  )
}

function LinkRow({
  icon,
  title,
  value,
  detail,
  onPress,
}: {
  icon: string
  title: string
  value: string
  detail: string
  onPress: () => void
}) {
  return (
    <TapBox onPress={onPress} layout={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 }}>
      <SilverIcon name={icon} size={20} color={palette.gold} />
      <View layout={{ flex: 1 }}>
        <AppText color={palette.inkSoft} fontSize={13} lineHeight={20}>
          {title}
        </AppText>
        <AppText color={palette.inkBright} fontWeight="semibold" fontSize={16} lineHeight={24} numberOfLines={1} iosRenderer="core-text">
          {value}
        </AppText>
        <AppText color={palette.inkFaint} fontSize={12} lineHeight={16}>
          {detail}
        </AppText>
      </View>
      <SilverIcon name="chevron-forward" size={16} color={palette.gold} />
    </TapBox>
  )
}

export function ReportsScreen() {
  const nav = useDestinationNav()
  const { formatRM, hideAmounts, setHideAmounts } = useFormatRM()
  const transactionsQuery = useGetTransactions()
  const allocationsQuery = useGetAllAllocations()
  const zakatCatsQuery = useGetZakatCategories()
  const [period, setPeriod] = useState<Period>(() => periodContaining('month', new Date()))
  const [previewSkeleton, setPreviewSkeleton] = useState(false)
  const year = period.start.getFullYear()
  // Zakat categories and the relief summary fail soft to empty (as the
  // previous direct loads did); only a transactions failure is an error.
  const reliefQuery = useGetReliefSummary(year)
  const transactions = transactionsQuery.data ?? []
  // Allocations fail soft: while loading (or on error) the Savings chart
  // falls back to one "Kept as cash" slice until they arrive.
  const allocations = allocationsQuery.data ?? []
  const accountFlows = useMemo(
    () => accountFlowsInPeriod(period, transactions, allocations),
    [period, transactions, allocations],
  )
  const zakatCats = zakatCatsQuery.data ?? []
  const relief = reliefQuery.data ?? []
  const [tab, setTab] = useState<Tab>('expenses')
  const [selectedSlice, setSelectedSlice] = useState<string | null>(null)

  const kindInfo = REPORT_KINDS.find((k) => k.key === period.kind) ?? REPORT_KINDS[2]
  const phrase = periodPhrase(period, new Date())
  const money = (n: number) => formatRM(n, { decimals: true })
  const colors = seriesColors()

  const reload = () => {
    void transactionsQuery.refetch()
    void zakatCatsQuery.refetch()
  }

  const changePeriod = (next: Period) => {
    setPeriod(next)
    setSelectedSlice(null)
  }
  const changeKind = (kind: PeriodKind) => {
    if (kind === period.kind) return
    haptic.select()
    const anchor = new Date(Math.min(period.end.getTime() - 1, Date.now()))
    changePeriod(periodContaining(kind, anchor))
  }
  const stepPeriod = (delta: number) => {
    haptic.select()
    changePeriod(shiftPeriod(period, delta))
  }
  const changeTab = (t: Tab) => {
    if (t === tab) return
    haptic.select()
    setTab(t)
    setSelectedSlice(null)
  }

  const prepared = useMemo(() => prepareTransactions(transactions), [transactions])
  const occurredRange = useMemo(() => {
    let earliest = Infinity
    let latest = -Infinity
    for (const entry of prepared) {
      const t = entry.ms
      if (Number.isNaN(t)) continue
      if (t < earliest) earliest = t
      if (t > latest) latest = t
    }
    return { earliest, latest }
  }, [prepared])
  const report = useMemo(() => buildPeriodReport(transactions, period, prepared), [transactions, period, prepared])
  const bounds = useMemo(() => {
    if (period.kind === 'all') return { canBack: false, canForward: false }
    const end = period.end.getTime()
    return {
      canBack: occurredRange.earliest < period.start.getTime(),
      canForward: end <= Date.now() || end <= occurredRange.latest,
    }
  }, [occurredRange, period])
  const history = useMemo(() => {
    const current = periodContaining(period.kind, new Date())
    let ahead = 0
    for (let p = period; p.start.getTime() < current.start.getTime() && ahead < kindInfo.bars; p = shiftPeriod(p, 1)) ahead++
    const end = ahead < kindInfo.bars ? current : period
    return buildPeriodHistory(transactions, end, kindInfo.bars, prepared).map(chartPoint)
  }, [transactions, period, kindInfo.bars, prepared])
  const untagged = useMemo(() => uncategorisedInPeriod(transactions, period, prepared), [transactions, period, prepared])

  const chart = useMemo(() => {
    const paint = <K extends string>(slices: Slice<K>[], otherKey: K | null) => {
      let next = 0
      return slices.map((s) => ({
        ...s,
        color: s.key === otherKey ? palette.inkFaint : colors[next++ % colors.length],
      }))
    }
    if (tab === 'expenses') {
      return {
        slices: paint(foldSlices(report.expenses.slices, MAX_SLICES, 'other' as ExpenseSliceKey), 'other'),
        labels: EXPENSE_LABELS,
        total: report.expenses.total,
        totalLabel: 'Total expenses',
        empty: `No expenses recorded ${phrase}.`,
        splitByAccounts: false,
      }
    }
    if (tab === 'income') {
      return {
        slices: paint(foldSlices(report.income.slices, MAX_SLICES, 'other' as IncomeSliceKey), 'other'),
        labels: INCOME_LABELS,
        total: report.income.total,
        totalLabel: 'Total income',
        empty: `No income recorded ${phrase}.`,
        splitByAccounts: false,
      }
    }
    const { income, expenses, invested, kept } = report.savings
    const base = [
      { key: 'spent', amount: Math.min(expenses, income), color: palette.gold },
      { key: 'invested', amount: Math.min(invested, Math.max(0, income - expenses)), color: palette.verdigris },
    ].filter((p) => p.amount > 0)
    const accountColors = savingsAccountColors()
    const accountSlices = splitKeptByAccountFlow(kept, accountFlows, Math.max(0, MAX_SAVINGS_SLICES - base.length))
    const accountColor = (i: number, key: string) =>
      key === 'other-accounts' ? palette.inkFaint : accountColors[i % accountColors.length]
    const parts = [
      ...base,
      ...(accountSlices.length > 0
        ? accountSlices.map((s, i) => ({ key: s.key, amount: s.amount, color: accountColor(i, s.key) }))
        : [{ key: 'kept', amount: Math.max(0, kept), color: palette.verdigrisLt }]),
    ].filter((p) => p.amount > 0)
    const labels: Record<string, string> = { spent: 'Spent', invested: 'Invested', kept: 'Kept as cash' }
    for (const s of accountSlices) labels[s.key] = s.name
    return {
      slices: parts.map((p) => ({ ...p, share: income > 0 ? p.amount / income : 0 })),
      labels,
      total: report.savings.net,
      totalLabel: report.savings.net < 0 ? 'Overspent' : 'Saved',
      empty: `No income recorded ${phrase}, so there is nothing to split.`,
      splitByAccounts: accountSlices.length > 0,
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, report, phrase, accountFlows])

  const selected = chart.slices.find((s) => s.key === selectedSlice) ?? null
  const centerLabel = selected ? chart.labels[selected.key] : chart.totalLabel
  const centerValue = selected ? money(selected.amount) : money(Math.abs(chart.total))
  const loadError = transactionsQuery.isError
    ? transactionsQuery.error instanceof Error
      ? transactionsQuery.error.message
      : String(transactionsQuery.error)
    : null
  const loading = !loadError && (transactionsQuery.isLoading || zakatCatsQuery.isLoading || previewSkeleton)
  const hasAny = transactions.length > 0
  const net = report.savings.net
  // Sign-less while hidden (mobile renders "-RM****" for a negative net).
  const netLabel = hideAmounts ? formatRM(0, { decimals: true }) : `${net < 0 ? '-' : ''}${money(Math.abs(net))}`

  const paid = useMemo(() => zakatPaidInYear(transactions, year, prepared), [transactions, year, prepared])
  const dueNow = zakatCats.reduce((sum, c) => (c.haul_status === 'DUE' || c.haul_status === 'OVERDUE' ? sum + c.zakat_due : sum), 0)
  const claimed = relief.reduce((s, r) => s + r.claimed, 0)
  const cap = relief.reduce((s, r) => s + r.cap, 0)
  const used = relief.filter((r) => r.claimed > 0).length

  const near = periodNearName(period, new Date())
  const stepButton = (icon: string, delta: number, enabled: boolean) => (
    <TapBox
      onPress={() => stepPeriod(delta)}
      disabled={!enabled}
      layout={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}
      style={{ opacity: enabled ? 1 : 0.3 }}
    >
      <SilverIcon name={icon} size={20} color={palette.ink} />
    </TapBox>
  )

  return (
    <ScreenFrame
      title="Reports"
      devSkeleton={{ active: previewSkeleton, onToggle: () => setPreviewSkeleton((v) => !v) }}
      right={
        <IconButton
          icon={hideAmounts ? 'eye-off-outline' : 'eye-outline'}
          label={hideAmounts ? 'Show amounts' : 'Hide amounts'}
          onPress={() => setHideAmounts(!hideAmounts)}
        />
      }
    >
      <ScrollView layout={{ flex: 1 }} showsVerticalScrollIndicator={false} contentInsetAdjustmentBehavior="never">
        <ScrollViewContent layout={{ paddingHorizontal: CONTENT_INSET, paddingTop: 8, paddingBottom: DOCK_CLEARANCE }}>
          {!loading && !loadError && !hasAny ? (
            <Plate>
              <AppText color={palette.inkSoft} fontSize={14} lineHeight={20}>
                Reports are built from your transactions. Record some income and expenses in Activity and they will show up here by day, week and month.
              </AppText>
              <View layout={{ marginTop: 12 }}>
                <SilverButton label="Go to Activity" variant="secondary" onPress={() => nav.open('activity')} />
              </View>
            </Plate>
          ) : (
            <>
              {/* Period pill + stepper */}
              <View>
                <View
                  layout={{ flexDirection: 'row', padding: 4, borderWidth: 1 }}
                  style={{ borderColor: palette.hairlineSoft, background: palette.plate, cornerRadius: 999 }}
                >
                  {REPORT_KINDS.map(({ key, label }) => {
                    const isSelected = key === period.kind
                    return (
                      <TapBox
                        key={key}
                        onPress={() => changeKind(key)}
                        layout={{ minHeight: 40, flex: 1, alignItems: 'center', justifyContent: 'center' }}
                        style={{ background: isSelected ? palette.verdigrisDeep : 'transparent', cornerRadius: 999 }}
                      >
                        <AppText color={isSelected ? palette.inkBright : palette.inkSoft} fontWeight={isSelected ? 'semibold' : 'regular'} fontSize={14} lineHeight={20}>
                          {label}
                        </AppText>
                      </TapBox>
                    )
                  })}
                </View>
                <View layout={{ flexDirection: 'row', alignItems: 'center', marginTop: 12 }}>
                  {stepButton('chevron-back', -1, bounds.canBack)}
                  <View layout={{ flex: 1, alignItems: 'center' }}>
                    <AppText color={palette.inkBright} fontWeight="semibold" fontSize={17} lineHeight={24} numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
                      {periodLabel(period)}
                    </AppText>
                    {near ? (
                      <AppText color={palette.inkSoft} fontSize={12} lineHeight={16}>
                        {near}
                      </AppText>
                    ) : null}
                  </View>
                  {stepButton('chevron-forward', 1, bounds.canForward)}
                </View>
              </View>

              {/* Segmented tabs */}
              <View layout={{ marginTop: 16 }}>
                <View layout={{ flexDirection: 'row' }}>
                  {TABS.map((t) => {
                    const isSelected = t.id === tab
                    return (
                      <TapBox key={t.id} onPress={() => changeTab(t.id)} layout={{ flex: 1, minHeight: 48 }}>
                        <View layout={{ flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
                          <SilverIcon name={t.icon} size={18} color={isSelected ? palette.verdigrisLt : palette.inkSoft} />
                          <AppText color={isSelected ? palette.inkBright : palette.inkSoft} fontWeight={isSelected ? 'semibold' : 'regular'} fontSize={15} lineHeight={20} numberOfLines={1}>
                            {t.label}
                          </AppText>
                        </View>
                        <View layout={{ height: 2, width: '100%', marginBottom: -1 }} style={{ background: isSelected ? palette.verdigrisLt : 'transparent' }} />
                      </TapBox>
                    )
                  })}
                </View>
                <View layout={{ height: 1, width: '100%' }} style={{ background: palette.hairlineSoft }} />
              </View>

              {loading ? (
                <ReportsSkeleton />
              ) : loadError ? (
                <View layout={{ marginTop: 16 }}>
                  <ErrorState message={`Couldn't load your reports. ${loadError}`} onRetry={reload} />
                </View>
              ) : (
                <>
                  <Plate layout={{ marginTop: 16 }}>
                    <View layout={{ flexDirection: 'row', alignItems: 'center', gap: 16 }}>
                      <Donut slices={chart.slices} selected={selectedSlice} centerLabel={centerLabel} centerValue={centerValue} />
                      <View layout={{ flex: 1 }}>
                        {chart.slices.length === 0 ? (
                          <AppText color={palette.inkSoft} fontSize={14} lineHeight={20}>
                            {chart.empty}
                          </AppText>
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

                    {tab === 'savings' && report.savings.income > 0 ? (
                      <AppText color={palette.inkSoft} fontSize={13} lineHeight={20} layout={{ marginTop: 16 }}>
                        {net < 0
                          ? `You spent ${money(-net)} more than you earned ${phrase}.`
                          : `You kept ${Math.round((net / report.savings.income) * 100)}% of your income ${phrase}.`}
                      </AppText>
                    ) : null}
                    {tab === 'savings' && accountFlows.length > 0 ? (
                      <View>
                        {chart.splitByAccounts ? (
                          <AppText color={palette.inkFaint} fontSize={12} lineHeight={18} layout={{ marginTop: 4 }}>
                            {`Kept amount split by each account's net cash flow ${phrase}.`}
                          </AppText>
                        ) : null}
                        <View layout={{ height: 1, width: '100%', marginTop: 12 }} style={{ background: palette.hairlineSoft }} />
                        <AppText color={palette.inkSoft} fontWeight="semibold" fontSize={12} lineHeight={18} layout={{ marginTop: 10, marginBottom: 4 }}>
                          Account cash flow
                        </AppText>
                        {accountFlows.map((a) => {
                          const sliceColor = chart.slices.find((s) => s.key === `account:${a.name}`)?.color
                          const color = sliceColor ?? (a.flow < 0 ? palette.ember : palette.inkFaint)
                          return (
                            <View key={a.name} layout={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 24 }}>
                              <View layout={{ width: 8, height: 8 }} style={{ background: color, cornerRadius: 2 }} />
                              <AppText color={palette.inkSoft} fontSize={12} lineHeight={18} layout={{ flex: 1 }} numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
                                {a.name}
                              </AppText>
                              <AppText color={a.flow < 0 ? palette.ember : palette.ink} fontSize={12} lineHeight={18} numberOfLines={1} iosRenderer="core-text">
                                {`${a.flow < 0 ? '-' : ''}${money(Math.abs(a.flow))}`}
                              </AppText>
                            </View>
                          )
                        })}
                      </View>
                    ) : null}
                    {tab === 'expenses' && untagged > 0 ? (
                      <TapBox onPress={() => nav.open('activity')} layout={{ marginTop: 16, minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                        <SilverIcon name="pricetag-outline" size={16} color={palette.gold} />
                        <AppText color={palette.inkSoft} fontSize={13} lineHeight={20} layout={{ flex: 1 }}>
                          {`${untagged} ${untagged === 1 ? 'expense has' : 'expenses have'} no category and count as Others. Tap one in Activity to give it a category.`}
                        </AppText>
                        <SilverIcon name="chevron-forward" size={16} color={palette.gold} />
                      </TapBox>
                    ) : null}
                  </Plate>

                  <SectionTitle>{kindInfo.history}</SectionTitle>
                  <Plate>
                    <View layout={{ flexDirection: 'row', gap: 16, marginBottom: 12 }}>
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
                    <View layout={{ height: 1, width: '100%', marginTop: 12 }} style={{ background: palette.hairlineSoft }} />
                    <View layout={{ flexDirection: 'row', justifyContent: 'space-between', paddingTop: 10 }}>
                      <Figure label="Income" value={money(report.savings.income)} />
                      <Figure label="Expenses" value={money(report.savings.expenses)} />
                      <Figure label="Net" value={netLabel} />
                    </View>
                  </Plate>

                  <SectionTitle>Zakat and tax</SectionTitle>
                  <Plate>
                    <LinkRow
                      icon="moon-outline"
                      title={`Zakat paid in ${year}`}
                      value={money(paid)}
                      detail={dueNow > 0 ? `${money(dueNow)} due now` : 'Nothing due right now'}
                      onPress={() => nav.open('zakat')}
                    />
                    <View layout={{ height: 1, width: '100%' }} style={{ background: palette.hairlineSoft }} />
                    <LinkRow
                      icon="receipt-outline"
                      title={`Tax relief claimed, YA${year}`}
                      value={money(claimed)}
                      detail={cap > 0 ? `of ${formatRM(cap, { alwaysShow: true })} across ${used} of ${relief.length} categories` : 'No relief tagged yet'}
                      onPress={() => nav.open('tax')}
                    />
                  </Plate>
                  <AppText color={palette.inkFaint} fontSize={12} lineHeight={16} layout={{ marginTop: 8 }}>
                    Zakat paid counts transactions recorded as Zakat Payment.
                  </AppText>
                </>
              )}
            </>
          )}
        </ScrollViewContent>
      </ScrollView>
    </ScreenFrame>
  )
}
