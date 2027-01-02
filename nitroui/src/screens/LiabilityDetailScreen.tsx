import { useEffect, useMemo, useRef, useState } from 'react'
import { ScrollView, ScrollViewContent, TapGestureRecognizer, TextInput, View, useKeyboardInset } from 'nitro-ui-renderer'
import { AnimatePresence, MotionView } from 'nitro-motion/react'
import { AppText } from '../components/silver/app-text'
import { ErrorState } from '../components/silver/screen-state'
import { EngravedBar } from '../components/silver/engraved-bar'
import { HeroCard } from '../components/silver/hero-card'
import { IconButton } from '../components/silver/icon-button'
import { MoneyInput } from '../components/silver/money-input'
import { Plate } from '../components/silver/plate'
import { ScreenFrame } from '../components/silver/screen-frame'
import { SilverButton } from '../components/silver/silver-button'
import { SilverIcon } from '../components/silver/silver-icon'
import { VerdictFigure } from '../components/silver/verdict-figure'
import { DateField } from '../components/silver/date-field'
import { DismissKeyboard } from '../components/silver/dismiss-keyboard'
import { ConfirmDeleteModal } from '../components/modal/confirm-delete-modal'
import { ErrorModal } from '../components/modal/error-modal'
import { useErrorModal } from '../components/modal/useErrorModal'
import { PayFromDropdown } from '../components/liability/pay-from'
import { LiabilityDetailSkeletonLoader } from '../components/liability/detail-skeleton-loader'
import { CONTENT_INSET, palette } from '../constants/palette'
import { duration, easeOut, haptic } from '../constants/motion'
import { useFormatRM } from '../hooks/use-format-rm'
import { goBack } from '../hooks/use-destination-nav'
import { effectiveMonthlyPayment, type LiabilityInterface } from '../interface/liability'
import { today } from '../local/recurring-service'
import { useQueryClient } from '@tanstack/react-query'
import { useDeleteLiability, useGetLiabilitiesById, usePayLiability, useUpdateLiabilityById } from '../services/liability'

// Pixel port of mobile app/liability/[id].tsx (page + LiabilityCard),
// including the Dec 8 inline flows: in-plate edit mode (category chips,
// name / total-balance / monthly-payment inputs, reminder chips + date
// field, Cancel/Save), and the inline make-payment form (Pay from required
// and remembered, amount + Pay Now two-row layout, collapses to "Make
// another payment" after paying, works on commitments too). Loading uses
// the shaped LiabilityDetailSkeletonLoader, as mobile.
//
// Divergences:
// - No monthly payment set (0): the pay amount and displayed monthly payment
//   default to the total balance (effectiveMonthlyPayment), while the edit
//   monthly-payment field stays blank so saving never turns that derived
//   amount into an explicit monthly_payment; the pay-from choice is saved as
//   soon as it changes — mobile only persists it when a payment is made.
// - Edit fields are (re)seeded when entering edit mode; mobile seeds them
//   once at mount, which can resurrect pre-payment balances and stale
//   drafts. Payment amount / pay-from keep mobile's seed-once semantics
//   (amount resets to the monthly payment after a successful pay).
// - Category is saved lowercase ("debt"/"commitment", the nitro sheet
//   convention) instead of mobile's chip values ("DEBT"/"COMMITMENT");
//   every reader compares case-insensitively. Save has no validation,
//   as mobile (blank name / null balance / 0 monthly save as-is).
// - Reminder dates are stored as YYYY-MM-DD (the nitro LiabilitySheet
//   convention) instead of mobile's UTC-midnight ISO timestamp; the
//   displayed day is formatted en-GB 2-digit in UTC, matching mobile's
//   shown day ("05 Jan 2026").
// - Error state (ErrorState + retry) is a nitro addition; mobile has none
//   (a failed load reads as "Liability not found" there). Not-found keeps
//   mobile's centred plain line and drops the eye toggle, as mobile.
// - Keyboard: useKeyboardInset bottom padding stands in for mobile's
//   KeyboardAvoidingView, and DismissKeyboard covers tap-empty dismiss;
//   drag-to-dismiss has no renderer ScrollView equivalent.
// - Animations dropped: mobile's edit opacity tween (a 1→1 no-op), the
//   settled-line FadeIn, and the repayment bar's animate-on-mount. The
//   pay-form collapse/expand animates as a fade/slide (AnimatePresence):
//   on collapse the form fades out, then "Make another payment" takes its
//   place (no height tween exists in the renderer, so the plate height
//   snaps when the exit completes — nothing sits below it here).
// - Amount/input boxes are fixed at 48pt tall with no vertical padding:
//   the native input's intrinsic 44pt height plus py-8 inflated them to
//   62pt next to the 48pt Pay Now button.
// - TextInput/MoneyInput font and placeholder styling use renderer
//   defaults (no font/color props exist), as in the other nitro forms.
// - Delete pops back via useDeleteLiability's onSuccess, exactly as
//   mobile's identical service hook does (its in-component router.back()
//   is commented out there too).

const CATEGORIES = ['DEBT', 'COMMITMENT'] as const
type CategoryChip = (typeof CATEGORIES)[number]

const isCommitmentOf = (l: LiabilityInterface): boolean =>
  l.category?.toString().toUpperCase() === 'COMMITMENT'

/** Mobile detail inputClass box: 48pt tall, radius 12, ink-soft border on ground, px 12. Fixed height with no vertical padding — the native input is 44pt intrinsic, so py-8 would inflate the box to 62pt beside the 48pt button. */
const INPUT_BOX_LAYOUT = {
  height: 48,
  flexDirection: 'row',
  alignItems: 'center',
  borderWidth: 1,
  paddingHorizontal: 12,
} as const
const INPUT_BOX_STYLE = { background: palette.ground, borderColor: palette.inkSoft, cornerRadius: 12 } as const

function Rule() {
  return <View layout={{ height: 1 }} style={{ background: palette.hairlineSoft }} />
}

/** "2026-01-05…" -> "05 Jan 2026" (mobile's en-GB reminder display, by stored UTC day). */
function formatReminderDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.slice(0, 10))
  if (!m) return iso
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])))
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' })
}

/** Mobile detail chip: 44px pill, verdigris-lt border + verdigris-deep fill when selected. */
function Chip({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  const latest = useRef(onPress)
  latest.current = onPress
  const tap = useMemo(() => {
    const recognizer = new TapGestureRecognizer()
    recognizer.onTap = () => latest.current()
    return recognizer
  }, [])
  return (
    <View
      layout={{ minHeight: 44, flex: 1, alignItems: 'center', justifyContent: 'center', borderWidth: 1, paddingHorizontal: 16 }}
      style={{
        borderColor: selected ? palette.verdigrisLt : palette.inkSoft,
        background: selected ? palette.verdigrisDeep : 'transparent',
        cornerRadius: 999,
      }}
      gestureRecognizers={[tap]}
    >
      <AppText fontWeight={selected ? 'semibold' : 'regular'} fontSize={14} lineHeight={20} color={selected ? palette.inkBright : palette.ink} textAlign="center" numberOfLines={1} iosRenderer="core-text">
        {label}
      </AppText>
    </View>
  )
}

/** 44x44 icon pressable (mobile's pencil/checkmark/trash header buttons). */
function IconTap({ name, size, color, label, disabled, onPress }: { name: string; size: number; color: string; label: string; disabled?: boolean; onPress: () => void }) {
  void label
  const latest = useRef({ onPress, disabled })
  latest.current = { onPress, disabled }
  const tap = useMemo(() => {
    const recognizer = new TapGestureRecognizer()
    recognizer.onTap = () => {
      if (!latest.current.disabled) latest.current.onPress()
    }
    return recognizer
  }, [])
  return (
    <View
      layout={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', marginLeft: 4 }}
      style={{ opacity: disabled ? 0.4 : 1 }}
      gestureRecognizers={[tap]}
    >
      <SilverIcon name={name} size={size} color={color} />
    </View>
  )
}

type LoadState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'not-found' }
  | { status: 'ready'; liability: LiabilityInterface }

export function LiabilityDetailScreen({ route }: { route: { params: { id: string } } }) {
  const { formatRM, hideAmounts, setHideAmounts } = useFormatRM()
  const { error, isVisible, hideError, showError } = useErrorModal()
  const queryClient = useQueryClient()
  const keyboardInset = useKeyboardInset()

  // Mobile parses with Number(id); empty/NaN/non-finite ids are not found.
  const rawId = route.params?.id ?? ''
  const liabilityId = Number(rawId)
  const idValid = rawId.trim().length > 0 && Number.isFinite(liabilityId)

  // Invalid ids query id 0 (never a real liability) and are forced to
  // not-found below, so the hook still runs unconditionally.
  const liabilityQuery = useGetLiabilitiesById(idValid ? liabilityId : 0)
  const deleteMutation = useDeleteLiability(liabilityId)
  const updateMutation = useUpdateLiabilityById(liabilityId)
  const payMutation = usePayLiability(liabilityId)

  const state: LoadState = !idValid
    ? { status: 'not-found' }
    : liabilityQuery.isError
      ? {
          status: 'error',
          message:
            liabilityQuery.error instanceof Error ? liabilityQuery.error.message : String(liabilityQuery.error),
        }
      : liabilityQuery.isPending || liabilityQuery.data === undefined
        ? { status: 'loading' }
        : liabilityQuery.data == null
          ? { status: 'not-found' }
          : { status: 'ready', liability: liabilityQuery.data }

  const readyLiability = state.status === 'ready' ? state.liability : null

  // Card state (mobile LiabilityCard): seeded once when the liability first
  // loads; edit fields additionally reseed on entering edit mode (above).
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [previewSkeleton, setPreviewSkeleton] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [settledMsg, setSettledMsg] = useState<string | null>(null)
  const [isEdit, setIsEdit] = useState(false)
  const [editCategory, setEditCategory] = useState<CategoryChip>('DEBT')
  const [editName, setEditName] = useState('')
  const [editSeedKey, setEditSeedKey] = useState(0)
  const [totalBalanceText, setTotalBalanceText] = useState('')
  const [monthlyPaymentText, setMonthlyPaymentText] = useState('')
  const [reminderEnabled, setReminderEnabled] = useState(false)
  const [reminderDate, setReminderDate] = useState(today())
  const [paymentAmount, setPaymentAmount] = useState('')
  const [isPaying, setIsPaying] = useState(false)
  const [showPay, setShowPay] = useState(true)
  // "Make another payment" appears only once the pay form's exit fade has
  // completed (AnimatePresence onExitComplete), so the two never stack.
  const [showPayAgain, setShowPayAgain] = useState(false)
  const [payFrom, setPayFrom] = useState<number | null | undefined>(undefined)
  const seededRef = useRef(false)

  const seedEditFields = (l: LiabilityInterface) => {
    setEditCategory(isCommitmentOf(l) ? 'COMMITMENT' : 'DEBT')
    setEditName(l.name)
    setTotalBalanceText(l.total_balance?.toString() ?? '')
    // No monthly payment set (0): leave the field blank so it keeps following
    // the total balance instead of freezing the derived amount on save. A
    // stored monthly larger than the balance left is capped in the seed so the
    // edit form never displays an impossible overpaying number.
    const seedBalance = l.total_balance ?? 0
    const rawMonthly = l.monthly_payment ?? 0
    const cappedMonthly =
      !isCommitmentOf(l) && seedBalance > 0 && rawMonthly > seedBalance ? seedBalance : rawMonthly
    setMonthlyPaymentText(cappedMonthly > 0 ? cappedMonthly.toString() : '')
    setReminderEnabled(!!l.reminder_due_date)
    setReminderDate(l.reminder_due_date ? String(l.reminder_due_date).slice(0, 10) : today())
    setEditSeedKey((k) => k + 1)
  }

  useEffect(() => {
    if (!readyLiability || seededRef.current) return
    seededRef.current = true
    // No monthly payment set: default the amount to the total balance. The
    // helper caps debts at the balance left (a stale RM300 monthly on a RM100
    // debt seeds RM100); commitments keep their stored monthly.
    const effectiveMonthly = effectiveMonthlyPayment(readyLiability)
    setPaymentAmount(effectiveMonthly > 0 ? effectiveMonthly.toString() : '')
    setPayFrom(readyLiability.pay_from_asset_id ?? undefined)
    seedEditFields(readyLiability)
    // seedEditFields reads only its argument; run once per first load.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [readyLiability])

  useEffect(() => {
    if (!settledMsg) return
    const t = setTimeout(() => setSettledMsg(null), 2500)
    return () => clearTimeout(t)
  }, [settledMsg])

  const settledOnce = (msg: string) => {
    haptic.success()
    setSettledMsg(msg)
  }

  const retry = () => {
    void queryClient.resetQueries({ queryKey: [`liabilities/${liabilityId}`] })
  }

  const toggleEdit = () => {
    if (!isEdit && readyLiability) seedEditFields(readyLiability)
    setIsEdit(!isEdit)
  }

  const handlePay = async (amount: number) => {
    if (!amount || amount <= 0) return
    // Product rule: a debt payment can never exceed the balance left. Auto-cap
    // (do not reject) and show the capped value; commitments have no balance.
    let paidAmount = amount
    const payLiability = readyLiability
    const payBalance = payLiability?.total_balance ?? 0
    if (payLiability && !isCommitmentOf(payLiability) && payBalance > 0 && paidAmount > payBalance) {
      paidAmount = Math.round(payBalance * 100) / 100
      setPaymentAmount(String(paidAmount))
    }

    try {
      setIsPaying(true)
      if (payFrom === undefined) return
      await payMutation.mutateAsync({ amount: paidAmount, assetId: payFrom })
      // Reset to the cap-aware suggestion for the balance left after this
      // payment. For commitments (balance 0) the helper returns the stored
      // monthly, matching the previous reset.
      const left = Math.max(0, payBalance - paidAmount)
      const next = effectiveMonthlyPayment({
        monthly_payment: payLiability?.monthly_payment ?? 0,
        total_balance: left,
        category: payLiability?.category,
      })
      setPaymentAmount(next > 0 ? String(next) : '')
      setShowPay(false)
      settledOnce('Payment recorded in Activity')
    } catch (err) {
      haptic.error()
      showError({ message: err instanceof Error ? err.message : 'Payment failed' })
    } finally {
      setIsPaying(false)
    }
  }

  const handleSave = async () => {
    try {
      const category = editCategory === 'COMMITMENT' ? 'commitment' : 'debt'
      const balanceNum = totalBalanceText.trim() ? Number(totalBalanceText) : null
      let monthlyToSave = monthlyPaymentText.trim() ? Number(monthlyPaymentText) : 0
      // Product rule: a debt's monthly payment can't exceed the balance left.
      // Blank stays 0 (unset -> follows balance); only an entered excess is capped.
      if (category === 'debt' && balanceNum != null && balanceNum > 0 && monthlyToSave > balanceNum) {
        monthlyToSave = balanceNum
      }
      await updateMutation.mutateAsync({
        id: liabilityId,
        data: {
          category,
          name: editName,
          total_balance: balanceNum,
          monthly_payment: monthlyToSave,
          reminder_due_date: reminderEnabled ? reminderDate : null,
        },
      })
      setIsEdit(false)
      settledOnce('Changes saved')
    } catch (err) {
      haptic.error()
      showError({ message: err instanceof Error ? err.message : 'Unknown error' })
    }
  }

  const handleDelete = async () => {
    if (deleting || state.status !== 'ready') return
    try {
      setDeleting(true)
      // useDeleteLiability's onSuccess invalidates the liability queries and
      // pops back (nav.back(), identical in mobile's service hook).
      await deleteMutation.mutateAsync()
      haptic.success()
      setConfirmDelete(false)
    } catch (err) {
      haptic.error()
      showError({ message: err instanceof Error ? err.message : 'Delete failed' })
    } finally {
      setDeleting(false)
    }
  }

  // Save the pay-from choice as soon as it changes, without waiting for a
  // payment; revert the selection if the save fails.
  const handlePayFromChange = (value: number | null) => {
    const previous = payFrom
    setPayFrom(value)
    void updateMutation
      .mutateAsync({ id: liabilityId, data: { pay_from_asset_id: value } })
      .catch((err) => {
        haptic.error()
        showError({ message: err instanceof Error ? err.message : 'Could not save the pay-from account' })
        setPayFrom(previous)
      })
  }

  const payDisabled = isPaying || !Number(paymentAmount) || payFrom === undefined

  return (
    <ScreenFrame
      title="Liability Details"
      onBack={goBack}
      dock={false}
      devSkeleton={{ active: previewSkeleton, onToggle: () => setPreviewSkeleton((v) => !v) }}
      right={
        state.status === 'not-found' ? undefined : (
          <IconButton
            icon={hideAmounts ? 'eye-off-outline' : 'eye-outline'}
            label={hideAmounts ? 'Show amounts' : 'Hide amounts'}
            onPress={() => setHideAmounts(!hideAmounts)}
          />
        )
      }
    >
      {state.status === 'loading' || previewSkeleton ? (
        <ScrollView layout={{ flex: 1 }}>
          <ScrollViewContent layout={{ paddingHorizontal: CONTENT_INSET, paddingTop: 8, paddingBottom: 40 }}>
            <LiabilityDetailSkeletonLoader />
          </ScrollViewContent>
        </ScrollView>
      ) : state.status === 'error' ? (
        <ScrollView layout={{ flex: 1 }}>
          <ScrollViewContent layout={{ paddingHorizontal: CONTENT_INSET, paddingTop: 8, paddingBottom: 40 }}>
            <ErrorState message={state.message} onRetry={retry} />
          </ScrollViewContent>
        </ScrollView>
      ) : state.status === 'not-found' ? (
        <View layout={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 }}>
          <AppText fontSize={15} lineHeight={22} color={palette.inkSoft}>
            Liability not found
          </AppText>
        </View>
      ) : (
        <DismissKeyboard layout={{ flex: 1 }}>
          <ScrollView layout={{ flex: 1 }} showsVerticalScrollIndicator={false}>
            <ScrollViewContent layout={{ paddingHorizontal: CONTENT_INSET, paddingTop: 8, paddingBottom: 40 + keyboardInset }}>
              {(() => {
                const l = state.liability
                const isCommitment = isCommitmentOf(l)
                const balance = l.total_balance ?? 0
                // No monthly payment set: show the total balance (payable in full).
                const payment = effectiveMonthlyPayment(l)
                const monthsLeft = l.remaining_month
                // Mobile's repayment ratio: one monthly payment as a share of balance.
                const ratio = balance > 0 ? Math.min(1, Math.max(0, payment / balance)) : 0
                const pct = Math.round(ratio * 100)
                const yearsLabel = `${Math.round((monthsLeft ?? 0) / 12)} yr${(monthsLeft ?? 0) > 12 ? 's' : ''}`

                return (
                  <>
                    <HeroCard>
                      <AppText fontWeight="medium" fontSize={14} lineHeight={20} color={palette.ink} numberOfLines={1} iosRenderer="core-text">
                        {isCommitment ? 'Monthly commitment' : 'Total balance'}
                      </AppText>
                      {/* Stretch + clip so VerdictFigure always gets the full HeroCard content box its shrink estimate assumes. */}
                      <View layout={{ marginTop: 4, alignSelf: 'stretch', overflow: 'hidden' }}>
                        <VerdictFigure amount={formatRM(isCommitment ? payment : balance)} />
                      </View>
                      {isCommitment ? (
                        <AppText fontSize={14} lineHeight={20} color={palette.ink} layout={{ marginTop: 12 }} numberOfLines={2}>
                          {`${l.name}, a commitment of ${formatRM(payment)} a month`}
                        </AppText>
                      ) : monthsLeft != null ? (
                        <AppText fontSize={14} lineHeight={20} color={palette.ink} layout={{ marginTop: 12 }} numberOfLines={2}>
                          {`${l.name}, ${monthsLeft} ${monthsLeft === 1 ? 'month' : 'months'} left`}
                        </AppText>
                      ) : null}
                    </HeroCard>

                    <View layout={{ paddingTop: 24 }}>
                      {settledMsg ? (
                        <AppText fontSize={14} lineHeight={20} color={palette.verdigrisLt} layout={{ marginBottom: 12 }} numberOfLines={2}>
                          {settledMsg}
                        </AppText>
                      ) : null}
                      <Plate>
                        {/* Category + edit/delete */}
                        <View layout={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                          {isEdit ? (
                            <View layout={{ flex: 1, flexDirection: 'row', gap: 8 }}>
                              {CATEGORIES.map((item) => (
                                <Chip
                                  key={item}
                                  label={item === 'DEBT' ? 'Debt' : 'Commitment'}
                                  selected={editCategory === item}
                                  onPress={() => {
                                    haptic.select()
                                    setEditCategory(item)
                                  }}
                                />
                              ))}
                            </View>
                          ) : (
                            <AppText fontSize={14} lineHeight={20} color={palette.inkSoft} numberOfLines={1} iosRenderer="core-text">
                              {isCommitment ? 'Commitment' : 'Debt'}
                            </AppText>
                          )}
                          <View layout={{ flexDirection: 'row' }}>
                            <IconTap name={isEdit ? 'checkmark' : 'pencil'} size={20} color={palette.gold} label={isEdit ? 'Finish editing' : 'Edit liability'} onPress={toggleEdit} />
                            <IconTap name="trash-outline" size={20} color={palette.ember} label="Delete liability" onPress={() => setConfirmDelete(true)} />
                          </View>
                        </View>

                        {/* Name */}
                        <View layout={{ marginBottom: 16, marginTop: 4 }}>
                          {isEdit ? (
                            <View>
                              <AppText fontWeight="semibold" fontSize={12} lineHeight={16} color={palette.inkSoft} layout={{ marginBottom: 4 }} numberOfLines={1} iosRenderer="core-text">
                                Name
                              </AppText>
                              <View layout={INPUT_BOX_LAYOUT} style={INPUT_BOX_STYLE}>
                                <TextInput
                                  key={`name-${editSeedKey}`}
                                  defaultValue={editName}
                                  layout={{ flex: 1 }}
                                  onTextChanged={(change) => setEditName(change.text)}
                                />
                              </View>
                            </View>
                          ) : (
                            <AppText fontWeight="semibold" fontSize={15} lineHeight={20} color={palette.ink} numberOfLines={2}>
                              {l.name}
                            </AppText>
                          )}
                        </View>

                        {/* Repayment progress (debt, viewing) */}
                        {!isCommitment && !isEdit ? (
                          <View>
                            <Rule />
                            <View layout={{ paddingTop: 16, paddingBottom: 8 }}>
                              <View layout={{ paddingVertical: 8 }}>
                                <View layout={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 12 }}>
                                  <AppText fontWeight="semibold" fontSize={15} lineHeight={20} color={palette.ink} layout={{ flex: 1 }} numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
                                    Monthly payment
                                  </AppText>
                                  <AppText fontWeight="semibold" fontSize={14} lineHeight={20} color={palette.ink} numberOfLines={1} iosRenderer="core-text" layout={{ flexShrink: 0 }}>
                                    {formatRM(payment, { decimals: true })}
                                  </AppText>
                                </View>
                                <View layout={{ flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, marginTop: 2, marginBottom: 8 }}>
                                  <AppText fontSize={12} lineHeight={16} color={palette.inkSoft} layout={{ flex: 1 }} numberOfLines={2}>
                                    {`${pct}% of balance`}
                                  </AppText>
                                  <AppText fontWeight="semibold" fontSize={12} lineHeight={16} color={palette.inkSoft} numberOfLines={1} iosRenderer="core-text" layout={{ flexShrink: 0 }}>
                                    {`${pct}%`}
                                  </AppText>
                                </View>
                                <View layout={{ height: 10, justifyContent: 'center' }}>
                                  <View layout={{ position: 'absolute', left: 0, right: 0, height: 10 }} style={{ background: palette.plateHi, cornerRadius: 5 }} />
                                  <EngravedBar widthPercent={ratio * 100} height={10} tone="plain" />
                                </View>
                              </View>
                            </View>
                          </View>
                        ) : null}

                        {/* Total balance (edit only, debts) */}
                        {!isCommitment && isEdit ? (
                          <View layout={{ marginBottom: 16 }}>
                            <AppText fontWeight="semibold" fontSize={12} lineHeight={16} color={palette.inkSoft} layout={{ marginBottom: 4 }} numberOfLines={1} iosRenderer="core-text">
                              Total balance (RM)
                            </AppText>
                            <View layout={INPUT_BOX_LAYOUT} style={INPUT_BOX_STYLE}>
                              <MoneyInput value={totalBalanceText} onChangeText={setTotalBalanceText} layout={{ flex: 1 }} />
                            </View>
                          </View>
                        ) : null}

                        {/* Monthly payment | payment commitment (viewing columns) */}
                        <Rule />
                        <View layout={{ flexDirection: 'row', paddingTop: 16, paddingBottom: 16 }}>
                          <View layout={{ flex: 1 }}>
                            <AppText fontSize={14} lineHeight={20} color={palette.inkSoft} layout={{ marginBottom: 4 }} numberOfLines={1} iosRenderer="core-text">
                              Monthly payment
                            </AppText>
                            {isEdit ? (
                              <View layout={INPUT_BOX_LAYOUT} style={INPUT_BOX_STYLE}>
                                <MoneyInput
                                  value={monthlyPaymentText}
                                  onChangeText={setMonthlyPaymentText}
                                  placeholder={isCommitment ? '0.00' : 'Follows balance'}
                                  layout={{ flex: 1 }}
                                />
                              </View>
                            ) : (
                              <AppText fontWeight="semibold" fontSize={15} lineHeight={20} color={palette.ink} numberOfLines={2}>
                                {formatRM(payment)}
                              </AppText>
                            )}
                          </View>
                          {!isCommitment && !isEdit && monthsLeft != null ? (
                            <>
                              <View layout={{ width: 1, marginVertical: 2 }} style={{ background: palette.hairlineSoft }} />
                              <View layout={{ flex: 1, paddingLeft: 16 }}>
                                <AppText fontSize={14} lineHeight={20} color={palette.inkSoft} layout={{ marginBottom: 4 }} numberOfLines={1} iosRenderer="core-text">
                                  Payment commitment
                                </AppText>
                                <AppText fontWeight="semibold" fontSize={15} lineHeight={20} color={palette.ink} numberOfLines={2}>
                                  {`${monthsLeft} ${monthsLeft === 1 ? 'month left' : 'months left'}`}
                                </AppText>
                                <AppText fontSize={12} lineHeight={16} color={palette.inkSoft} layout={{ marginTop: 2 }} numberOfLines={2}>
                                  {yearsLabel}
                                </AppText>
                              </View>
                            </>
                          ) : null}
                        </View>

                        {/* Payment commitment (editing debts keep it as its own row) */}
                        {!isCommitment && isEdit && monthsLeft != null ? (
                          <View>
                            <Rule />
                            <View layout={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', paddingTop: 16, paddingBottom: 16 }}>
                              <View>
                                <AppText fontSize={14} lineHeight={20} color={palette.inkSoft} numberOfLines={1} iosRenderer="core-text">
                                  Payment commitment
                                </AppText>
                                <AppText fontWeight="semibold" fontSize={15} lineHeight={20} color={palette.ink} layout={{ marginTop: 4 }} numberOfLines={1} iosRenderer="core-text">
                                  {`${monthsLeft} ${monthsLeft === 1 ? 'month left' : 'months left'}`}
                                </AppText>
                              </View>
                              <AppText fontSize={12} lineHeight={16} color={palette.inkSoft} numberOfLines={1} iosRenderer="core-text">
                                {yearsLabel}
                              </AppText>
                            </View>
                          </View>
                        ) : null}

                        {/* Payment reminder */}
                        {isEdit || l.reminder_due_date ? (
                          <View>
                            <Rule />
                            <View layout={{ paddingTop: 16, paddingBottom: 16 }}>
                              {isEdit ? (
                                <View>
                                  <AppText fontWeight="semibold" fontSize={12} lineHeight={16} color={palette.inkSoft} layout={{ marginBottom: 8 }} numberOfLines={1} iosRenderer="core-text">
                                    Payment reminder
                                  </AppText>
                                  <View layout={{ flexDirection: 'row', gap: 8 }}>
                                    <Chip
                                      label="No Reminder"
                                      selected={!reminderEnabled}
                                      onPress={() => {
                                        haptic.select()
                                        setReminderEnabled(false)
                                      }}
                                    />
                                    <Chip
                                      label="Remind Me"
                                      selected={reminderEnabled}
                                      onPress={() => {
                                        haptic.select()
                                        setReminderEnabled(true)
                                      }}
                                    />
                                  </View>
                                  {reminderEnabled ? (
                                    <View layout={{ marginTop: 8 }}>
                                      <DateField value={reminderDate} onChange={setReminderDate} />
                                    </View>
                                  ) : null}
                                </View>
                              ) : l.reminder_due_date ? (
                                <View layout={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                                  <SilverIcon name="notifications-outline" size={16} color={palette.gold} />
                                  <AppText fontSize={14} lineHeight={20} color={palette.ink} layout={{ flex: 1 }} numberOfLines={2}>
                                    {`Reminder due ${formatReminderDate(String(l.reminder_due_date))}${
                                      l.reminder_status === 'PAUSED' ? ' (paused)' : ''
                                    }`}
                                  </AppText>
                                </View>
                              ) : null}
                            </View>
                          </View>
                        ) : null}

                        {/* Make payment (viewing): form collapses after a successful
                            pay (fade/slide out), then "Make another payment" takes
                            its place. */}
                        {!isEdit ? (
                          <>
                            <AnimatePresence
                              initial={false}
                              onExitComplete={() => {
                                if (!showPay) setShowPayAgain(true)
                              }}
                            >
                              {showPay ? (
                                <MotionView
                                  key="pay-form"
                                  initial={{ opacity: 0, y: -8 }}
                                  animate={{ opacity: 1, y: 0 }}
                                  exit={{ opacity: 0, y: -8 }}
                                  transition={{ type: 'timing', durationMs: duration.base, easing: easeOut }}
                                >
                                  <Rule />
                                  <View layout={{ paddingTop: 16 }}>
                                    <AppText fontWeight="semibold" fontSize={15} lineHeight={20} color={palette.ink} layout={{ marginBottom: 12 }} numberOfLines={1} iosRenderer="core-text">
                                      Make payment
                                    </AppText>
                                    <View layout={{ gap: 8 }}>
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
                                          onPress={() => handlePay(Number(paymentAmount))}
                                        />
                                      </View>
                                      {!isCommitment && (l.monthly_payment ?? 0) > balance && balance > 0 ? (
                                        <AppText fontSize={12} lineHeight={16} color={palette.inkSoft} numberOfLines={1} iosRenderer="core-text">
                                          {`Capped at ${formatRM(balance, { decimals: true })} left`}
                                        </AppText>
                                      ) : null}
                                    </View>
                                  </View>
                                </MotionView>
                              ) : null}
                            </AnimatePresence>
                            {showPayAgain ? (
                              <View>
                                <Rule />
                                <View layout={{ paddingTop: 16 }}>
                                  <SilverButton
                                    label="Make another payment"
                                    variant="secondary"
                                    full
                                    onPress={() => {
                                      setShowPayAgain(false)
                                      setShowPay(true)
                                    }}
                                  />
                                </View>
                              </View>
                            ) : null}
                          </>
                        ) : null}

                        {/* Edit footer */}
                        {isEdit ? (
                          <View>
                            <Rule />
                            <View layout={{ flexDirection: 'row', gap: 12, paddingTop: 16 }}>
                              <View layout={{ flex: 1 }}>
                                <SilverButton label="Cancel" variant="secondary" full onPress={() => setIsEdit(false)} />
                              </View>
                              <View layout={{ flex: 1 }}>
                                <SilverButton label="Save" variant="primary" full onPress={() => handleSave()} />
                              </View>
                            </View>
                          </View>
                        ) : null}
                      </Plate>
                    </View>
                  </>
                )
              })()}
            </ScrollViewContent>
          </ScrollView>
        </DismissKeyboard>
      )}
      {/* After the scroll content: sibling order paints the overlays above it. */}
      <ErrorModal visible={isVisible} error={error} onClose={hideError} />
      <ConfirmDeleteModal
        visible={confirmDelete && state.status === 'ready'}
        title="Delete Liability"
        description="Are you sure you want to delete this liability? This action cannot be undone."
        onCancel={() => setConfirmDelete(false)}
        onConfirm={() => handleDelete()}
        isLoading={deleting}
      />
    </ScreenFrame>
  )
}
