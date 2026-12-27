import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { List, ListDataSource, ScrollView, ScrollViewContent, TapGestureRecognizer, View, type ListRenderers } from 'nitro-ui-renderer'
import { AppText } from '../components/silver/app-text'
import { HeroCard } from '../components/silver/hero-card'
import { VerdictFigure } from '../components/silver/verdict-figure'
import { Plate } from '../components/silver/plate'
import { ScreenFrame, DOCK_CLEARANCE } from '../components/silver/screen-frame'
import { IconButton } from '../components/silver/icon-button'
import { PageAddButton } from '../components/silver/page-add'
import { SilverButton } from '../components/silver/silver-button'
import { SilverIcon } from '../components/silver/silver-icon'
import { Sheet } from '../components/silver/sheet'
import { SheetHost } from '../components/silver/sheet-host'
import { SkeletonLine } from '../components/silver/skeleton'
import { EmptyState, ErrorState, LoadingRows } from '../components/silver/screen-state'
import { QuickAddSheet } from '../components/silver/quick-add'
import { TransactionSheet } from '../components/transactions/transaction-sheet'
import { RepeatSheet } from '../components/transactions/repeat-sheet'
import { ConfirmDeleteModal } from '../components/modal/confirm-delete-modal'
import { ErrorModal } from '../components/modal/error-modal'
import { useErrorModal } from '../components/modal/useErrorModal'
import { haptic } from '../constants/motion'
import { CONTENT_INSET, palette } from '../constants/palette'
import {
  inPeriodMs,
  monthHeading,
  PERIOD_KINDS,
  periodContaining,
  periodLabel,
  periodNearName,
  shiftPeriod,
  stepBoundsMs,
  type Period,
  type PeriodKind,
} from '../components/transactions/period'
import {
  categoryLabel,
  INCOME_CATEGORY_ICONS,
  SPENDING_CATEGORY_ICONS,
  TRANSACTION_TYPE_LABELS,
} from '../components/transactions/category'
import { INFLOW_TRANSACTION_TYPES, type TransactionInterface } from '../interface/transaction'
import {
  useAcknowledgeTransaction,
  useDeleteTransaction,
  useGetTransactions,
} from '../services/transaction'
import { useLinkableAccounts } from '../services/transaction-capture'
import {
  useDueRepeats,
  useRecordRepeat,
  useRepeats,
  useSkipRepeat,
  useStopRepeat,
} from '../services/recurring'
import { useQueryClient } from '@tanstack/react-query'
import { FREQUENCY_WORDS, formatDue, missedCount, type Repeat } from '../local/recurring-service'
import { useFormatRM } from '../hooks/use-format-rm'
import { useAnimatedNumber } from '../hooks/use-animated-number'
import { useWindowWidth } from '../hooks/use-window-width'
import {
  captureHealth,
  captureMode,
  listenerLog,
  markListenerGapSeen,
  openAppSettings,
  openNotificationAccessSettings,
  reconnectListener,
  type CaptureHealth,
  type ListenerLog,
} from '../transaction-capture'
import { addAppStateListener } from '../platform/app-state'

// Pixel-exact port of mobile/components/transactions/index.tsx (+ flow-summary.tsx,
// repeats.tsx, period.ts, skeleton-loader.tsx), restructured for nitro-ui-renderer:
//
// - ScreenFrame (title + right controls, no hero) as mobile uses it; the dev-only
//   DevTools wrench + sheet are centralised in ScreenFrame (mobile's per-screen
//   DevTools slot), including the perf seed/wipe rows.
// - PeriodBar pinned above the scrolling List (mobile pins it above its ScrollView),
//   with the same Week/Month/Year/All pill + stepper bounds. Mobile's period tabs are
//   min-h-40; kept at minHeight 44 here (touch-target floor) — deliberate divergence.
// - The List (native recycled cells) replaces mobile's ScrollView so pull-to-refresh
//   and large "All" lists keep working; cell types mirror mobile's flat body:
//   FlowSummary hero, DueRepeats, ListSwitch, then per-day/per-month Plate groups
//   (one List cell per group, rendering the real Plate). Sticky group headings have
//   no List equivalent, so headings scroll with the list (their opaque STICKY_BG
//   fill is kept). Entrance/layout animations (FadeIn/LinearTransition) are dropped:
//   the renderer has no reanimated equivalent in these cells.
// - Repeating tab: DueRepeats section + RepeatList (bare) as mobile, with
//   RepeatSheet (the repeat editor) for editing an active repeat.
// - Capture entry aligns to mobile: no attention banner. The header flash button
//   (with alert dot on capture issue) opens the setup sheet; the "Auto" marker sits
//   in the row subtitle; possible duplicates carry mobile's chip, whose tap opens the
//   review sheet (Keep/Delete — mobile's Alert actions); needs-account captures are
//   reached by tapping the row into the edit sheet, exactly as mobile presents them.
// - Amounts: colors exactly as mobile (income verdigrisLt, everything else ink —
//   expense is ink, NOT ember; masked amounts inkSoft). When amounts are hidden the
//   mask is sign-less ("RM****") — a kept nitro behaviour; mobile keeps the sign.
//   Tabular-nums fontVariant has no renderer equivalent and is dropped.
// - Kept nitro behaviours exceeding mobile: pull-to-refresh, "Show more" paging,
//   ErrorState retry on initial load failure. All money labels are precomputed in
//   the component through useFormatRM (hook semantics) and passed to the module-scope
//   cell renderers as strings, so masking never needs a refetch.

/** Rows rendered before "Show more" (mobile PAGE_SIZE). */
const PAGE_SIZE = 60
/** Opaque stand-in for the screen's top gradient (mobile STICKY_BG). */
const STICKY_BG = '#072024'
const MASKED_AMOUNT = 'RM****'

/** + for money in, - for money out, 0 for a transfer between the user's own lines. */
function signedAmount(t: TransactionInterface): number {
  if (t.type === 'transfer') return 0
  return INFLOW_TRANSACTION_TYPES.includes(t.type) ? t.amount : -t.amount
}

// Cached date formatters: constructing an Intl formatter per row is costly, so
// the ledger's dates are parsed and formatted once per ledger change instead.
const WEEK_DAY_FORMAT = new Intl.DateTimeFormat('en-MY', { weekday: 'short', day: 'numeric', month: 'short' })
const WEEK_DAY_SHORT_FORMAT = new Intl.DateTimeFormat('en-MY', { weekday: 'short', day: 'numeric' })

/** A transaction with its date parsing/formatting precomputed (keyed by the ledger). */
type NormalizedTxn = {
  txn: TransactionInterface
  ms: number
  valid: boolean
  dayKey: string
  monthKey: string
  monthLabel: string
  dateLabel: string
  shortDateLabel: string
}

function normalizeTxn(txn: TransactionInterface): NormalizedTxn {
  const d = new Date(txn.occurred_at)
  const ms = d.getTime()
  const valid = !Number.isNaN(ms)
  if (!valid) {
    return { txn, ms, valid, dayKey: 'unknown', monthKey: 'unknown', monthLabel: 'No date', dateLabel: 'No date', shortDateLabel: '' }
  }
  return {
    txn,
    ms,
    valid,
    dayKey: d.toDateString(),
    monthKey: `${d.getFullYear()}-${d.getMonth()}`,
    monthLabel: monthHeading(d),
    dateLabel: WEEK_DAY_FORMAT.format(d),
    shortDateLabel: WEEK_DAY_SHORT_FORMAT.format(d),
  }
}

function flowOf(list: { txn: TransactionInterface }[]) {
  let totalIn = 0
  let totalOut = 0
  for (const { txn: t } of list) {
    const s = signedAmount(t)
    if (s > 0) totalIn += s
    else totalOut -= s
  }
  return { totalIn, totalOut }
}

/** "this month", "last week", "in March 2025", "in 2024". */
function emptyPhrase(p: Period): string {
  const near = periodNearName(p, new Date())
  if (near) return near.toLowerCase()
  return p.kind === 'week' ? `in the week of ${periodLabel(p)}` : `in ${periodLabel(p)}`
}

function rowIcon(type: TransactionInterface['type'], category: TransactionInterface['category']) {
  if (type === 'transfer') return 'swap-horizontal-outline' as const
  if (type === 'income') {
    return (category && INCOME_CATEGORY_ICONS[category as keyof typeof INCOME_CATEGORY_ICONS]) || 'arrow-down-outline'
  }
  return (category && SPENDING_CATEGORY_ICONS[category as keyof typeof SPENDING_CATEGORY_ICONS]) || 'arrow-up-outline'
}

/** "Salary", and below it what it is and where it goes: "Income · Maybank Savings" (mobile useDescribe). */
function describeRepeat(r: Repeat, names: Map<number, string>) {
  const name = (id: number | null) => (id != null ? (names.get(id) ?? 'No account') : 'No account')
  const kind = r.category ? categoryLabel(r.type, r.category) : TRANSACTION_TYPE_LABELS[r.type]
  const where = r.type === 'transfer' ? `${name(r.allocation_id)} → ${name(r.to_allocation_id)}` : name(r.allocation_id)
  return {
    title: r.description || TRANSACTION_TYPE_LABELS[r.type],
    detail: r.type === 'transfer' ? where : `${kind} · ${where}`,
    sign: r.type === 'transfer' ? '' : INFLOW_TRANSACTION_TYPES.includes(r.type) ? '+' : '−',
  }
}

// ---------------------------------------------------------------------------
// List cell payloads (all labels precomputed in the component via useFormatRM)
// ---------------------------------------------------------------------------

type HeroData = { netAmount: string; netFlow: number; totalIn: number; totalOut: number }

type DueRowData = {
  id: number
  title: string
  detailLine: string
  amountLabel: string
  busy: boolean
  skipLabel: string
  skipAllLabel: string | null
}
type DueData = { rows: DueRowData[] }

type ListKind = 'all' | 'repeating'
type SwitchData = { selected: ListKind; allCount: number; repeatingCount: number }

type HeadingData = { label: string; netLabel: string | null; strong: boolean; first: boolean }

type TxnRowData = {
  id: number
  title: string
  subtitle: string | null
  note: string | null
  icon: string
  iconColor: string
  amountLabel: string
  amountColor: string
  duplicate: boolean
}
type GroupData = { rows: TxnRowData[] }

type RepeatRowData = { id: number; titleLine: string; subtitleLine: string; asking: boolean }
type RepeatPlateData = { rows: RepeatRowData[]; emptyText: string | null }

type EmptyPlateData = { text: string }
type MoreData = { label: string }

type Cells = {
  hero: HeroData
  due: DueData
  switchTab: SwitchData
  heading: HeadingData
  group: GroupData
  repeatPlate: RepeatPlateData
  emptyPlate: EmptyPlateData
  more: MoreData
}

type CellEntry =
  | { type: 'hero'; key: string; data: HeroData }
  | { type: 'due'; key: string; data: DueData }
  | { type: 'switchTab'; key: string; data: SwitchData }
  | { type: 'heading'; key: string; data: HeadingData; height: number }
  | { type: 'group'; key: string; data: GroupData }
  | { type: 'repeatPlate'; key: string; data: RepeatPlateData }
  | { type: 'emptyPlate'; key: string; data: EmptyPlateData }
  | { type: 'more'; key: string; data: MoreData }

// Latest callbacks for the module-scope renderers (the CommitmentsScreen pattern):
// re-pointed by TransactionsScreen each render, since recycled cells rebind by id.
let onTxnTap: ((id: number) => void) | null = null
let onDuplicateTap: ((id: number) => void) | null = null
let onSwitchTap: ((kind: ListKind) => void) | null = null
let onDueTap: ((action: 'record' | 'skip' | 'skipAll', id: number) => void) | null = null
let onStopTap: ((id: number) => void) | null = null
let onEditRepeatTap: ((id: number) => void) | null = null
let onShowMoreTap: (() => void) | null = null
let onAddTap: (() => void) | null = null

function tapFor(fn: () => void) {
  const tap = new TapGestureRecognizer()
  tap.onTap = fn
  return tap
}

// Cached recognizers for list rows: creating a native recognizer per row per
// bind is measurable bind cost, so rows reuse one recognizer per id+slot
// (ids are unique in the list, so no recognizer ever serves two live views).
const tapCache = new Map<string, { tap: TapGestureRecognizer; fn: () => void }>()
function tapCached(key: string, fn: () => void) {
  let entry = tapCache.get(key)
  if (!entry) {
    const tap = new TapGestureRecognizer()
    entry = { tap, fn }
    tap.onTap = () => entry!.fn()
    tapCache.set(key, entry)
  }
  entry.fn = fn
  return entry.tap
}

// Module-scope so the emptyPlate cell's bind creates no recognizers at all
// (its first bind tripped the renderer's dev perf warning at 24.6ms).
const emptyPlateTap = tapFor(() => {
  haptic.select()
  onAddTap?.()
})

/** What the period came to: the net figure, how in and out split, and both totals (mobile FlowSummary). Figures tween on period switch (mobile rolls the verdict digits; the flow totals tween too here). */
function FlowSummary({ data }: { data: HeroData }) {
  const { formatRM, hideAmounts } = useFormatRM()
  const total = data.totalIn + data.totalOut
  const empty = total === 0
  // Each side keeps a sliver so a tiny amount is still visible against a large one.
  const inShare = empty ? 0.5 : Math.min(0.97, Math.max(0.03, data.totalIn / total))
  // Mirrors the netAmount derivation in the screen component (sign after RM).
  const formatNet = (n: number) =>
    hideAmounts
      ? formatRM(Math.abs(n), { decimals: true })
      : `RM${n < 0 ? '-' : ''}${formatRM(Math.abs(n), { decimals: true }).replace(/^RM\s?/, '')}`

  return (
    <HeroCard>
      <AppText fontWeight="medium" fontSize={14} lineHeight={20} color={palette.ink}>
        Net flow
      </AppText>
      <View layout={{ marginTop: 4 }}>
        <VerdictFigure amount={data.netAmount} animatedValue={data.netFlow} animatedFormat={formatNet} />
      </View>

      <View
        layout={{ marginTop: 20, flexDirection: 'row', height: 6, gap: 2, overflow: 'hidden' }}
        style={{ cornerRadius: 3, opacity: empty ? 0.4 : 1 }}
      >
        <View layout={{ flex: inShare }} style={{ background: palette.verdigrisLt }} />
        <View layout={{ flex: 1 - inShare }} style={{ background: palette.trackOff }} />
      </View>

      <View layout={{ marginTop: 16, flexDirection: 'row' }}>
        <FlowTotal label="Came in" value={data.totalIn} swatch={palette.verdigrisLt} />
        <View layout={{ marginHorizontal: 16, width: 1 }} style={{ background: palette.hairlineSoft }} />
        <FlowTotal label="Went out" value={data.totalOut} swatch={palette.trackOff} />
      </View>
    </HeroCard>
  )
}

/** Per-glyph advances (em) of bundled PlusJakartaSans SemiBold (AppText's semibold face), for the FlowTotal shrink estimate. Digits are proportional, not tabular ('1' 0.392em, '0' 0.716em). */
const FLOW_ADVANCE_EM: Record<string, number> = {
  '0': 0.716,
  '1': 0.392,
  '2': 0.598,
  '3': 0.611,
  '4': 0.646,
  '5': 0.615,
  '6': 0.601,
  '7': 0.554,
  '8': 0.631,
  '9': 0.601,
  ',': 0.328,
  '.': 0.347,
  R: 0.654,
  M: 0.874,
  '-': 0.566,
  '+': 0.642,
}

function flowCharWidthEm(c: string): number {
  return FLOW_ADVANCE_EM[c] ?? 0.62
}

/** Scale an 18px flow total down to its half of the hero (0.94 safety, like VerdictFigure). */
function flowAmountFontSize(amount: string, available: number): number {
  const base = 18
  let width = 0
  for (const c of amount) width += flowCharWidthEm(c) * base
  if (available <= 0 || width <= available * 0.94) return base
  return Math.max(base * ((available * 0.94) / width), 9)
}

function FlowTotal({ label, value, swatch }: { label: string; value: number; swatch: string }) {
  const windowW = useWindowWidth()
  const { formatRM, hideAmounts } = useFormatRM()
  const finalLabel = formatRM(value, { decimals: true })
  const shown = useAnimatedNumber(value, (n) => formatRM(n, { decimals: true }), !hideAmounts)
  // Half the hero content box: screen insets + HeroCard padding, less the 1px
  // divider and its 16px margins (33). Mobile shrinks this amount with
  // adjustsFontSizeToFit; the renderer has no equivalent, so estimate instead
  // against the same hero geometry VerdictFigure's shrink assumes — at 18px
  // unscaled, RM10,003,257,066.00 ellipsizes inside its half.
  const halfW = windowW > 0 ? (windowW - CONTENT_INSET * 2 - 44 - 33) / 2 : 0
  const fontSize = flowAmountFontSize(finalLabel, halfW)
  return (
    <View layout={{ flex: 1 }}>
      <View layout={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <View layout={{ width: 8, height: 8 }} style={{ background: swatch, cornerRadius: 4 }} />
        <AppText fontWeight="regular" fontSize={13} lineHeight={18} color={palette.inkSoft}>
          {label}
        </AppText>
      </View>
      <AppText fontWeight="semibold" fontSize={fontSize} lineHeight={Math.round(fontSize * (24 / 18))} color={palette.inkBright} layout={{ marginTop: 4 }} numberOfLines={1}>
        {shown}
      </AppText>
    </View>
  )
}

const renderers: ListRenderers<Cells> = {
  hero: ({ item }) => (
    <View layout={{ marginTop: 8 }}>
      <FlowSummary data={item.data} />
    </View>
  ),

  due: ({ item }) => (
    <View layout={{ marginTop: 28 }}>
      <View layout={{ marginBottom: 8, flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' }}>
        <AppText fontWeight="semibold" fontSize={17} lineHeight={24} color={palette.inkBright}>
          Due
        </AppText>
        <AppText fontWeight="regular" fontSize={13} lineHeight={20} color={palette.inkSoft}>
          Repeats waiting for you
        </AppText>
      </View>
      <Plate>
        {item.data.rows.map((r, i) => (
          <View key={r.id}>
            {i > 0 ? <View layout={{ height: 1 }} style={{ background: palette.hairlineSoft }} /> : null}
            <View layout={{ paddingVertical: 10 }}>
              <View layout={{ flexDirection: 'row', alignItems: 'flex-start' }}>
                <View layout={{ flex: 1, paddingRight: 16 }}>
                  <AppText fontWeight="semibold" fontSize={15} lineHeight={20} color={palette.ink} numberOfLines={1}>
                    {r.title}
                  </AppText>
                  <AppText fontWeight="regular" fontSize={13} lineHeight={20} color={palette.inkSoft} layout={{ marginTop: 2 }} numberOfLines={1}>
                    {r.detailLine}
                  </AppText>
                </View>
                <AppText fontWeight="semibold" fontSize={15} lineHeight={20} color={palette.ink} numberOfLines={1}>
                  {r.amountLabel}
                </AppText>
              </View>
              {r.busy ? (
                // No ActivityIndicator in the renderer; mobile's spinner becomes an ellipsis.
                <View layout={{ marginTop: 8, minHeight: 44, justifyContent: 'center', paddingHorizontal: 8 }}>
                  <AppText fontWeight="semibold" fontSize={14} lineHeight={20} color={palette.inkSoft}>
                    …
                  </AppText>
                </View>
              ) : (
                <View layout={{ marginTop: 8, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <View
                    layout={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 16 }}
                    style={{ background: palette.verdigris, cornerRadius: 999 }}
                    gestureRecognizers={[tapCached(`due-record-${r.id}`, () => onDueTap?.('record', r.id))]}
                  >
                    <AppText fontWeight="semibold" fontSize={14} lineHeight={20} color={palette.inkBright}>
                      Record
                    </AppText>
                  </View>
                  <View
                    layout={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 12 }}
                    gestureRecognizers={[tapCached(`due-skip-${r.id}`, () => onDueTap?.('skip', r.id))]}
                  >
                    <AppText fontWeight="semibold" fontSize={14} lineHeight={20} color={palette.inkSoft}>
                      {r.skipLabel}
                    </AppText>
                  </View>
                  {r.skipAllLabel != null ? (
                    <View
                      layout={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 8 }}
                      gestureRecognizers={[tapCached(`due-skipAll-${r.id}`, () => onDueTap?.('skipAll', r.id))]}
                    >
                      <AppText fontWeight="semibold" fontSize={14} lineHeight={20} color={palette.inkSoft}>
                        {r.skipAllLabel}
                      </AppText>
                    </View>
                  ) : null}
                </View>
              )}
            </View>
          </View>
        ))}
      </Plate>
    </View>
  ),

  switchTab: ({ item }) => {
    const d = item.data
    const tabs: { key: ListKind; label: string; count: number }[] = [
      { key: 'all', label: 'Transactions', count: d.allCount },
      { key: 'repeating', label: 'Repeating', count: d.repeatingCount },
    ]
    return (
      <View layout={{ marginTop: 28, marginBottom: 8 }}>
        <View layout={{ flexDirection: 'row', gap: 28 }}>
          {tabs.map(({ key, label, count }) => {
            const selected = key === d.selected
            return (
              <View
                key={key}
                layout={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8 }}
                gestureRecognizers={[tapCached(`switch-${key}`, () => onSwitchTap?.(key))]}
              >
                <AppText
                  fontWeight={selected ? 'semibold' : 'regular'}
                  fontSize={15}
                  lineHeight={20}
                  color={selected ? palette.inkBright : palette.inkSoft}
                  numberOfLines={1}
                >
                  {label}
                </AppText>
                <View
                  layout={{ minWidth: 22, paddingHorizontal: 6, alignItems: 'center' }}
                  style={{ background: selected ? palette.verdigrisDeep : palette.plate, cornerRadius: 999 }}
                >
                  <AppText fontWeight={selected ? 'semibold' : 'regular'} fontSize={12} lineHeight={20} color={selected ? palette.inkBright : palette.inkSoft}>
                    {String(count)}
                  </AppText>
                </View>
                {selected ? <View layout={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 2 }} style={{ background: palette.verdigrisLt }} /> : null}
              </View>
            )
          })}
        </View>
        <View layout={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 1 }} style={{ background: palette.hairlineSoft }} />
      </View>
    )
  },

  heading: ({ item }) => {
    const d = item.data
    return (
      <View
        layout={{
          flexDirection: 'row',
          alignItems: 'baseline',
          justifyContent: 'space-between',
          gap: 12,
          paddingHorizontal: 4,
          paddingBottom: 10,
          paddingTop: d.first ? 4 : 24,
        }}
        style={{ background: STICKY_BG }}
      >
        {/* The label flexes (and ellipsizes) so a huge group net keeps its full
            width — the txn-row pattern — instead of both texts overflowing. */}
        <AppText fontWeight="semibold" fontSize={d.strong ? 15 : 13} lineHeight={20} color={d.strong ? palette.inkBright : palette.inkSoft} layout={{ flex: 1 }} numberOfLines={1}>
          {d.label}
        </AppText>
        {d.netLabel != null ? (
          <AppText fontWeight="medium" fontSize={13} lineHeight={20} color={palette.inkSoft} numberOfLines={1}>
            {d.netLabel}
          </AppText>
        ) : null}
      </View>
    )
  },

  group: ({ item }) => (
    // One plate per day/month: the list reads as short groups, not one long slab.
    <Plate padded={false} radius={16}>
      {item.data.rows.map((r, i) => (
        <View key={r.id}>
          {i > 0 ? <View layout={{ height: 1 }} style={{ background: palette.hairlineSoft }} /> : null}
          <View layout={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 16, paddingVertical: 14, minHeight: 68 }}>
            <View
              layout={{ width: 36, height: 36, alignItems: 'center', justifyContent: 'center' }}
              style={{ background: palette.plateHi, cornerRadius: 18 }}
              gestureRecognizers={[tapCached(`txn-icon-${r.id}`, () => onTxnTap?.(r.id))]}
            >
              <SilverIcon name={r.icon} size={17} color={r.iconColor} />
            </View>
            <View layout={{ flex: 1 }}>
              {/* Row tap sits on the texts+amount row; the duplicate chip below it is a
                  sibling tap target, so the two never double-fire (Commitments pattern). */}
              <View
                layout={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}
                gestureRecognizers={[tapCached(`txn-row-${r.id}`, () => onTxnTap?.(r.id))]}
              >
                <View layout={{ flex: 1, gap: 2 }}>
                  <AppText fontWeight="semibold" fontSize={15} lineHeight={20} color={palette.ink} numberOfLines={1}>
                    {r.title}
                  </AppText>
                  {r.subtitle != null ? (
                    <AppText fontWeight="regular" fontSize={13} lineHeight={18} color={palette.inkSoft} numberOfLines={1}>
                      {r.subtitle}
                    </AppText>
                  ) : null}
                  {r.note != null ? (
                    <AppText fontWeight="regular" fontSize={12} lineHeight={16} color={palette.inkFaint} numberOfLines={1}>
                      {r.note}
                    </AppText>
                  ) : null}
                </View>
                <AppText fontWeight="semibold" fontSize={15} lineHeight={20} color={r.amountColor} numberOfLines={1}>
                  {r.amountLabel}
                </AppText>
              </View>
              {r.duplicate ? (
                <View
                  layout={{ marginTop: 4, alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 2, borderWidth: 1 }}
                  style={{ background: palette.plateHi, borderColor: palette.hairlineSoft, cornerRadius: 999 }}
                  gestureRecognizers={[tapCached(`dup-${r.id}`, () => onDuplicateTap?.(r.id))]}
                >
                  <SilverIcon name="copy-outline" size={11} color={palette.gold} />
                  <AppText fontWeight="semibold" fontSize={11} lineHeight={16} color={palette.inkSoft}>
                    Possible duplicate
                  </AppText>
                </View>
              ) : null}
            </View>
          </View>
        </View>
      ))}
    </Plate>
  ),

  repeatPlate: ({ item }) => (
    <Plate>
      {item.data.emptyText != null ? (
        <AppText fontWeight="regular" fontSize={14} lineHeight={20} color={palette.inkSoft}>
          {item.data.emptyText}
        </AppText>
      ) : (
        item.data.rows.map((r, i) => (
          <View key={r.id}>
            {i > 0 ? <View layout={{ height: 1 }} style={{ background: palette.hairlineSoft }} /> : null}
            <View layout={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', paddingVertical: 8 }}>
              <View layout={{ flex: 1, paddingRight: 12 }}>
                <AppText fontWeight="semibold" fontSize={15} lineHeight={20} color={palette.ink} numberOfLines={1}>
                  {r.titleLine}
                </AppText>
                <AppText fontWeight="regular" fontSize={13} lineHeight={20} color={palette.inkSoft} layout={{ marginTop: 2 }} numberOfLines={2}>
                  {r.subtitleLine}
                </AppText>
              </View>
              <View
                layout={{ minHeight: 44, justifyContent: 'center', paddingLeft: 12 }}
                gestureRecognizers={[tapCached(`edit-repeat-${r.id}`, () => onEditRepeatTap?.(r.id))]}
              >
                <AppText fontWeight="semibold" fontSize={14} lineHeight={20} color={palette.inkSoft}>
                  Edit
                </AppText>
              </View>
              <View
                layout={{ minHeight: 44, justifyContent: 'center', paddingLeft: 12 }}
                gestureRecognizers={[tapCached(`stop-${r.id}`, () => onStopTap?.(r.id))]}
              >
                <AppText fontWeight="semibold" fontSize={14} lineHeight={20} color={r.asking ? palette.ember : palette.inkSoft}>
                  {r.asking ? 'Tap to stop' : 'Stop'}
                </AppText>
              </View>
            </View>
          </View>
        ))
      )}
    </Plate>
  ),

  // Lightweight SilverButton-secondary replica (same geometry/label) on a
  // module-scope tap recognizer: binding this cell allocates no native
  // recognizers (SilverButton creates a tap + long-press pair per instance).
  emptyPlate: ({ item }) => (
    <Plate>
      <AppText fontWeight="regular" fontSize={14} lineHeight={20} color={palette.inkSoft}>
        {item.data.text}
      </AppText>
      <View layout={{ marginTop: 12 }}>
        <View
          layout={{ minHeight: 48, alignItems: 'center', justifyContent: 'center', borderWidth: 1, paddingHorizontal: 20, alignSelf: 'flex-start' }}
          style={{ borderColor: palette.gold, background: 'transparent', cornerRadius: 16 }}
          gestureRecognizers={[emptyPlateTap]}
        >
          <AppText fontWeight="bold" fontSize={15} lineHeight={20} color={palette.ink} numberOfLines={1}>
            Add a transaction
          </AppText>
        </View>
      </View>
    </Plate>
  ),

  more: ({ item }) => (
    <View layout={{ marginTop: 20 }}>
      <SilverButton label={item.data.label} variant="secondary" full onPress={() => onShowMoreTap?.()} />
    </View>
  ),
}

function createDataSource() {
  const byJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
  return new ListDataSource<Cells>({
    isContentEqualByType: {
      hero: (a, b) => byJson(a.data, b.data),
      due: (a, b) => byJson(a.data, b.data),
      switchTab: (a, b) => byJson(a.data, b.data),
      heading: (a, b) => byJson(a.data, b.data),
      group: (a, b) => byJson(a.data, b.data),
      repeatPlate: (a, b) => byJson(a.data, b.data),
      emptyPlate: (a, b) => byJson(a.data, b.data),
      more: (a, b) => byJson(a.data, b.data),
    },
  })
}

// ---------------------------------------------------------------------------
// PeriodBar (mobile: pinned above the list) + its loading skeleton
// ---------------------------------------------------------------------------

function PeriodTab({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  const latest = useRef(onPress)
  latest.current = onPress
  const tap = useMemo(() => tapFor(() => latest.current()), [])
  return (
    <View
      layout={{ flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center' }}
      style={{ background: selected ? palette.verdigrisDeep : 'transparent', cornerRadius: 999 }}
      gestureRecognizers={[tap]}
    >
      <AppText fontWeight={selected ? 'semibold' : 'regular'} fontSize={14} lineHeight={20} color={selected ? palette.inkBright : palette.inkSoft} numberOfLines={1}>
        {label}
      </AppText>
    </View>
  )
}

function StepButton({
  icon,
  hidden,
  enabled,
  onPress,
}: {
  icon: 'chevron-back' | 'chevron-forward'
  hidden: boolean
  enabled: boolean
  onPress: () => void
}) {
  const latest = useRef({ onPress, enabled })
  latest.current = { onPress, enabled }
  const tap = useMemo(
    () =>
      tapFor(() => {
        if (!latest.current.enabled) return
        latest.current.onPress()
      }),
    [],
  )
  // Hidden keeps its 44px so the label stays centred on the same axis in every period.
  if (hidden) return <View layout={{ width: 44, height: 44 }} />
  return (
    <View layout={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }} style={{ opacity: enabled ? 1 : 0.3 }} gestureRecognizers={[tap]}>
      <SilverIcon name={icon} size={20} color={palette.verdigrisLt} />
    </View>
  )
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
  period: Period
  onKind: (k: PeriodKind) => void
  onStep: (delta: number) => void
  canBack: boolean
  canForward: boolean
  since: Date | null
}) {
  const isAll = period.kind === 'all'
  const near = periodNearName(period, new Date())
  const title = isAll ? 'All time' : periodLabel(period)
  const sub = isAll ? (since ? `Since ${monthHeading(since)}` : null) : near

  return (
    <View>
      <View layout={{ flexDirection: 'row', padding: 4, borderWidth: 1 }} style={{ background: palette.plate, borderColor: palette.hairlineSoft, cornerRadius: 999 }}>
        {PERIOD_KINDS.map(({ key, label }) => (
          <PeriodTab key={key} label={label} selected={key === period.kind} onPress={() => onKind(key)} />
        ))}
      </View>

      <View layout={{ marginTop: 12, flexDirection: 'row', alignItems: 'center' }}>
        <StepButton icon="chevron-back" hidden={isAll} enabled={canBack} onPress={() => onStep(-1)} />
        <View layout={{ flex: 1, alignItems: 'center' }}>
          <AppText fontWeight="semibold" fontSize={17} lineHeight={24} color={palette.inkBright} numberOfLines={1}>
            {title}
          </AppText>
          {sub ? (
            <AppText fontWeight="regular" fontSize={13} lineHeight={18} color={palette.inkSoft} numberOfLines={1}>
              {sub}
            </AppText>
          ) : null}
        </View>
        <StepButton icon="chevron-forward" hidden={isAll} enabled={canForward} onPress={() => onStep(1)} />
      </View>
    </View>
  )
}

/** Stands in for the pinned PeriodBar while loading (mobile TransactionsPeriodSkeleton). */
function PeriodSkeleton() {
  return (
    <View>
      <View layout={{ flexDirection: 'row', padding: 4, borderWidth: 1 }} style={{ background: palette.plate, borderColor: palette.hairlineSoft, cornerRadius: 999 }}>
        {PERIOD_KINDS.map(({ key }, i) => (
          <View
            key={key}
            layout={{ flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center' }}
            style={{ background: i === 1 ? palette.verdigrisDeep : 'transparent', cornerRadius: 999 }}
          >
            <SkeletonLine width={36} lineHeight={20} barHeight={13} />
          </View>
        ))}
      </View>
      <View layout={{ marginTop: 12, flexDirection: 'row', alignItems: 'center' }}>
        <View layout={{ width: 44, height: 44 }} />
        <View layout={{ flex: 1, alignItems: 'center' }}>
          <SkeletonLine width={132} lineHeight={24} barHeight={16} />
          <SkeletonLine width={84} lineHeight={18} barHeight={11} />
        </View>
        <View layout={{ width: 44, height: 44 }} />
      </View>
    </View>
  )
}

// ---------------------------------------------------------------------------
// Capture setup sheet (mobile capture-setup-sheet.tsx; no nitro component port
// exists to mount, so it lives here — the only file this port may edit).
// Adaptations: health rechecks on interval + foreground (addAppStateListener);
// the iOS "Open Shortcuts" button is omitted (no Linking.openURL equivalent).
// ---------------------------------------------------------------------------

/**
 * Android: whether the capture button should carry a dot. "disconnected" while
 * alerts aren't arriving; "missed" after a stretch they weren't, until the user
 * opens the sheet. Re-checked every few seconds and on returning to the app.
 */
function useCaptureIssue(active: boolean): 'disconnected' | 'missed' | null {
  const [issue, setIssue] = useState<'disconnected' | 'missed' | null>(null)
  useEffect(() => {
    if (!active) return
    const check = () => {
      const health = captureHealth()
      if (health === 'disconnected') return setIssue('disconnected')
      setIssue(health === 'connected' && listenerLog()?.gapUnseen ? 'missed' : null)
    }
    check()
    const timer = setInterval(check, 4000)
    const sub = addAppStateListener((s) => {
      if (s === 'active') check()
    })
    return () => {
      clearInterval(timer)
      sub.remove()
    }
  }, [active])
  return issue
}

/** How to turn on automatic capture: notification access on Android, a Shortcuts automation on iOS. */
function CaptureSetupSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const mode = captureMode()
  return (
    <SheetHost visible={visible} onClose={onClose}>
      <Sheet fill title="Capture payments automatically" onClose={onClose}>
        <ScrollView layout={{ flex: 1 }}>
          <ScrollViewContent layout={{ paddingBottom: 8 }}>
            {mode === 'notification' ? (
              <AndroidSetup />
            ) : mode === 'shortcut' ? (
              <IosSetup />
            ) : (
              <SetupBody>{"Automatic capture needs the installed app; it isn't available here."}</SetupBody>
            )}
          </ScrollViewContent>
        </ScrollView>
      </Sheet>
    </SheetHost>
  )
}

function AndroidSetup() {
  const [health, setHealth] = useState<CaptureHealth>(captureHealth)
  const [log, setLog] = useState<ListenerLog | null>(listenerLog)
  const [reconnecting, setReconnecting] = useState(false)
  const enabled = health !== 'no-access' && health !== 'unsupported'

  // Access can be on while the system has dropped the listener, so check the real
  // connection, not just the setting. Re-checked while open and on coming back from settings.
  useEffect(() => {
    const refresh = () => {
      setHealth(captureHealth())
      setLog(listenerLog())
    }
    refresh()
    // Seeing the sheet is seeing the gap: the dot on the header button goes.
    markListenerGapSeen()
    const timer = setInterval(refresh, 2000)
    const sub = addAppStateListener((s) => {
      if (s === 'active') refresh()
    })
    return () => {
      clearInterval(timer)
      sub.remove()
    }
  }, [])

  // Reconnecting is asynchronous: give the system a moment before saying it failed.
  const reconnect = () => {
    setReconnecting(true)
    reconnectListener()
    setTimeout(() => {
      setHealth(captureHealth())
      setLog(listenerLog())
      setReconnecting(false)
    }, 2500)
  }

  const gap = log?.lastGap && Date.now() - log.lastGap.to.getTime() < GAP_SHOWN_MS ? log.lastGap : null

  return (
    <View layout={{ paddingBottom: 8 }}>
      <SetupStatusLine
        state={health === 'connected' ? 'on' : health === 'disconnected' ? 'warn' : 'off'}
        label={
          health === 'connected'
            ? 'Connected: payment alerts are being captured'
            : health === 'disconnected'
              ? reconnecting
                ? 'Reconnecting…'
                : 'Not connected: access is on, but no alerts are arriving'
              : 'Off'
        }
        detail={health === 'connected' && log?.connectedAt ? `Android connected it ${when(log.connectedAt)}` : null}
      />
      {gap && health !== 'disconnected' ? (
        <View
          layout={{ marginBottom: 12, paddingHorizontal: 12, paddingVertical: 10, borderWidth: 1 }}
          style={{ borderColor: palette.hairline, background: palette.ground, cornerRadius: 12 }}
        >
          <AppText fontWeight="semibold" fontSize={14} lineHeight={20} color={palette.ink}>
            Alerts were missed
          </AppText>
          <AppText fontWeight="regular" fontSize={13} lineHeight={20} color={palette.inkSoft} layout={{ marginTop: 2 }}>
            {`${
              gap.from
                ? `Not connected ${span(gap.from, gap.to)}.`
                : `Not connected until ${when(gap.to)}, when the app reconnected it.`
            } Payments made in that time weren't captured; add them by hand.`}
          </AppText>
        </View>
      ) : null}
      {health === 'disconnected' ? (
        <>
          <SetupBody>
            {
              "Android has disconnected the alert listener, which can happen after an app update or when the phone saves battery. Payments are not captured until it reconnects."
            }
          </SetupBody>
          <View layout={{ marginBottom: 12 }}>
            <SilverButton label={reconnecting ? 'Reconnecting…' : 'Reconnect'} variant="primary" full disabled={reconnecting} onPress={reconnect} />
          </View>
        </>
      ) : null}
      <SetupBody>
        {"When your bank or e-wallet app (Maybank, CIMB, Touch 'n Go, Grab and others) sends a payment alert mentioning RM, it's recorded as a transaction straight away, and the matching account's balance goes up or down."}
      </SetupBody>
      <SetupBody>
        {
          "Each payment goes to the account named after the bank or card (MAE goes to your Maybank account). A payment from an app you have no account for, like Grab, is listed with no account and moves no balance. If one lands in the wrong account, or none, edit it and pick the right one: later payments from that bank or card follow your choice."
        }
      </SetupBody>
      <SetupBody>
        {'Each alert is sent to your data server to be recorded as a transaction. Chats, emails and other notifications are ignored.'}
      </SetupBody>

      <View layout={{ marginTop: 8 }}>
        <SilverButton
          label={enabled ? 'Notification access settings' : 'Turn on notification access'}
          variant={enabled ? 'secondary' : 'primary'}
          full
          onPress={openNotificationAccessSettings}
        />
      </View>

      <SetupHeading>{"If it doesn't work"}</SetupHeading>
      <SetupBody>
        {'Toggle greyed out, or a "Restricted setting" message? Open App info, tap the ⋮ menu, choose Allow restricted settings, then try again.'}
      </SetupBody>
      <SetupLink label="Open App info" onPress={openAppSettings} />
      <SetupBody>
        {'Make sure transaction alerts are switched on inside your bank and e-wallet apps. Only completed payments are captured; promos and TAC codes are skipped.'}
      </SetupBody>
    </View>
  )
}

function IosSetup() {
  return (
    <View layout={{ paddingBottom: 8 }}>
      <SetupBody>
        {"iPhone doesn't let apps read other apps' notifications. Instead, a Shortcuts automation can send each Apple Pay payment here, recorded as a transaction the next time you open the app."}
      </SetupBody>
      <SetupBody>
        {
          "Each payment goes to the account named after the bank or card (MAE goes to your Maybank account). A payment from an app you have no account for, like Grab, is listed with no account and moves no balance. If one lands in the wrong account, or none, edit it and pick the right one: later payments from that bank or card follow your choice."
        }
      </SetupBody>

      <SetupHeading>Before you start</SetupHeading>
      <SetupBody>
        {'You need iOS 17 or later (Settings, General, About) and your bank card added to Apple Wallet. Shortcuts finds this app\'s action once the app has been opened, which it now has.'}
      </SetupBody>

      <SetupHeading>Set it up once</SetupHeading>
      <SetupStep n={1}>Open Shortcuts and tap Automation at the bottom, then tap + (or New Automation).</SetupStep>
      <SetupStep n={2}>Scroll down the list and choose Transaction.</SetupStep>
      <SetupStep n={3}>Under Card, select the cards you pay with. Leave Merchant and Category as they are.</SetupStep>
      <SetupStep n={4}>Choose Run Immediately, not Run After Confirmation, or every payment waits for a tap. Then tap Next.</SetupStep>
      <SetupStep n={5}>Tap New Blank Automation, then Add Action. Search for Log Card Payment and tap it.</SetupStep>
      <SetupStep n={6}>
        {
          "Tap Amount and choose Shortcut Input. Then tap the blue Shortcut Input it puts there and change it to Amount. This is the step most often missed: left as Shortcut Input, the amount comes through empty."
        }
      </SetupStep>
      <SetupStep n={7}>Do the same for Merchant (choose Merchant) and Card (choose Card or Pass).</SetupStep>
      <SetupStep n={8}>Tap Done.</SetupStep>

      <SetupHeading>Check it works</SetupHeading>
      <SetupBody>
        {'Pay for something small with Apple Pay, then open this app. The payment is in Transactions, marked Auto.'}
      </SetupBody>

      <SetupHeading>{"If it doesn't work"}</SetupHeading>
      <SetupBody>
        {"Nothing shows up: open Shortcuts, Automation, and check the automation is there and set to Run Immediately."}
      </SetupBody>
      <SetupBody>
        {"A payment appears with no amount or the wrong merchant: redo steps 6 and 7 so each field uses its own part of Shortcut Input."}
      </SetupBody>

      <SetupHeading>What it covers</SetupHeading>
      <SetupBody>
        {"Only payments made with Apple Pay: tapping your phone or watch, or Apple Pay in apps and on websites. Maybank QR, DuitNow, FPX, online banking and e-wallet payments don't reach Shortcuts, so add those by hand."}
      </SetupBody>
    </View>
  )
}

/** A missed stretch stays listed this long after it ended. */
const GAP_SHOWN_MS = 7 * 24 * 60 * 60 * 1000

const clock = (d: Date) => d.toLocaleTimeString('en-MY', { hour: 'numeric', minute: '2-digit' }).toLowerCase()

function dayName(d: Date): string {
  const startOf = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime()
  const days = Math.round((startOf(new Date()) - startOf(d)) / 86_400_000)
  if (days === 0) return 'today'
  if (days === 1) return 'yesterday'
  return `on ${d.toLocaleDateString('en-MY', { day: 'numeric', month: 'short' })}`
}

/** "at 2:52 pm today", "at 9:10 pm yesterday", "at 2:52 pm on 5 Dec". */
function when(d: Date): string {
  return `at ${clock(d)} ${dayName(d)}`
}

/** "from 2:36 pm to 2:52 pm today", or with both days when they differ. */
function span(from: Date, to: Date): string {
  const sameDay = dayName(from) === dayName(to)
  return sameDay
    ? `from ${clock(from)} to ${clock(to)} ${dayName(to)}`
    : `from ${clock(from)} ${dayName(from)} to ${clock(to)} ${dayName(to)}`
}

function SetupStatusLine({
  state,
  label,
  detail,
}: {
  state: 'on' | 'warn' | 'off'
  label: string
  detail?: string | null
}) {
  const color = state === 'on' ? palette.verdigrisLt : state === 'warn' ? palette.ember : palette.inkFaint
  return (
    <View layout={{ marginBottom: 12, flexDirection: 'row', gap: 8 }}>
      <View layout={{ marginTop: 6, width: 8, height: 8 }} style={{ background: color, cornerRadius: 4 }} />
      <View layout={{ flex: 1 }}>
        <AppText fontWeight="semibold" fontSize={14} lineHeight={20} color={palette.ink}>
          {label}
        </AppText>
        {detail ? (
          <AppText fontWeight="regular" fontSize={13} lineHeight={20} color={palette.inkSoft}>
            {detail}
          </AppText>
        ) : null}
      </View>
    </View>
  )
}

function SetupHeading({ children }: { children: string }) {
  return (
    <AppText fontWeight="semibold" fontSize={15} lineHeight={20} color={palette.inkBright} layout={{ marginTop: 20, marginBottom: 4 }}>
      {children}
    </AppText>
  )
}

function SetupBody({ children }: { children: string }) {
  return (
    <AppText fontWeight="regular" fontSize={14} lineHeight={20} color={palette.inkSoft} layout={{ marginBottom: 12 }}>
      {children}
    </AppText>
  )
}

function SetupStep({ n, children }: { n: number; children: string }) {
  return (
    <View layout={{ marginBottom: 8, flexDirection: 'row', gap: 12 }}>
      <AppText fontWeight="semibold" fontSize={14} lineHeight={20} color={palette.verdigrisLt} layout={{ width: 16 }}>
        {String(n)}
      </AppText>
      <AppText fontWeight="regular" fontSize={14} lineHeight={20} color={palette.ink} layout={{ flex: 1 }}>
        {children}
      </AppText>
    </View>
  )
}

function SetupLink({ label, onPress }: { label: string; onPress: () => void }) {
  const latest = useRef(onPress)
  latest.current = onPress
  const tap = useMemo(() => tapFor(() => latest.current()), [])
  return (
    <View layout={{ minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start', marginBottom: 8 }} gestureRecognizers={[tap]}>
      <AppText fontWeight="semibold" fontSize={14} lineHeight={20} color={palette.verdigrisLt}>
        {label}
      </AppText>
    </View>
  )
}

// ---------------------------------------------------------------------------
// Screen
// ---------------------------------------------------------------------------

export function TransactionsScreen() {
  const { formatRM, hideAmounts, setHideAmounts } = useFormatRM()
  const queryClient = useQueryClient()
  const [dataSource] = useState(createDataSource)
  // React-query reads (mobile index.tsx parity): the ledger gates the
  // skeleton/error state; accounts/repeats are supporting data (subtitles,
  // Repeating tab) and degrade to [] like mobile's independent queries.
  // Mutations invalidate these queries, so no manual reload is needed.
  const transactionsQuery = useGetTransactions()
  const accountsQuery = useLinkableAccounts()
  const repeatsQuery = useRepeats()
  const dueQuery = useDueRepeats()
  const { mutateAsync: recordRepeat } = useRecordRepeat()
  const { mutateAsync: skipRepeat } = useSkipRepeat()
  const { mutateAsync: stopRepeat } = useStopRepeat()
  const { mutateAsync: acknowledgeTransaction } = useAcknowledgeTransaction()
  const { mutateAsync: deleteTransaction } = useDeleteTransaction()
  // Raw (unmasked) rows; every label is (re)derived from them whenever the period,
  // paging, list tab or hide-amounts toggle changes, so none of those refetch.
  const transactions = transactionsQuery.data ?? []
  const repeats = repeatsQuery.data ?? []
  const dueRepeats = dueQuery.data ?? []
  const accountNames = useMemo(
    () => new Map((accountsQuery.data ?? []).map((a) => [a.allocation_id, a.display_name])),
    [accountsQuery.data],
  )
  const repeatNames = useMemo(
    () => new Map((accountsQuery.data ?? []).map((a) => [a.allocation_id, a.account_name])),
    [accountsQuery.data],
  )
  const [sheetOpen, setSheetOpen] = useState(false)
  const [editingTxn, setEditingTxn] = useState<TransactionInterface | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  // Mobile default period: the current month.
  const [period, setPeriod] = useState<Period>(() => periodContaining('month', new Date()))
  const [shown, setShown] = useState(PAGE_SIZE)
  const [list, setList] = useState<ListKind>('all')
  const [setupOpen, setSetupOpen] = useState(false)
  const [previewSkeleton, setPreviewSkeleton] = useState(false)
  const [duplicateTxn, setDuplicateTxn] = useState<TransactionInterface | null>(null)
  const [deletingTxn, setDeletingTxn] = useState<TransactionInterface | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [reviewBusy, setReviewBusy] = useState(false)
  const [dueBusyId, setDueBusyId] = useState<number | null>(null)
  const [confirmStopId, setConfirmStopId] = useState<number | null>(null)
  const [editingRepeat, setEditingRepeat] = useState<Repeat | null>(null)
  const { error, isVisible, hideError, showError } = useErrorModal()

  const canCapture = captureMode() != null
  const captureIssue = useCaptureIssue(canCapture && !setupOpen)

  // Pull-to-refresh refetches every read; a failed refresh keeps the list
  // already on screen (react-query retains the previous data on refetch error).
  const onRefresh = useCallback(() => {
    setRefreshing(true)
    void Promise.allSettled([
      transactionsQuery.refetch(),
      accountsQuery.refetch(),
      repeatsQuery.refetch(),
      dueQuery.refetch(),
    ]).finally(() => setRefreshing(false))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [transactionsQuery.refetch, accountsQuery.refetch, repeatsQuery.refetch, dueQuery.refetch])

  // Retry from the error state: reset the ledger query so it refetches cleanly.
  const retryLoad = useCallback(() => {
    void queryClient.resetQueries({ queryKey: ['transactions'] })
  }, [queryClient])

  // Parse and format each ledger row's date once per ledger change; period,
  // tab, masking and paging then work from these precomputed values.
  const normalized = useMemo(() => transactions.map(normalizeTxn), [transactions])
  const occurredMs = useMemo(() => normalized.map((r) => r.ms), [normalized])
  const inView = useMemo(() => normalized.filter((r) => inPeriodMs(period, r.ms)), [normalized, period])
  const bounds = useMemo(
    () => stepBoundsMs(period, occurredMs, Date.now()),
    [period, occurredMs],
  )
  const earliest = useMemo(() => {
    let min = Infinity
    for (const r of normalized) {
      if (r.valid && r.ms < min) min = r.ms
    }
    return Number.isFinite(min) ? new Date(min) : null
  }, [normalized])

  // Keep looking at the same stretch of time when switching kind (mobile changeKind).
  const changeKind = (kind: PeriodKind) => {
    if (kind === period.kind) return
    haptic.select()
    const now = new Date()
    const anchor = period.kind === 'all' ? now : new Date(Math.min(period.end.getTime() - 1, now.getTime()))
    setPeriod(periodContaining(kind, anchor))
    setShown(PAGE_SIZE)
  }
  const step = (delta: number) => {
    haptic.select()
    setPeriod((p) => shiftPeriod(p, delta))
    setShown(PAGE_SIZE)
  }

  const { totalIn, totalOut } = useMemo(() => flowOf(inView), [inView])
  const netFlow = totalIn - totalOut
  // A week or month groups by day; a year or everything groups by month (mobile).
  const byMonth = period.kind === 'year' || period.kind === 'all'
  const visible = useMemo(() => inView.slice(0, shown), [inView, shown])
  const groups = useMemo(() => {
    const out: { key: string; label: string; items: { row: NormalizedTxn; index: number }[]; net: number }[] = []
    visible.forEach((row, index) => {
      const key = !row.valid ? 'unknown' : byMonth ? row.monthKey : row.dayKey
      let g = out[out.length - 1]
      if (!g || g.key !== key) {
        g = {
          key,
          label: !row.valid ? 'No date' : byMonth ? row.monthLabel : row.dateLabel,
          items: [],
          net: 0,
        }
        out.push(g)
      }
      g.items.push({ row, index })
      g.net += signedAmount(row.txn)
    })
    return out
  }, [visible, byMonth])
  // A group cut by "Show more" would show a partial total, so only full groups carry one.
  const lastGroupComplete = visible.length === inView.length

  const loading = transactionsQuery.isPending || previewSkeleton
  const loadErrorMessage = transactionsQuery.isError
    ? transactionsQuery.error instanceof Error
      ? transactionsQuery.error.message
      : String(transactionsQuery.error)
    : null
  const hasData = !loading && !transactionsQuery.isError && transactions.length > 0

  // Sign sits between the "RM" mark and the digits; the hidden mask is left as is (mobile).
  const netAmount = hideAmounts
    ? formatRM(Math.abs(netFlow), { decimals: true })
    : `RM${netFlow < 0 ? '-' : ''}${formatRM(Math.abs(netFlow), { decimals: true }).replace(/^RM\s?/, '')}`
  const formatNetLabel = (n: number) =>
    hideAmounts
      ? formatRM(Math.abs(n))
      : `${n > 0 ? '+' : n < 0 ? '-' : ''}${formatRM(Math.abs(n), { decimals: true })}`

  /** Mobile TransactionListItem labels, precomputed for the recycled cells. */
  const toRowData = (row: NormalizedTxn): TxnRowData => {
    const t = row.txn
    const isTransfer = t.type === 'transfer'
    const isIn = INFLOW_TRANSACTION_TYPES.includes(t.type)
    const label = t.description || (t.category ? categoryLabel(t.type, t.category) : TRANSACTION_TYPE_LABELS[t.type])
    const accountName = t.allocation_id != null ? accountNames.get(t.allocation_id) : undefined
    const toAccountName = t.to_allocation_id != null ? accountNames.get(t.to_allocation_id) : undefined
    const subtitle = [
      byMonth && row.valid ? row.shortDateLabel : null,
      isTransfer
        ? `${accountName ?? '?'} → ${toAccountName ?? '?'}`
        : t.description && t.category
          ? categoryLabel(t.type, t.category)
          : null,
      isTransfer ? null : (accountName ?? null),
      t.capture_source ? 'Auto' : null,
    ]
      .filter(Boolean)
      .join(' · ')
    // A transfer is neither money in nor out, so it carries no sign. Masked amounts
    // stay sign-less (kept nitro behaviour; mobile keeps the sign before "RM****").
    const sign = isTransfer ? '' : isIn ? '+' : '-'
    return {
      id: t.id,
      title: label,
      subtitle: subtitle.length > 0 ? subtitle : null,
      note: t.note,
      icon: rowIcon(t.type, t.category),
      iconColor: isIn ? palette.verdigrisLt : palette.inkSoft,
      amountLabel: hideAmounts ? MASKED_AMOUNT : `${sign}${formatRM(t.amount, { decimals: true })}`,
      amountColor: hideAmounts ? palette.inkSoft : isIn ? palette.verdigrisLt : palette.ink,
      duplicate: t.attention === 'possible_duplicate',
    }
  }

  // (Re)build the flat cell list whenever anything it shows changes; labels are
  // re-derived from raw rows, so period/paging/tab/masking never need a refetch.
  useEffect(() => {
    if (!hasData) {
      dataSource.replaceData([])
      return
    }
    const entries: CellEntry[] = [
      {
        type: 'hero',
        key: 'hero',
        data: {
          netAmount,
          netFlow,
          totalIn,
          totalOut,
        },
      },
    ]
    if (dueRepeats.length > 0) {
      entries.push({
        type: 'due',
        key: 'due',
        data: {
          rows: dueRepeats.map((r) => {
            const d = describeRepeat(r, repeatNames)
            const waiting = missedCount(r)
            return {
              id: r.id,
              title: d.title,
              detailLine: `${d.detail} · due ${formatDue(r.next_due)}`,
              amountLabel: hideAmounts ? MASKED_AMOUNT : `${d.sign}${formatRM(r.amount, { decimals: true })}`,
              busy: dueBusyId === r.id,
              skipLabel: `Skip this ${FREQUENCY_WORDS[r.frequency].unit}`,
              skipAllLabel: waiting > 1 ? `Skip all ${waiting}` : null,
            }
          }),
        },
      })
    }
    entries.push({
      type: 'switchTab',
      key: 'switch',
      data: { selected: list, allCount: inView.length, repeatingCount: repeats.length },
    })
    if (list === 'repeating') {
      entries.push({
        type: 'repeatPlate',
        key: 'repeats',
        data: {
          rows: repeats.map((r) => {
            const d = describeRepeat(r, repeatNames)
            const amount = hideAmounts ? MASKED_AMOUNT : `${d.sign}${formatRM(r.amount, { decimals: true })}`
            return {
              id: r.id,
              titleLine: `${d.title} · ${amount}`,
              subtitleLine: `${FREQUENCY_WORDS[r.frequency].label} · next ${formatDue(r.next_due)} · ${d.detail}`,
              asking: confirmStopId === r.id,
            }
          }),
          emptyText:
            repeats.length === 0
              ? 'Nothing repeats yet. Turn on Repeat when you add a transaction, for salary, a transfer, a subscription or a daily habit.'
              : null,
        },
      })
    } else if (inView.length === 0) {
      entries.push({ type: 'emptyPlate', key: 'empty', data: { text: `Nothing recorded ${emptyPhrase(period)}.` } })
    } else {
      groups.forEach((g, gi) => {
        const showNet = gi < groups.length - 1 || lastGroupComplete
        entries.push({
          type: 'heading',
          key: `h-${g.key}`,
          // pt-1 first / pt-6 after, pb-2.5, 20px line: 34 / 54 in total.
          height: gi === 0 ? 34 : 54,
          data: { label: g.label, netLabel: showNet && g.net !== 0 ? formatNetLabel(g.net) : null, strong: byMonth, first: gi === 0 },
        })
        entries.push({ type: 'group', key: `p-${g.key}`, data: { rows: g.items.map(({ row }) => toRowData(row)) } })
      })
      if (visible.length < inView.length) {
        entries.push({
          type: 'more',
          key: 'more',
          data: { label: `Show ${Math.min(PAGE_SIZE, inView.length - visible.length)} more` },
        })
      }
    }
    dataSource.replaceData(entries)
    // formatRM/toRowData read the latest render's closure; the state they derive
    // from (hideAmounts, accountNames, …) is listed explicitly.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    dataSource,
    hasData,
    netAmount,
    netFlow,
    totalIn,
    totalOut,
    dueRepeats,
    repeatNames,
    dueBusyId,
    hideAmounts,
    list,
    inView,
    repeats,
    confirmStopId,
    groups,
    byMonth,
    lastGroupComplete,
    visible,
    period,
    accountNames,
  ])

  // Latest lookups for the module-scope row renderers (see note above).
  onTxnTap = (id) => {
    const t = transactions.find((row) => row.id === id)
    if (!t) return
    setEditingTxn(t)
    setSheetOpen(true)
  }
  onDuplicateTap = (id) => {
    const t = transactions.find((row) => row.id === id)
    if (!t) return
    setDuplicateTxn(t)
  }
  onSwitchTap = (kind) => {
    if (kind === list) return
    haptic.select()
    setList(kind)
  }
  onShowMoreTap = () => setShown((n) => n + PAGE_SIZE)

  const openAdd = () => {
    setEditingTxn(null)
    setSheetOpen(true)
  }
  onAddTap = openAdd

  const closeSheet = () => {
    setSheetOpen(false)
    setEditingTxn(null)
  }

  // The save/delete/repeat mutations invalidate the queries above, so
  // closing the sheet is all that is left to do here.
  const handleSaved = () => {
    closeSheet()
  }

  const errorPayload = (err: unknown) => {
    const anyErr = err as { response?: { data?: unknown }; message?: unknown } | null
    if (anyErr?.response?.data != null) return anyErr.response.data
    return { message: err instanceof Error ? err.message : String(err) }
  }

  /** Record / skip a due repeat (mobile DueRepeats act()). */
  const handleDueTap = async (action: 'record' | 'skip' | 'skipAll', id: number) => {
    if (dueBusyId != null) return
    setDueBusyId(id)
    try {
      if (action === 'record') await recordRepeat(id)
      else await skipRepeat({ id, all: action === 'skipAll' })
      haptic.success()
    } catch (err) {
      haptic.error()
      showError(errorPayload(err))
    } finally {
      setDueBusyId(null)
    }
  }
  onDueTap = (action, id) => void handleDueTap(action, id)

  /** Two-tap stop, as mobile's RepeatList: first tap asks, second stops. */
  const handleStopTap = async (id: number) => {
    if (confirmStopId !== id) {
      setConfirmStopId(id)
      return
    }
    setConfirmStopId(null)
    try {
      await stopRepeat(id)
      haptic.success()
    } catch (err) {
      haptic.error()
      showError(errorPayload(err))
    }
  }
  onStopTap = (id) => void handleStopTap(id)
  onEditRepeatTap = (id) => {
    const r = repeats.find((row) => row.id === id)
    if (!r) return
    haptic.select()
    setEditingRepeat(r)
  }

  /** "Keep" on a possible duplicate: clears the server soft-flag (mobile Alert action). */
  const handleKeepDuplicate = async () => {
    if (duplicateTxn == null || reviewBusy) return
    setReviewBusy(true)
    try {
      await acknowledgeTransaction(duplicateTxn.id)
      haptic.success()
      setDuplicateTxn(null)
    } catch (err) {
      haptic.error()
      showError(errorPayload(err))
    } finally {
      setReviewBusy(false)
    }
  }

  const handleConfirmDelete = async () => {
    if (deletingTxn == null || deleting) return
    setDeleting(true)
    try {
      await deleteTransaction(deletingTxn.id)
      haptic.success()
      setDeletingTxn(null)
      setDuplicateTxn(null)
    } catch (err) {
      haptic.error()
      setDeletingTxn(null)
      showError(errorPayload(err))
    } finally {
      setDeleting(false)
    }
  }

  const duplicateRow =
    duplicateTxn != null
      ? toRowData(normalized.find((r) => r.txn === duplicateTxn) ?? normalizeTxn(duplicateTxn))
      : null

  return (
    <ScreenFrame
      title="Transactions"
      devSkeleton={{ active: previewSkeleton, onToggle: () => setPreviewSkeleton((v) => !v) }}
      right={
        <>
          {canCapture ? (
            <IconButton
              icon="flash-outline"
              label={
                captureIssue === 'disconnected'
                  ? 'Capture payments automatically: not connected'
                  : captureIssue === 'missed'
                    ? 'Capture payments automatically: some alerts were missed'
                    : 'Capture payments automatically'
              }
              alert={captureIssue != null}
              onPress={() => setSetupOpen(true)}
            />
          ) : null}
          <IconButton
            icon={hideAmounts ? 'eye-off-outline' : 'eye-outline'}
            label={hideAmounts ? 'Show amounts' : 'Hide amounts'}
            onPress={() => setHideAmounts(!hideAmounts)}
          />
          <PageAddButton label="Add transaction" onPress={openAdd} />
        </>
      }
    >
      <ErrorModal visible={isVisible} error={error} onClose={hideError} />

      {/* The period stays pinned above the list, so the stretch of time on screen is never out of view. */}
      {loading || hasData ? (
        <View layout={{ paddingHorizontal: CONTENT_INSET, paddingTop: 8, paddingBottom: 4 }}>
          {loading ? (
            <PeriodSkeleton />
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
      ) : null}

      {loading ? (
        <View layout={{ flex: 1, paddingHorizontal: CONTENT_INSET, paddingTop: 8 }}>
          <LoadingRows />
        </View>
      ) : transactionsQuery.isError ? (
        <View layout={{ flex: 1, paddingHorizontal: CONTENT_INSET, paddingTop: 8 }}>
          <ErrorState message={loadErrorMessage ?? ''} onRetry={retryLoad} />
        </View>
      ) : !hasData ? (
        <View layout={{ flex: 1, paddingHorizontal: CONTENT_INSET, paddingTop: 8 }}>
          <EmptyState
            title="No transactions yet"
            body="Income and expenses you record will appear here."
            actionLabel="Add a transaction"
            onAction={openAdd}
          />
        </View>
      ) : (
        <List
          dataSource={dataSource}
          renderers={renderers}
          estimatedItemSize={68}
          contentPadding={{ top: 8, right: CONTENT_INSET, bottom: DOCK_CLEARANCE, left: CONTENT_INSET }}
          refreshControl={{ onRefresh, refreshing, tintColor: palette.gold }}
          showsVerticalScrollIndicator={false}
          layout={{ flex: 1 }}
        />
      )}

      <QuickAddSheet visible={sheetOpen && editingTxn == null} onClose={closeSheet} onSaved={handleSaved} />
      <TransactionSheet
        visible={sheetOpen && editingTxn != null}
        transaction={editingTxn}
        onClose={closeSheet}
        onSaved={handleSaved}
      />
      <RepeatSheet
        visible={editingRepeat != null}
        repeat={editingRepeat}
        onClose={() => setEditingRepeat(null)}
      />

      <CaptureSetupSheet visible={setupOpen} onClose={() => setSetupOpen(false)} />

      {/* Mobile offers Keep/Delete for a possible duplicate in an alert on the row
          chip; nitro has no Alert, so the chip opens this sheet with the same actions.
          Needs-account captures need no sheet: tapping the row opens the edit sheet
          (linking the account there clears the flag on save), as in mobile. */}
      <SheetHost visible={duplicateTxn != null} onClose={() => setDuplicateTxn(null)}>
        <Sheet
          fill
          title="Possible duplicate"
          subtitle="A similar payment was recorded from another device around the same time. Keep this one, or delete it?"
          onClose={() => setDuplicateTxn(null)}
        >
          <ScrollView layout={{ flex: 1 }}>
            <ScrollViewContent layout={{ paddingBottom: 8 }}>
              {duplicateTxn != null && duplicateRow != null ? (
                <>
                  <Plate padded={false} radius={16}>
                    <View layout={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 16, paddingVertical: 14, minHeight: 68 }}>
                      <View layout={{ width: 36, height: 36, alignItems: 'center', justifyContent: 'center' }} style={{ background: palette.plateHi, cornerRadius: 18 }}>
                        <SilverIcon name={duplicateRow.icon} size={17} color={duplicateRow.iconColor} />
                      </View>
                      <View layout={{ flex: 1, gap: 2 }}>
                        <AppText fontWeight="semibold" fontSize={15} lineHeight={20} color={palette.ink} numberOfLines={1}>
                          {duplicateRow.title}
                        </AppText>
                        {duplicateRow.subtitle != null ? (
                          <AppText fontWeight="regular" fontSize={13} lineHeight={18} color={palette.inkSoft} numberOfLines={1}>
                            {duplicateRow.subtitle}
                          </AppText>
                        ) : null}
                      </View>
                      <AppText fontWeight="semibold" fontSize={15} lineHeight={20} color={duplicateRow.amountColor} numberOfLines={1}>
                        {duplicateRow.amountLabel}
                      </AppText>
                    </View>
                  </Plate>
                  <View layout={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
                    <View layout={{ flex: 1 }}>
                      <SilverButton label={reviewBusy ? 'Keeping…' : 'Keep'} variant="primary" full disabled={reviewBusy} loading={reviewBusy} onPress={() => void handleKeepDuplicate()} />
                    </View>
                    <View layout={{ flex: 1 }}>
                      <SilverButton label="Delete" variant="danger" full disabled={reviewBusy} onPress={() => setDeletingTxn(duplicateTxn)} />
                    </View>
                  </View>
                </>
              ) : null}
            </ScrollViewContent>
          </ScrollView>
        </Sheet>
      </SheetHost>

      <ConfirmDeleteModal
        visible={deletingTxn != null}
        title="Delete this transaction?"
        description="This can't be undone, and any attached receipts will be deleted too."
        onCancel={() => setDeletingTxn(null)}
        onConfirm={() => void handleConfirmDelete()}
        isLoading={deleting}
      />
    </ScreenFrame>
  )
}
