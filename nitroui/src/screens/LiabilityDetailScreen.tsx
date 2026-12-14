import { useEffect, useMemo, useRef, useState } from 'react'
import { ScrollView, ScrollViewContent, TapGestureRecognizer, View } from 'nitro-ui-renderer'
import { AppText } from '../components/silver/app-text'
import { EmptyState, ErrorState, LoadingRows } from '../components/silver/screen-state'
import { EngravedBar } from '../components/silver/engraved-bar'
import { fieldBoxLayout, fieldBoxStyle, fieldLabelText } from '../components/silver/field-styles'
import { HeroCard } from '../components/silver/hero-card'
import { IconButton } from '../components/silver/icon-button'
import { MoneyInput } from '../components/silver/money-input'
import { Plate } from '../components/silver/plate'
import { ScreenFrame } from '../components/silver/screen-frame'
import { SilverButton } from '../components/silver/silver-button'
import { SilverIcon } from '../components/silver/silver-icon'
import { VerdictFigure } from '../components/silver/verdict-figure'
import { ConfirmDeleteModal } from '../components/modal/confirm-delete-modal'
import { ErrorModal } from '../components/modal/error-modal'
import { useErrorModal } from '../components/modal/useErrorModal'
import { LiabilitySheet } from '../components/liability/liability-sheet'
import { PayNowSheet } from '../components/liability/pay-now-sheet'
import { CONTENT_INSET, palette } from '../constants/palette'
import { formatFriendlyDate } from '../constants/format'
import { useFormatRM } from '../hooks/use-format-rm'
import { goBack } from '../hooks/use-destination-nav'
import type { LiabilityInterface } from '../interface/liability'
import { round2 } from '../local/money'
import { useQueryClient } from '@tanstack/react-query'
import { useDeleteLiability, useGetLiabilitiesById, useUpdateLiabilityById } from '../services/liability'

// Pixel-exact port of mobile app/liability/[id].tsx: HeroCard (total balance
// or monthly commitment), then ONE plate — category + gold pencil / ember
// trash header, name, repayment MeasureRow (debts), monthly-payment |
// payment-commitment columns, reminder line, make-payment block. Trash opens
// the shared ConfirmDeleteModal with mobile's copy.
// Divergences (nitro additions kept, mobile has no equivalent):
// - "Set total balance" inline block (debts only, as mobile's edit-only
//   total-balance field); the pencil opens LiabilitySheet instead of
//   mobile's in-plate edit mode, the pay button opens PayNowSheet instead
//   of mobile's inline pay form.
// - Delete goes through useDeleteLiability, whose onSuccess pops back
//   (mobile's manual router.back() is commented out there too); loading/
//   error/not-found use the shared screen-state.
// - The years sublabel replicates mobile's Math.round(months / 12) exactly.
// - Reminder date uses shared formatFriendlyDate ("5 Jan 2026"); mobile's
//   en-GB format at [id]:557 pads the day to two digits ("05 Jan 2026").
// - Text that wraps in mobile wraps here too (hero sublabels, name, settled
//   line, column labels/values, reminder), capped at 2 lines on the default
//   renderer (the core-text variant only allows numberOfLines={1}; cf.
//   BackupScreen/VaultScreen wrapping texts); numberOfLines={1} + core-text
//   stays only where mobile ellipsizes (the repayment label). The repayment
//   amount/distance carry flexShrink: 0 like mobile MeasureRow's shrink-0
//   texts, so large amounts squeeze the label, never the digits.
// - The hero figure's wrapper stretches/clips (AssetDetailScreen pattern)
//   so VerdictFigure gets the full HeroCard content box its shrink
//   estimate assumes; the card is a direct scroll-content child, as mobile.

const toAmountText = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2))

function Rule() {
  return <View layout={{ height: 1 }} style={{ background: palette.hairlineSoft }} />
}

/** 44x44 icon pressable (mobile's pencil/trash header buttons). */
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
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [showPaySheet, setShowPaySheet] = useState(false)
  const [showEditSheet, setShowEditSheet] = useState(false)
  const [showSetTotal, setShowSetTotal] = useState(false)
  const [setTotalText, setSetTotalText] = useState('')
  const [savingTotal, setSavingTotal] = useState(false)
  const [setTotalError, setSetTotalError] = useState<string | null>(null)
  // Mobile's transient settled line ("Payment recorded in Activity" etc.).
  const [settledMsg, setSettledMsg] = useState<string | null>(null)

  // Mobile parses with Number(id); empty/NaN/non-finite ids are not found.
  const rawId = route.params?.id ?? ''
  const liabilityId = Number(rawId)
  const idValid = rawId.trim().length > 0 && Number.isFinite(liabilityId)

  // Invalid ids query id 0 (never a real liability) and are forced to
  // not-found below, so the hook still runs unconditionally.
  const liabilityQuery = useGetLiabilitiesById(idValid ? liabilityId : 0)
  const deleteMutation = useDeleteLiability(liabilityId)
  const updateMutation = useUpdateLiabilityById(liabilityId)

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

  // Mutations already invalidate the liability queries on success (mobile
  // parity); the sheets' onSaved callbacks call this harmlessly, as before.
  const reload = () => {
    void queryClient.invalidateQueries({ queryKey: ['liabilities'] })
    void queryClient.invalidateQueries({ queryKey: [`liabilities/${liabilityId}`] })
  }
  const retry = () => {
    void queryClient.resetQueries({ queryKey: [`liabilities/${liabilityId}`] })
  }
  const settledOnce = (msg: string) => setSettledMsg(msg)

  useEffect(() => {
    if (!settledMsg) return
    const t = setTimeout(() => setSettledMsg(null), 2500)
    return () => clearTimeout(t)
  }, [settledMsg])

  const handleDelete = async () => {
    if (deleting || state.status !== 'ready') return
    setDeleting(true)
    try {
      // useDeleteLiability's onSuccess invalidates the liability queries and
      // pops back (nav.back(), mobile parity) — no manual goBack here.
      await deleteMutation.mutateAsync()
      setConfirmDelete(false)
    } catch (err) {
      setConfirmDelete(false)
      showError({ message: err instanceof Error ? err.message : 'Delete failed' })
    } finally {
      setDeleting(false)
    }
  }

  const openSetTotal = () => {
    if (state.status !== 'ready') return
    setSetTotalText(
      state.liability.total_balance != null ? toAmountText(round2(state.liability.total_balance)) : '',
    )
    setSetTotalError(null)
    setShowSetTotal(true)
  }

  const handleSetTotal = () => {
    if (savingTotal || state.status !== 'ready') return
    const value = setTotalText.trim() === '' ? null : Number(setTotalText)
    if (value == null || !Number.isFinite(value) || value < 0) {
      setSetTotalError('Enter a valid amount')
      return
    }
    setSavingTotal(true)
    setSetTotalError(null)
    ;(async () => {
      try {
        // The mutation's onSuccess invalidates the liability queries, so the
        // screen refetches on its own (mobile parity) — no manual reload.
        await updateMutation.mutateAsync({ id: state.liability.id, data: { total_balance: round2(value) } })
        setSavingTotal(false)
        setShowSetTotal(false)
        settledOnce('Changes saved')
      } catch (err) {
        setSavingTotal(false)
        setSetTotalError(err instanceof Error ? err.message : String(err))
      }
    })()
  }

  return (
    <ScreenFrame
      title="Liability Details"
      onBack={goBack}
      dock={false}
      right={
        <IconButton
          icon={hideAmounts ? 'eye-off-outline' : 'eye-outline'}
          label={hideAmounts ? 'Show amounts' : 'Hide amounts'}
          onPress={() => setHideAmounts(!hideAmounts)}
        />
      }
    >
      <ErrorModal visible={isVisible} error={error} onClose={hideError} />
      {state.status === 'loading' ? (
        <ScrollView layout={{ flex: 1 }}>
          <ScrollViewContent layout={{ paddingHorizontal: CONTENT_INSET, paddingTop: 8, paddingBottom: 40 }}>
            <LoadingRows count={3} />
          </ScrollViewContent>
        </ScrollView>
      ) : state.status === 'error' ? (
        <ScrollView layout={{ flex: 1 }}>
          <ScrollViewContent layout={{ paddingHorizontal: CONTENT_INSET, paddingTop: 8, paddingBottom: 40 }}>
            <ErrorState message={state.message} onRetry={retry} />
          </ScrollViewContent>
        </ScrollView>
      ) : state.status === 'not-found' ? (
        <ScrollView layout={{ flex: 1 }}>
          <ScrollViewContent layout={{ paddingHorizontal: CONTENT_INSET, paddingTop: 8, paddingBottom: 40 }}>
            <EmptyState title="Liability not found" />
          </ScrollViewContent>
        </ScrollView>
      ) : (
        <ScrollView layout={{ flex: 1 }}>
          <ScrollViewContent layout={{ paddingHorizontal: CONTENT_INSET, paddingTop: 8, paddingBottom: 40 }}>
            {(() => {
              const l = state.liability
              const isCommitment = String(l.category ?? '').toUpperCase() === 'COMMITMENT'
              const balance = l.total_balance ?? 0
              const payment = l.monthly_payment ?? 0
              const monthsLeft = l.remaining_month
              // Mobile's repayment ratio: one monthly payment as a share of balance.
              const ratio = balance > 0 ? Math.min(1, Math.max(0, payment / balance)) : 0
              const pct = Math.round(ratio * 100)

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
                        <AppText fontSize={14} lineHeight={20} color={palette.inkSoft} numberOfLines={1} iosRenderer="core-text">
                          {isCommitment ? 'Commitment' : 'Debt'}
                        </AppText>
                        <View layout={{ flexDirection: 'row' }}>
                          <IconTap name="pencil" size={20} color={palette.gold} label="Edit liability" onPress={() => setShowEditSheet(true)} />
                          <IconTap name="trash-outline" size={20} color={palette.ember} label="Delete liability" onPress={() => setConfirmDelete(true)} />
                        </View>
                      </View>

                      {/* Name */}
                      <AppText fontWeight="semibold" fontSize={15} lineHeight={20} color={palette.ink} layout={{ marginTop: 4, marginBottom: 16 }} numberOfLines={2}>
                        {l.name}
                      </AppText>

                      {/* Repayment progress (debts only) */}
                      {!isCommitment ? (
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

                      {/* Monthly payment | payment commitment */}
                      <Rule />
                      <View layout={{ flexDirection: 'row', paddingTop: 16, paddingBottom: 16 }}>
                        <View layout={{ flex: 1 }}>
                          <AppText fontSize={14} lineHeight={20} color={palette.inkSoft} layout={{ marginBottom: 4 }} numberOfLines={2}>
                            Monthly payment
                          </AppText>
                          <AppText fontWeight="semibold" fontSize={15} lineHeight={20} color={palette.ink} numberOfLines={2}>
                            {formatRM(payment)}
                          </AppText>
                        </View>
                        {!isCommitment && monthsLeft != null ? (
                          <>
                            <View layout={{ width: 1, marginVertical: 2 }} style={{ background: palette.hairlineSoft }} />
                            <View layout={{ flex: 1, paddingLeft: 16 }}>
                              <AppText fontSize={14} lineHeight={20} color={palette.inkSoft} layout={{ marginBottom: 4 }} numberOfLines={2}>
                                Payment commitment
                              </AppText>
                              <AppText fontWeight="semibold" fontSize={15} lineHeight={20} color={palette.ink} numberOfLines={2}>
                                {`${monthsLeft} ${monthsLeft === 1 ? 'month left' : 'months left'}`}
                              </AppText>
                              <AppText fontSize={12} lineHeight={16} color={palette.inkSoft} layout={{ marginTop: 2 }} numberOfLines={2}>
                                {`${Math.round(monthsLeft / 12)} yr${monthsLeft > 12 ? 's' : ''}`}
                              </AppText>
                            </View>
                          </>
                        ) : null}
                      </View>

                      {/* Payment reminder */}
                      {l.reminder_due_date ? (
                        <View>
                          <Rule />
                          <View layout={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingTop: 16, paddingBottom: 16 }}>
                            <SilverIcon name="notifications-outline" size={16} color={palette.gold} />
                            <AppText fontSize={14} lineHeight={20} color={palette.ink} numberOfLines={2}>
                              {`Reminder due ${formatFriendlyDate(String(l.reminder_due_date))}${
                                l.reminder_status === 'PAUSED' ? ' (paused)' : ''
                              }`}
                            </AppText>
                          </View>
                        </View>
                      ) : null}

                      {/* Set total balance (nitro addition, debts only) */}
                      {!isCommitment ? (
                        <View>
                          <Rule />
                          <View layout={{ paddingTop: 16 }}>
                            {showSetTotal ? (
                              <View>
                                <AppText {...fieldLabelText()}>Total balance (RM)</AppText>
                                <View layout={fieldBoxLayout()} style={fieldBoxStyle()}>
                                  <AppText color={palette.inkSoft} fontSize={16} lineHeight={22} layout={{ marginRight: 8 }}>
                                    RM
                                  </AppText>
                                  <MoneyInput
                                    placeholder="0.00"
                                    value={setTotalText}
                                    onChangeText={setSetTotalText}
                                    editable={!savingTotal}
                                    layout={{ flex: 1 }}
                                  />
                                </View>
                                {setTotalError ? (
                                  <AppText color={palette.ember} fontSize={13} lineHeight={18} layout={{ marginTop: 8 }} numberOfLines={4}>
                                    {`Couldn’t set total balance: ${setTotalError}`}
                                  </AppText>
                                ) : null}
                                <View layout={{ flexDirection: 'row', gap: 12, marginTop: 8 }}>
                                  <View layout={{ flex: 1 }}>
                                    <SilverButton label="Cancel" variant="secondary" full disabled={savingTotal} onPress={() => setShowSetTotal(false)} />
                                  </View>
                                  <View layout={{ flex: 1 }}>
                                    <SilverButton label="Save" variant="primary" full loading={savingTotal} disabled={savingTotal} onPress={handleSetTotal} />
                                  </View>
                                </View>
                              </View>
                            ) : (
                              <SilverButton label="Set total balance" variant="secondary" full onPress={openSetTotal} />
                            )}
                          </View>
                        </View>
                      ) : null}

                      {/* Make payment */}
                      <Rule />
                      <View layout={{ paddingTop: 16 }}>
                        <AppText fontWeight="semibold" fontSize={15} lineHeight={20} color={palette.ink} layout={{ marginBottom: 12 }} numberOfLines={1} iosRenderer="core-text">
                          Make payment
                        </AppText>
                        <SilverButton label="Pay Now" variant="primary" full onPress={() => setShowPaySheet(true)} />
                      </View>
                    </Plate>
                  </View>
                </>
              )
            })()}
          </ScrollViewContent>
        </ScrollView>
      )}
      <ConfirmDeleteModal
        visible={confirmDelete && state.status === 'ready'}
        title="Delete Liability"
        description="Are you sure you want to delete this liability? This action cannot be undone."
        onCancel={() => setConfirmDelete(false)}
        onConfirm={handleDelete}
        isLoading={deleting}
      />
      {state.status === 'ready' ? (
        <>
          <PayNowSheet
            visible={showPaySheet}
            liability={state.liability}
            onClose={() => setShowPaySheet(false)}
            onSaved={() => {
              settledOnce('Payment recorded in Activity')
              reload()
            }}
          />
          <LiabilitySheet
            visible={showEditSheet}
            liability={state.liability}
            onClose={() => setShowEditSheet(false)}
            onSaved={() => {
              settledOnce('Changes saved')
              reload()
            }}
          />
        </>
      ) : null}
    </ScreenFrame>
  )
}
