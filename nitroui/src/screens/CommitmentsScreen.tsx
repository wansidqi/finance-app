import { useMemo, useRef, useState } from 'react'
import { ScrollViewContent, TapGestureRecognizer, View, useKeyboardInset } from 'nitro-ui-renderer'
import { AnimatePresence, MotionView } from 'nitro-motion/react'
import { AppText } from '../components/silver/app-text'
import { ErrorState } from '../components/silver/screen-state'
import { EngravedBar } from '../components/silver/engraved-bar'
import { HeroCard } from '../components/silver/hero-card'
import { IconButton } from '../components/silver/icon-button'
import { MoneyInput } from '../components/silver/money-input'
import { PageAddButton } from '../components/silver/page-add'
import { Plate } from '../components/silver/plate'
import { PullRefreshScroll } from '../components/silver/pull-refresh'
import { ScreenFrame, DOCK_CLEARANCE } from '../components/silver/screen-frame'
import { Seal } from '../components/silver/seal'
import { SilverButton } from '../components/silver/silver-button'
import { SilverIcon } from '../components/silver/silver-icon'
import { VerdictFigure } from '../components/silver/verdict-figure'
import { DismissKeyboard } from '../components/silver/dismiss-keyboard'
import { ErrorModal } from '../components/modal/error-modal'
import { useErrorModal } from '../components/modal/useErrorModal'
import { LiabilitySheet } from '../components/liability/liability-sheet'
import { PayFromDropdown } from '../components/liability/pay-from'
import { LiabilitySkeletonLoader } from '../components/liability/skeleton-loader'
import { MonthlyChecklist } from '../components/commitments/monthly-checklist'
import { CONTENT_INSET, palette } from '../constants/palette'
import { duration, easeOut, haptic } from '../constants/motion'
import { useFormatRM } from '../hooks/use-format-rm'
import { goBack, navigateToLiabilityDetail } from '../hooks/use-destination-nav'
import { effectiveMonthlyPayment, type LiabilityInterface } from '../interface/liability'
import { useQueryClient } from '@tanstack/react-query'
import { useGetLiabilities, usePayLiability, useUpdateLiabilityById } from '../services/liability'

// Pixel port of mobile/components/liability/index.tsx ("My Liabilities"):
// ScreenFrame + HeroCard, then Debts / Commitments sections, each ONE plate
// (16px vertical padding) of MeasureRows — name/amount line, status/distance
// line, 10px bar on a plateHi track over a shared section scale (max x 1.15) —
// with the gold "Make payment" link under each payable row expanding the
// inline pay form (Pay from + amount + Pay Now, collapses after paying;
// only one form open at a time). Loading uses the shaped
// LiabilitySkeletonLoader, as mobile.
//
// Divergences:
// - The screen-level error state (ErrorState + retry) is a nitro addition;
//   mobile has none (a failed load falls through to its empty plate).
// - Row entrance animations (FadeIn stagger) have no renderer equivalent
//   and are dropped; the gold link has no underline for the same reason
//   (no renderer underline prop). The pay-form expand/collapse animates as
//   a fade/slide via AnimatePresence (mobile's LinearTransition height
//   tween has no equivalent — the container height snaps when the exit
//   fade completes).
// - The amount box is fixed at 48pt tall (no vertical padding): the native
//   input's intrinsic 44pt height plus py-8 inflated it to 62pt next to
//   the 48pt Pay Now button.
// - Keyboard: useKeyboardInset bottom padding stands in for mobile's
//   KeyboardAvoidingView; DismissKeyboard covers tap-empty dismiss (drag
//   dismiss has no renderer ScrollView equivalent).
// - Make payment is always offered, even with no monthly payment set: the
//   amount then defaults to the total balance, and the pay-from choice is
//   saved as soon as it changes (mobile only persists it on payment).

const isCommitmentOf = (l: LiabilityInterface): boolean =>
  l.category?.toString().toUpperCase() === 'COMMITMENT'

// A debt with no months left is due (mirrors mobile).
const isDueDebt = (l: LiabilityInterface): boolean =>
  !isCommitmentOf(l) && (l.remaining_month ?? 0) <= 0

const PAY_LINK_H = 44 // mobile min-h-11

/** Mobile inline-pay amount box look: 48pt tall (matching Pay Now), radius 12, ink-soft border on ground, px 12. Fixed height with no vertical padding — the native input is 44pt intrinsic, so py-8 would inflate the box to 62pt beside the 48pt button. */
const INPUT_BOX_LAYOUT = {
  height: 48,
  flexDirection: 'row',
  alignItems: 'center',
  borderWidth: 1,
  paddingHorizontal: 12,
} as const
const INPUT_BOX_STYLE = { background: palette.ground, borderColor: palette.inkSoft, cornerRadius: 12 } as const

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
  // No monthly payment set: falls back to the total balance (payable in full).
  const monthly = effectiveMonthlyPayment(l)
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
    // Always offer Make payment — with no monthly payment set, the amount
    // defaults to the total balance (see LiabilityRow's amount seed).
    showPayLink: true,
  }
}

/** One liability row inside a section plate (mobile LiabilityListItem). */
function LiabilityRow({
  data: d,
  liability,
  formatRM,
  isLast,
  payOpen,
  onTogglePay,
  onError,
  onOpen,
}: {
  data: LiabilityData
  liability: LiabilityInterface
  formatRM: FormatRM
  isLast: boolean
  payOpen: boolean
  onTogglePay: () => void
  onError: (error: unknown) => void
  onOpen: () => void
}) {
  const openRef = useRef(onOpen)
  openRef.current = onOpen
  const tap = useMemo(() => {
    const recognizer = new TapGestureRecognizer()
    recognizer.onTap = () => openRef.current()
    return recognizer
  }, [])

  // Inline pay form state (mobile LiabilityListItem, seeded at mount).
  // No monthly payment set: default the amount to the total balance. The
  // helper also caps a debt at the balance left, so a stale RM300 monthly on
  // a RM100 debt seeds RM100 (never an overpayment).
  const effectiveMonthly = effectiveMonthlyPayment(liability)
  const [paymentAmount, setPaymentAmount] = useState(effectiveMonthly > 0 ? effectiveMonthly.toString() : '')
  const [isPaying, setIsPaying] = useState(false)
  const [payFrom, setPayFrom] = useState<number | null | undefined>(liability.pay_from_asset_id ?? undefined)
  const payMutation = usePayLiability(liability.id)
  const updateMutation = useUpdateLiabilityById(liability.id)

  const toggleRef = useRef(onTogglePay)
  toggleRef.current = onTogglePay
  const payingRef = useRef(isPaying)
  payingRef.current = isPaying
  const payLinkTap = useMemo(() => {
    const recognizer = new TapGestureRecognizer()
    recognizer.onTap = () => {
      if (!payingRef.current) toggleRef.current()
    }
    return recognizer
  }, [])

  const handlePay = async () => {
    const parsedAmount = Number(paymentAmount)
    if (!parsedAmount || parsedAmount <= 0) return
    // Product rule: a debt payment can never exceed the balance left. Auto-cap
    // (do not reject) and show the capped value in the field; commitments have
    // no balance and are never capped.
    let amount = parsedAmount
    const isDebt = !isCommitmentOf(liability)
    const balance = liability.total_balance ?? 0
    if (isDebt && balance > 0 && amount > balance) {
      amount = Math.round(balance * 100) / 100
      setPaymentAmount(String(amount))
    }

    try {
      setIsPaying(true)
      if (payFrom === undefined) return
      await payMutation.mutateAsync({ amount, assetId: payFrom })
      // Reset to the cap-aware suggestion for the balance left after this
      // payment. For commitments (balance 0) the helper returns the stored
      // monthly, matching the previous reset.
      const left = Math.max(0, (liability.total_balance ?? 0) - amount)
      const next = effectiveMonthlyPayment({ ...liability, total_balance: left })
      setPaymentAmount(next > 0 ? String(next) : '')
      haptic.success()
      if (payOpen) onTogglePay()
    } catch (err) {
      haptic.error()
      onError({ message: err instanceof Error ? err.message : 'Payment failed' })
    } finally {
      setIsPaying(false)
    }
  }

  // Save the pay-from choice as soon as it changes, without waiting for a
  // payment; revert the selection if the save fails.
  const handlePayFromChange = (value: number | null) => {
    const previous = payFrom
    setPayFrom(value)
    void updateMutation
      .mutateAsync({ id: liability.id, data: { pay_from_asset_id: value } })
      .catch((err) => {
        haptic.error()
        onError({ message: err instanceof Error ? err.message : 'Could not save the pay-from account' })
        setPayFrom(previous)
      })
  }

  const payDisabled = isPaying || !Number(paymentAmount) || payFrom === undefined
  // Quiet note when the stored monthly would overpay the remaining balance.
  const showCapHint =
    !isCommitmentOf(liability) &&
    (liability.total_balance ?? 0) > 0 &&
    (liability.monthly_payment ?? 0) > (liability.total_balance ?? 0)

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
        <View layout={{ minHeight: PAY_LINK_H, alignItems: 'flex-start', justifyContent: 'center' }} gestureRecognizers={[payLinkTap]}>
          <AppText fontWeight="semibold" fontSize={15} lineHeight={20} color={palette.gold} numberOfLines={1} iosRenderer="core-text">
            {payOpen ? 'Hide' : 'Make payment'}
          </AppText>
        </View>
      ) : null}
      <AnimatePresence>
        {d.showPayLink && payOpen ? (
          <MotionView
            key="pay-form"
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ type: 'timing', durationMs: duration.base, easing: easeOut }}
            layout={{ marginBottom: 8, gap: 8 }}
          >
            <PayFromDropdown value={payFrom} onChange={handlePayFromChange} />
            <View layout={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <View layout={{ ...INPUT_BOX_LAYOUT, flex: 1 }} style={INPUT_BOX_STYLE}>
                <MoneyInput
                  placeholder="Amount (RM)"
                  value={paymentAmount}
                  onChangeText={setPaymentAmount}
                  editable={!isPaying}
                  layout={{ flex: 1 }}
                />
              </View>
              <SilverButton
                label={isPaying ? 'Paying...' : 'Pay Now'}
                variant="primary"
                disabled={payDisabled}
                onPress={() => handlePay()}
              />
            </View>
            {showCapHint ? (
              <AppText fontSize={12} lineHeight={16} color={palette.inkSoft} numberOfLines={1} iosRenderer="core-text">
                {`Capped at ${formatRM(liability.total_balance ?? 0, { decimals: true })} left`}
              </AppText>
            ) : null}
          </MotionView>
        ) : null}
      </AnimatePresence>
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
  const { error, isVisible, hideError, showError } = useErrorModal()
  const queryClient = useQueryClient()
  const keyboardInset = useKeyboardInset()
  const liabilitiesQuery = useGetLiabilities()
  const [showLiabilitySheet, setShowLiabilitySheet] = useState(false)
  // Only one pay form is open at a time (mobile).
  const [payOpenId, setPayOpenId] = useState<number | null>(null)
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
    .sort((a, b) => effectiveMonthlyPayment(b) - effectiveMonthlyPayment(a))
  const totalDebt = debts.reduce((sum, l) => sum + (l.total_balance ?? 0), 0)
  const totalMonthly = liabilities.reduce((sum, l) => sum + effectiveMonthlyPayment(l), 0)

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
              liability={l}
              formatRM={formatRM}
              isLast={i === rows.length - 1}
              payOpen={payOpenId === l.id}
              onTogglePay={() => setPayOpenId(payOpenId === l.id ? null : l.id)}
              onError={showError}
              onOpen={() => navigateToLiabilityDetail(l.id)}
            />
          ))}
        </Plate>
      </>
    )
  }

  // Mutations already invalidate ["liabilities"] on success (mobile parity); the
  // sheet's onSaved callback calls this harmlessly, as before.
  const reload = () => {
    void queryClient.invalidateQueries({ queryKey: ['liabilities'] })
  }
  const retry = () => {
    void queryClient.resetQueries({ queryKey: ['liabilities'] })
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
      <DismissKeyboard layout={{ flex: 1 }}>
        <PullRefreshScroll onRefresh={() => liabilitiesQuery.refetch()}>
          <ScrollViewContent layout={{ paddingHorizontal: CONTENT_INSET, paddingTop: 8, paddingBottom: DOCK_CLEARANCE + keyboardInset }}>
            {state.status === 'loading' ? (
              <LiabilitySkeletonLoader />
            ) : state.status === 'error' ? (
              <ErrorState message={state.message} onRetry={retry} />
            ) : state.count === 0 ? (
              <Plate>
                <AppText fontSize={15} lineHeight={22} color={palette.inkSoft}>
                  No liabilities yet. Debts and monthly commitments you add will appear here.
                </AppText>
                <View layout={{ marginTop: 12 }}>
                  <SilverButton label="Add a liability" variant="secondary" onPress={() => setShowLiabilitySheet(true)} />
                </View>
              </Plate>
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
                {liabilities.length > 0 ? (
                  <MonthlyChecklist
                    liabilities={liabilities}
                    formatRM={formatRM}
                    payOpenId={payOpenId}
                    onTogglePay={(id) => setPayOpenId((open) => (open === id ? null : id))}
                    onError={showError}
                  />
                ) : null}
                {renderSection('Debts', formatRM(debts.reduce((s, l) => s + (l.total_balance ?? 0), 0), { decimals: true }), debts, (l) => l.total_balance ?? 0)}
                {renderSection(
                  'Commitments',
                  `${formatRM(commitments.reduce((s, l) => s + effectiveMonthlyPayment(l), 0), { decimals: true })}/month`,
                  commitments,
                  (l) => effectiveMonthlyPayment(l),
                )}
              </>
            )}
          </ScrollViewContent>
        </PullRefreshScroll>
      </DismissKeyboard>

      <LiabilitySheet
        visible={showLiabilitySheet}
        onClose={() => setShowLiabilitySheet(false)}
        onSaved={reload}
      />
      {/* After the scroll content: sibling order paints the overlay above it. */}
      <ErrorModal visible={isVisible} error={error} onClose={hideError} />
    </ScreenFrame>
  )
}
