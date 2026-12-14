import { useMemo, useRef, useState } from 'react'
import { ScrollViewContent, TapGestureRecognizer, View } from 'nitro-ui-renderer'
import { AppText } from '../components/silver/app-text'
import { EmptyState, ErrorState, LoadingRows } from '../components/silver/screen-state'
import { EngravedBar } from '../components/silver/engraved-bar'
import { HeroCard } from '../components/silver/hero-card'
import { IconButton } from '../components/silver/icon-button'
import { PageAddButton } from '../components/silver/page-add'
import { Plate } from '../components/silver/plate'
import { PullRefreshScroll } from '../components/silver/pull-refresh'
import { ScreenFrame, DOCK_CLEARANCE } from '../components/silver/screen-frame'
import { Seal } from '../components/silver/seal'
import { SilverIcon } from '../components/silver/silver-icon'
import { VerdictFigure } from '../components/silver/verdict-figure'
import { LiabilitySheet } from '../components/liability/liability-sheet'
import { PayNowSheet } from '../components/liability/pay-now-sheet'
import { CONTENT_INSET, palette } from '../constants/palette'
import { useFormatRM } from '../hooks/use-format-rm'
import { goBack, navigateToLiabilityDetail } from '../hooks/use-destination-nav'
import type { LiabilityInterface } from '../interface/liability'
import { useQueryClient } from '@tanstack/react-query'
import { useGetLiabilities } from '../services/liability'

// Pixel-exact port of mobile/components/liability/index.tsx ("My Liabilities"):
// ScreenFrame + HeroCard, then Debts / Commitments sections, each ONE plate
// (16px vertical padding) of MeasureRows — name/amount line, status/distance
// line, 10px bar on a plateHi track over a shared section scale (max x 1.15) —
// with the gold "Make payment" link under each payable row.
//
// Rendered as a ScrollView of real Plates (as mobile) rather than List-cell
// plate segments: the segment version showed seams/gaps between rows and
// its 8pt bottom padding left the last rows trapped under the dock in tab
// mode (mobile pads with DOCK_CLEARANCE, as here).
// Divergence kept from the List version: the gold link opens nitro's
// PayNowSheet instead of mobile's inline pay form (MoneyInput + dropdown);
// the link itself is mobile's (semibold 15/20 gold, 44px hit area; the
// renderer has no underline, so the underline is dropped). Pull-to-refresh
// uses the shared custom wrapper (mobile has none; List's native PTR is
// gone with the List).

const isCommitmentOf = (l: LiabilityInterface): boolean =>
  l.category?.toString().toUpperCase() === 'COMMITMENT'

// A debt with no months left is due (mirrors mobile).
const isDueDebt = (l: LiabilityInterface): boolean =>
  !isCommitmentOf(l) && (l.remaining_month ?? 0) <= 0

const PAY_LINK_H = 44 // mobile min-h-11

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
}

type FormatRM = (value: number, options?: { decimals?: boolean; alwaysShow?: boolean }) => string

function toRow(l: LiabilityInterface, formatRM: FormatRM, barPercent: number): LiabilityData {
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
  }
}

/** One liability row inside a section plate (mobile MeasureRow + pay link). */
function LiabilityRow({
  data: d,
  isLast,
  onOpen,
  onPay,
}: {
  data: LiabilityData
  isLast: boolean
  onOpen: () => void
  onPay: () => void
}) {
  const openRef = useRef(onOpen)
  openRef.current = onOpen
  const payRef = useRef(onPay)
  payRef.current = onPay
  const tap = useMemo(() => {
    const recognizer = new TapGestureRecognizer()
    recognizer.onTap = () => openRef.current()
    return recognizer
  }, [])
  const payTap = useMemo(() => {
    const recognizer = new TapGestureRecognizer()
    recognizer.onTap = () => payRef.current()
    return recognizer
  }, [])

  return (
    <View>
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
              <AppText fontSize={12} lineHeight={16} color={palette.inkSoft} numberOfLines={1} iosRenderer="core-text">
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
      {!isLast ? <View layout={{ height: 1 }} style={{ background: palette.hairlineSoft }} /> : null}
    </View>
  )
}

type LoadState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; count: number }

export function CommitmentsScreen() {
  const { formatRM, hideAmounts, setHideAmounts } = useFormatRM()
  const queryClient = useQueryClient()
  const liabilitiesQuery = useGetLiabilities()
  const [showLiabilitySheet, setShowLiabilitySheet] = useState(false)
  const [payTarget, setPayTarget] = useState<LiabilityInterface | null>(null)
  // Raw (unmasked) liabilities from the query; row + hero labels are
  // (re)derived through formatRM whenever the hide-amounts toggle flips, so
  // masking needs no refetch (mobile useFormatRM semantics).
  const liabilities = liabilitiesQuery.data ?? []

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

  const renderSection = (title: string, totalLabel: string, rows: LiabilityInterface[], valueOf: (l: LiabilityInterface) => number) => {
    if (rows.length === 0) return null
    const max = Math.max(1, ...rows.map(valueOf)) * 1.15
    return (
      <>
        <View layout={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', paddingTop: 28, paddingBottom: 8 }}>
          <AppText fontWeight="semibold" fontSize={17} lineHeight={24} color={palette.inkBright} numberOfLines={1} iosRenderer="core-text">
            {title}
          </AppText>
          <AppText fontWeight="semibold" fontSize={13} lineHeight={20} color={palette.inkSoft} numberOfLines={1} iosRenderer="core-text">
            {totalLabel}
          </AppText>
        </View>
        <Plate>
          {rows.map((l, i) => (
            <LiabilityRow
              key={l.id}
              data={toRow(l, formatRM, (valueOf(l) / max) * 100)}
              isLast={i === rows.length - 1}
              onOpen={() => navigateToLiabilityDetail(l.id)}
              onPay={() => setPayTarget(l)}
            />
          ))}
        </Plate>
      </>
    )
  }

  // Mutations already invalidate ["liabilities"] on success (mobile parity);
  // the sheets' onSaved callbacks call this harmlessly, as before.
  const reload = () => {
    void queryClient.invalidateQueries({ queryKey: ['liabilities'] })
  }
  const retry = () => {
    void queryClient.resetQueries()
  }

  const state: LoadState = liabilitiesQuery.isError
    ? {
        status: 'error',
        message:
          liabilitiesQuery.error instanceof Error ? liabilitiesQuery.error.message : String(liabilitiesQuery.error),
      }
    : liabilitiesQuery.isPending
      ? { status: 'loading' }
      : { status: 'ready', count: liabilities.length }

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
      <PullRefreshScroll onRefresh={() => liabilitiesQuery.refetch()}>
        <ScrollViewContent layout={{ paddingHorizontal: CONTENT_INSET, paddingTop: 8, paddingBottom: DOCK_CLEARANCE }}>
          {state.status === 'loading' ? (
            <LoadingRows count={4} />
          ) : state.status === 'error' ? (
            <ErrorState message={state.message} onRetry={retry} />
          ) : state.count === 0 ? (
            <EmptyState
              title="No liabilities yet"
              body="Debts and monthly commitments you add will appear here."
              actionLabel="Add a liability"
              onAction={() => setShowLiabilitySheet(true)}
            />
          ) : (
            <>
              <HeroCard>
                <AppText fontWeight="medium" fontSize={14} lineHeight={20} color={palette.ink} numberOfLines={1} iosRenderer="core-text">
                  Total debt
                </AppText>
                <View layout={{ marginTop: 4 }}>
                  <VerdictFigure amount={formatRM(totalDebt, { decimals: true })} />
                </View>
                <AppText fontSize={14} lineHeight={20} color={palette.ink} layout={{ marginTop: 12 }} numberOfLines={1} iosRenderer="core-text">
                  {`${formatRM(totalMonthly, { decimals: true })} a month across ${liabilities.length} ${
                    liabilities.length === 1 ? 'liability' : 'liabilities'
                  }`}
                </AppText>
              </HeroCard>
              {renderSection('Debts', formatRM(debts.reduce((s, l) => s + (l.total_balance ?? 0), 0), { decimals: true }), debts, (l) => l.total_balance ?? 0)}
              {renderSection(
                'Commitments',
                `${formatRM(commitments.reduce((s, l) => s + (l.monthly_payment ?? 0), 0), { decimals: true })}/month`,
                commitments,
                (l) => l.monthly_payment ?? 0,
              )}
            </>
          )}
        </ScrollViewContent>
      </PullRefreshScroll>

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
