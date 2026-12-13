import { useEffect, useRef, useState } from 'react'
import { List, ListDataSource, ScrollView, ScrollViewContent, TapGestureRecognizer, View, type ListRenderers } from 'nitro-ui-renderer'
import { AppText } from '../components/silver/app-text'
import { EmptyState, ErrorState, LoadingRows } from '../components/silver/screen-state'
import { EngravedBar } from '../components/silver/engraved-bar'
import { HeroCard } from '../components/silver/hero-card'
import { IconButton } from '../components/silver/icon-button'
import { PageAddButton } from '../components/silver/page-add'
import { ScreenFrame } from '../components/silver/screen-frame'
import { Seal } from '../components/silver/seal'
import { SilverIcon } from '../components/silver/silver-icon'
import { VerdictFigure } from '../components/silver/verdict-figure'
import { LiabilitySheet } from '../components/liability/liability-sheet'
import { PayNowSheet } from '../components/liability/pay-now-sheet'
import { CONTENT_INSET, palette } from '../constants/palette'
import { useFormatRM } from '../hooks/use-format-rm'
import { goBack, navigateToLiabilityDetail } from '../hooks/use-destination-nav'
import type { LiabilityInterface } from '../interface/liability'
import { getAllLiabilities } from '../local/liability-service'

// Pixel-exact port of mobile/components/liability/index.tsx ("My Liabilities"):
// ScreenFrame + HeroCard, then Debts / Commitments sections, each ONE plate
// (18/16 padding) of MeasureRows — name/amount line, status/distance line,
// 10px bar on a plateHi track over a shared section scale (max x 1.15) —
// with the gold underlined "Make payment" link under each payable row.
// Divergences from mobile, all forced by the List renderer:
// - Rows render as List cells, so each section's plate is drawn as stacked
//   segments (first/middle/last/single corner radii + hairline edges); the
//   plate gradient runs over the first segment and the rest are solid plate.
// - The gold link keeps nitro's PayNowSheet destination instead of mobile's
//   inline pay form (MoneyInput + dropdown inside a recycled List cell).
//   The link itself is mobile's: semibold 15/20 gold, 44px hit area; the
//   renderer has no underline, so the underline is dropped.
// - Loading/empty/error use the shared screen-state components; PTR stays
//   on the List's native refreshControl (mobile has no pull-to-refresh).

const isCommitmentOf = (l: LiabilityInterface): boolean =>
  l.category?.toString().toUpperCase() === 'COMMITMENT'

// A debt with no months left is due (mirrors mobile).
const isDueDebt = (l: LiabilityInterface): boolean =>
  !isCommitmentOf(l) && (l.remaining_month ?? 0) <= 0

type PlatePos = 'first' | 'middle' | 'last' | 'single'

type HeroData = {
  totalDebtLabel: string
  monthlyLabel: string
  countLabel: string
}

type SectionData = {
  title: string
  totalLabel: string
}

type LiabilityData = {
  id: number
  name: string
  statusLabel: string
  amountLabel: string | null
  distanceLabel: string | null
  /** EngravedBar fill share of the section scale (0..100). */
  barPercent: number
  due: boolean
  hasReminder: boolean
  showPayLink: boolean
  platePos: PlatePos
}

type Rows = { hero: HeroData; section: SectionData; liability: LiabilityData }

let onPayLiability: ((liabilityId: number) => void) | null = null

// Mobile MeasureRow geometry: py-2 (8+8) + name line 20 + status line
// (mt-0.5 2 + 16 + mb-2 8) + 10px bar.
const MEASURE_ROW_H = 8 + 20 + 2 + 16 + 8 + 10 + 8
// Due seal / reminder row: content (seal 26, bell line 16) + mb-1 (4).
const DUE_SEAL_H = 26
const REMINDER_LINE_H = 16
const PAY_LINK_H = 44 // mobile min-h-11
const ITEM_PAD_Y = 6 // py-1.5
const SEPARATOR_H = 1
const PLATE_PAD = 16
const HERO_H = 44 + 20 + 4 + 60 + 12 + 20 // HeroCard padding + label + mt-1 + figure + mt-3 + line
const SECTION_H = 28 + 24 + 8 // mt-7 + 17/24 text + mb-2

function rowHeight(d: LiabilityData): number {
  const extras = d.due || d.hasReminder ? Math.max(d.due ? DUE_SEAL_H : 0, d.hasReminder ? REMINDER_LINE_H : 0) + 4 : 0
  return (
    (d.platePos === 'first' || d.platePos === 'single' ? PLATE_PAD : 0) +
    ITEM_PAD_Y +
    MEASURE_ROW_H +
    extras +
    (d.showPayLink ? PAY_LINK_H : 0) +
    ITEM_PAD_Y +
    SEPARATOR_H +
    (d.platePos === 'last' || d.platePos === 'single' ? PLATE_PAD : 0)
  )
}

function segmentStyle(pos: PlatePos) {
  const gradient = {
    type: 'linear-gradient' as const,
    colors: [palette.plateHi, palette.plate],
    start: { x: 0, y: 0 },
    end: { x: 0, y: 1 },
  }
  const style: {
    background: string | typeof gradient
    cornerRadius?: number
    maskedCorners?: ('topLeft' | 'topRight' | 'bottomLeft' | 'bottomRight')[]
  } = { background: palette.plate }
  if (pos === 'first' || pos === 'single') {
    style.background = gradient
  }
  if (pos === 'first') {
    style.cornerRadius = 20
    style.maskedCorners = ['topLeft', 'topRight']
  } else if (pos === 'last') {
    style.cornerRadius = 20
    style.maskedCorners = ['bottomLeft', 'bottomRight']
  } else if (pos === 'single') {
    style.cornerRadius = 20
  }
  return style
}

function PlateEdges({ pos }: { pos: PlatePos }) {
  return (
    <>
      <View isUserInteractionEnabled={false} layout={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: 1 }} style={{ background: palette.hairlineSoft }} />
      <View isUserInteractionEnabled={false} layout={{ position: 'absolute', right: 0, top: 0, bottom: 0, width: 1 }} style={{ background: palette.hairlineSoft }} />
      {pos === 'first' || pos === 'single' ? (
        <>
          <View isUserInteractionEnabled={false} layout={{ position: 'absolute', left: 0, right: 0, top: 0, height: 1 }} style={{ background: palette.hairlineSoft }} />
          <View isUserInteractionEnabled={false} layout={{ position: 'absolute', left: 0, right: 0, top: 1, height: 1 }} style={{ background: palette.highlight }} />
        </>
      ) : null}
      {pos === 'last' || pos === 'single' ? (
        <View isUserInteractionEnabled={false} layout={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 1 }} style={{ background: palette.hairlineSoft }} />
      ) : null}
    </>
  )
}

const renderers: ListRenderers<Rows> = {
  hero: ({ item }) => {
    const d = item.data
    return (
      <HeroCard>
        <AppText fontWeight="medium" fontSize={14} lineHeight={20} color={palette.ink} numberOfLines={1} iosRenderer="core-text">
          Total debt
        </AppText>
        <View layout={{ marginTop: 4 }}>
          <VerdictFigure amount={d.totalDebtLabel} />
        </View>
        <AppText fontSize={14} lineHeight={20} color={palette.ink} layout={{ marginTop: 12 }} numberOfLines={1} iosRenderer="core-text">
          {d.monthlyLabel}
        </AppText>
      </HeroCard>
    )
  },
  section: ({ item }) => {
    const d = item.data
    return (
      <View layout={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', paddingTop: 28, paddingBottom: 8 }}>
        <AppText fontWeight="semibold" fontSize={17} lineHeight={24} color={palette.inkBright} numberOfLines={1} iosRenderer="core-text">
          {d.title}
        </AppText>
        <AppText fontWeight="semibold" fontSize={13} lineHeight={20} color={palette.inkSoft} numberOfLines={1} iosRenderer="core-text">
          {d.totalLabel}
        </AppText>
      </View>
    )
  },
  liability: ({ item }) => {
    const d = item.data
    // Fresh recognizers per cell bind: recycled cells rebind with a new id.
    const tap = new TapGestureRecognizer()
    tap.onTap = () => navigateToLiabilityDetail(d.id)
    const payTap = new TapGestureRecognizer()
    payTap.onTap = () => onPayLiability?.(d.id)
    return (
      <View
        layout={{
          paddingHorizontal: 18,
          paddingTop: d.platePos === 'first' || d.platePos === 'single' ? PLATE_PAD : 0,
          paddingBottom: d.platePos === 'last' || d.platePos === 'single' ? PLATE_PAD : 0,
        }}
        style={segmentStyle(d.platePos)}
      >
        <PlateEdges pos={d.platePos} />
        <View layout={{ paddingVertical: ITEM_PAD_Y }}>
          <View gestureRecognizers={[tap]}>
            {/* MeasureRow (mobile components/silver/measure.tsx, tone plain) */}
            <View layout={{ paddingVertical: 8 }}>
              <View layout={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 12 }}>
                <AppText fontWeight="semibold" fontSize={15} lineHeight={20} color={palette.ink} layout={{ flex: 1 }} numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
                  {d.name}
                </AppText>
                {d.amountLabel != null ? (
                  <AppText fontWeight="semibold" fontSize={14} lineHeight={20} color={palette.ink} numberOfLines={1} iosRenderer="core-text">
                    {d.amountLabel}
                  </AppText>
                ) : null}
              </View>
              <View layout={{ flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, marginTop: 2, marginBottom: 8 }}>
                <AppText fontSize={12} lineHeight={16} color={palette.inkSoft} layout={{ flex: 1 }} numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
                  {d.statusLabel}
                </AppText>
                {d.distanceLabel != null ? (
                  <AppText fontWeight="semibold" fontSize={12} lineHeight={16} color={palette.inkSoft} numberOfLines={1} iosRenderer="core-text">
                    {d.distanceLabel}
                  </AppText>
                ) : null}
              </View>
              <View layout={{ height: 10, justifyContent: 'center' }}>
                <View layout={{ position: 'absolute', left: 0, right: 0, height: 10 }} style={{ background: palette.plateHi, cornerRadius: 5 }} />
                <EngravedBar widthPercent={d.barPercent} height={10} tone="plain" />
              </View>
            </View>
            {d.due || d.hasReminder ? (
              <View layout={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 4 }}>
                {d.due ? <Seal label="Due" /> : null}
                {d.hasReminder ? (
                  <View layout={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                    <SilverIcon name="notifications-outline" size={14} color={palette.gold} />
                    <AppText fontSize={12} lineHeight={16} color={palette.inkSoft} numberOfLines={1} iosRenderer="core-text">
                      Reminder set
                    </AppText>
                  </View>
                ) : null}
              </View>
            ) : null}
          </View>
          {d.showPayLink ? (
            <View layout={{ minHeight: PAY_LINK_H, alignItems: 'flex-start', justifyContent: 'center' }} gestureRecognizers={[payTap]}>
              <AppText fontWeight="semibold" fontSize={15} lineHeight={20} color={palette.gold} numberOfLines={1} iosRenderer="core-text">
                Make payment
              </AppText>
            </View>
          ) : null}
          <View layout={{ height: SEPARATOR_H }} style={{ background: palette.hairlineSoft }} />
        </View>
      </View>
    )
  },
}

function createDataSource() {
  return new ListDataSource<Rows>({
    isContentEqualByType: {
      hero: (before, after) =>
        before.data.totalDebtLabel === after.data.totalDebtLabel &&
        before.data.monthlyLabel === after.data.monthlyLabel &&
        before.data.countLabel === after.data.countLabel,
      section: (before, after) =>
        before.data.title === after.data.title && before.data.totalLabel === after.data.totalLabel,
      liability: (before, after) =>
        before.data.id === after.data.id &&
        before.data.name === after.data.name &&
        before.data.statusLabel === after.data.statusLabel &&
        before.data.amountLabel === after.data.amountLabel &&
        before.data.distanceLabel === after.data.distanceLabel &&
        before.data.barPercent === after.data.barPercent &&
        before.data.due === after.data.due &&
        before.data.hasReminder === after.data.hasReminder &&
        before.data.showPayLink === after.data.showPayLink &&
        before.data.platePos === after.data.platePos,
    },
  })
}

type FormatRM = (value: number, options?: { decimals?: boolean; alwaysShow?: boolean }) => string

function toRow(l: LiabilityInterface, formatRM: FormatRM, barPercent: number, platePos: PlatePos): LiabilityData {
  const isCommitment = isCommitmentOf(l)
  const monthly = l.monthly_payment ?? 0
  const balance = l.total_balance ?? 0
  const remainingMonths = l.remaining_month ?? 0
  const due = isDueDebt(l)
  const monthlyLabel = `${formatRM(monthly)}/month`

  return {
    id: l.id,
    name: l.name,
    // Mobile status: "Commitment", or "Debt • N month(s) left".
    statusLabel: isCommitment
      ? 'Commitment'
      : `Debt • ${remainingMonths} ${remainingMonths === 1 ? 'month' : 'months'} left`,
    amountLabel: isCommitment ? null : formatRM(balance, { decimals: true }),
    distanceLabel: isCommitment ? monthlyLabel : due ? 'Due' : monthlyLabel,
    barPercent,
    due,
    hasReminder: !!l.reminder_due_date,
    showPayLink: isCommitment || remainingMonths > 0,
    platePos,
  }
}

type ListItem =
  | { type: 'hero'; key: string; data: HeroData; height: number }
  | { type: 'section'; key: string; data: SectionData; height: number }
  | { type: 'liability'; key: string; data: LiabilityData; height: number }

function toListItems(liabilities: LiabilityInterface[], formatRM: FormatRM): ListItem[] {
  const debts = liabilities
    .filter((l) => !isCommitmentOf(l))
    .sort(
      (a, b) =>
        Number(isDueDebt(b)) - Number(isDueDebt(a)) || (b.total_balance ?? 0) - (a.total_balance ?? 0),
    )
  const commitments = liabilities
    .filter(isCommitmentOf)
    .sort((a, b) => (b.monthly_payment ?? 0) - (a.monthly_payment ?? 0))

  const totalDebt = debts.reduce((sum, l) => sum + (l.total_balance ?? 0), 0)
  const totalMonthly = liabilities.reduce((sum, l) => sum + (l.monthly_payment ?? 0), 0)

  const items: ListItem[] = [
    {
      type: 'hero',
      key: 'hero',
      data: {
        totalDebtLabel: formatRM(totalDebt, { decimals: true }),
        monthlyLabel: `${formatRM(totalMonthly, { decimals: true })} a month across ${liabilities.length} ${
          liabilities.length === 1 ? 'liability' : 'liabilities'
        }`,
        countLabel: String(liabilities.length),
      },
      height: HERO_H,
    },
  ]

  const pushSection = (title: string, totalLabel: string, rows: LiabilityInterface[], valueOf: (l: LiabilityInterface) => number) => {
    if (rows.length === 0) return
    items.push({ type: 'section', key: title, data: { title, totalLabel }, height: SECTION_H })
    const max = Math.max(1, ...rows.map(valueOf)) * 1.15
    rows.forEach((l, i) => {
      const platePos: PlatePos = rows.length === 1 ? 'single' : i === 0 ? 'first' : i === rows.length - 1 ? 'last' : 'middle'
      const data = toRow(l, formatRM, (valueOf(l) / max) * 100, platePos)
      items.push({ type: 'liability', key: String(l.id), data, height: rowHeight(data) })
    })
  }

  pushSection('Debts', formatRM(debts.reduce((s, l) => s + (l.total_balance ?? 0), 0), { decimals: true }), debts, (l) => l.total_balance ?? 0)
  pushSection(
    'Commitments',
    `${formatRM(commitments.reduce((s, l) => s + (l.monthly_payment ?? 0), 0), { decimals: true })}/month`,
    commitments,
    (l) => l.monthly_payment ?? 0,
  )

  return items
}

type LoadState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; count: number }

export function CommitmentsScreen() {
  const { formatRM, hideAmounts, setHideAmounts } = useFormatRM()
  const [dataSource] = useState(createDataSource)
  const [state, setState] = useState<LoadState>({ status: 'loading' })
  const [showLiabilitySheet, setShowLiabilitySheet] = useState(false)
  const [payTarget, setPayTarget] = useState<LiabilityInterface | null>(null)
  const [reloadKey, setReloadKey] = useState(0)
  const [refreshing, setRefreshing] = useState(false)
  // Raw (unmasked) liabilities; row + hero labels are (re)derived through
  // formatRM whenever the hide-amounts toggle flips, so masking needs no
  // refetch (mobile useFormatRM semantics).
  const [liabilities, setLiabilities] = useState<LiabilityInterface[] | null>(null)
  const liabilitiesRef = useRef<LiabilityInterface[]>([])
  onPayLiability = (liabilityId: number) => {
    const liability = liabilitiesRef.current.find((l) => l.id === liabilityId)
    if (liability) setPayTarget(liability)
  }

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const rows = await getAllLiabilities()
        if (cancelled) return
        liabilitiesRef.current = rows
        setLiabilities(rows)
        setRefreshing(false)
      } catch (err) {
        if (!cancelled) {
          setRefreshing(false)
          setState({
            status: 'error',
            message: err instanceof Error ? err.message : String(err),
          })
        }
      }
    })()
    return () => {
      cancelled = true
    }
  }, [reloadKey])

  useEffect(() => {
    if (!liabilities) return
    dataSource.replaceData(toListItems(liabilities, formatRM))
    setState({ status: 'ready', count: liabilities.length })
    // formatRM reads hideAmounts from the hook, so a flip rebuilds the rows.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dataSource, liabilities, hideAmounts])

  const reload = () => setReloadKey((k) => k + 1)

  return (
    <ScreenFrame
      title="My Liabilities"
      onBack={goBack}
      right={
        <>
          <IconButton
            icon={hideAmounts ? 'eye-off-outline' : 'eye-outline'}
            label={hideAmounts ? 'Show amounts' : 'Hide amounts'}
            onPress={() => setHideAmounts(!hideAmounts)}
          />
          <PageAddButton label="Add commitment" onPress={() => setShowLiabilitySheet(true)} />
        </>
      }
    >
      {state.status === 'loading' ? (
        <ScrollView layout={{ flex: 1 }}>
          <ScrollViewContent layout={{ paddingHorizontal: CONTENT_INSET, paddingTop: 8, paddingBottom: 40 }}>
            <LoadingRows count={4} />
          </ScrollViewContent>
        </ScrollView>
      ) : state.status === 'error' ? (
        <ScrollView layout={{ flex: 1 }}>
          <ScrollViewContent layout={{ paddingHorizontal: CONTENT_INSET, paddingTop: 8, paddingBottom: 40 }}>
            <ErrorState message={state.message} onRetry={reload} />
          </ScrollViewContent>
        </ScrollView>
      ) : state.count === 0 ? (
        <ScrollView layout={{ flex: 1 }}>
          <ScrollViewContent layout={{ paddingHorizontal: CONTENT_INSET, paddingTop: 8, paddingBottom: 40 }}>
            <EmptyState
              title="No liabilities yet"
              body="Debts and monthly commitments you add will appear here."
              actionLabel="Add a liability"
              onAction={() => setShowLiabilitySheet(true)}
            />
          </ScrollViewContent>
        </ScrollView>
      ) : (
        <List
          dataSource={dataSource}
          renderers={renderers}
          estimatedItemSize={120}
          contentPadding={{ top: 8, right: CONTENT_INSET, bottom: 8, left: CONTENT_INSET }}
          layout={{ flex: 1 }}
          refreshControl={{
            refreshing,
            tintColor: palette.verdigrisLt,
            onRefresh: () => {
              setRefreshing(true)
              setReloadKey((k) => k + 1)
            },
          }}
        />
      )}

      <LiabilitySheet
        visible={showLiabilitySheet}
        onClose={() => setShowLiabilitySheet(false)}
        onSaved={reload}
      />
      <PayNowSheet
        visible={payTarget != null}
        liability={payTarget}
        onClose={() => setPayTarget(null)}
        onSaved={reload}
      />
    </ScreenFrame>
  )
}
