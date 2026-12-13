import { useEffect, useState } from 'react'
import { ScrollView, ScrollViewContent, Text, View } from 'nitro-ui-renderer'
import { fontDisplay, fontSansSemiBold } from '../theme/fonts'
import { LiabilitySheet } from '../components/liability/liability-sheet'
import { PayNowSheet } from '../components/liability/pay-now-sheet'
import { fieldBoxLayout, fieldBoxStyle, fieldLabelText } from '../components/silver/field-styles'
import { MoneyInput } from '../components/silver/money-input'
import { Plate } from '../components/silver/plate'
import { ScreenFrame } from '../components/silver/screen-frame'
import { SilverButton } from '../components/silver/silver-button'
import { palette } from '../constants/palette'
import { goBack } from '../hooks/use-destination-nav'
import type { LiabilityInterface } from '../interface/liability'
import { getAllAssets } from '../local/asset-service'
import { deleteLiability, getLiabilityById, updateLiability } from '../local/liability-service'
import { round2 } from '../local/money'

// Real liability detail (mobile app/liability/[id].tsx): hero balance /
// monthly commitment plus the liability fields below. Pay now opens
// PayNowSheet, Edit opens LiabilitySheet (edit mode), and "Set total
// balance" is an inline MoneyInput row saving via updateLiability.
// Delete is included (deleteLiability export exists) as a simple
// tap-to-confirm inline state, then pops back via goBack().
// TODO(move money): mobile's move-money flow moves money between two
// allocation lines of one asset account
// (mobile/components/asset/move-money-sheet.tsx) — there is no
// liability-to-liability transfer in mobile, and liability-service.ts
// exports no transfer/move between liabilities, so none is ported here.

const rmFormatter: Intl.NumberFormat | null = (() => {
  try {
    return new Intl.NumberFormat('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  } catch {
    return null
  }
})()

function groupSelected(value: number): string {
  const [whole, fraction] = value.toFixed(2).split('.')
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  return fraction != null ? `${grouped}.${fraction}` : grouped
}

function formatRM(value: number): string {
  const rounded = round2(Math.abs(value))
  const body = rmFormatter ? rmFormatter.format(rounded) : groupSelected(rounded)
  return `${round2(value) < 0 ? '-' : ''}RM ${body}`
}

const toAmountText = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2))

/** ISO date part (YYYY-MM-DD) shown directly, per pilot convention. */
function isoDatePart(value: string | Date | null | undefined): string | null {
  if (value == null) return null
  const part = String(value).slice(0, 10)
  return /^\d{4}-\d{2}-\d{2}$/.test(part) ? part : String(value)
}

function categoryLabel(category: string | null | undefined): string {
  // Category casing is inconsistent between create and edit flows (mobile).
  switch (String(category ?? '').toUpperCase()) {
    case 'COMMITMENT':
      return 'Commitment'
    case 'DEBT':
      return 'Debt'
    default:
      return category ? String(category) : '—'
  }
}

function statusLabel(liability: LiabilityInterface): string {
  const status = liability.status?.toUpperCase()
  if (status === 'INACTIVE') return 'Inactive'
  return 'Active'
}

type LoadState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'not-found' }
  | { status: 'ready'; liability: LiabilityInterface; payFromName: string | null }

export function LiabilityDetailScreen({ route }: { route: { params: { id: string } } }) {
  const [state, setState] = useState<LoadState>({ status: 'loading' })
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const [showPaySheet, setShowPaySheet] = useState(false)
  const [showEditSheet, setShowEditSheet] = useState(false)
  const [showSetTotal, setShowSetTotal] = useState(false)
  const [setTotalText, setSetTotalText] = useState('')
  const [savingTotal, setSavingTotal] = useState(false)
  const [setTotalError, setSetTotalError] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)

  const reload = () => setReloadKey((k) => k + 1)

  // Mobile parses with Number(id); empty/NaN/non-finite ids are not found.
  const rawId = route.params?.id ?? ''
  const liabilityId = Number(rawId)
  const idValid = rawId.trim().length > 0 && Number.isFinite(liabilityId)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      if (!idValid) {
        if (!cancelled) setState({ status: 'not-found' })
        return
      }
      try {
        const liability = await getLiabilityById(liabilityId)
        if (cancelled) return
        if (!liability) {
          setState({ status: 'not-found' })
          return
        }
        // Best-effort: resolve the pay-from account name; a failure here
        // must not sink the detail.
        let payFromName: string | null = null
        if (liability.pay_from_asset_id != null) {
          try {
            const assets = await getAllAssets()
            payFromName = assets.find((a) => a.id === liability.pay_from_asset_id)?.name ?? null
          } catch {
            payFromName = null
          }
        }
        if (cancelled) return
        setState({ status: 'ready', liability, payFromName })
      } catch (err) {
        if (!cancelled) {
          setState({ status: 'error', message: err instanceof Error ? err.message : String(err) })
        }
      }
    })()
    return () => {
      cancelled = true
    }
  }, [liabilityId, idValid, reloadKey])

  const handleDelete = () => {
    if (deleting || state.status !== 'ready') return
    setDeleting(true)
    setDeleteError(null)
    ;(async () => {
      try {
        await deleteLiability(state.liability.id)
        goBack()
      } catch (err) {
        setDeleting(false)
        setConfirmDelete(false)
        setDeleteError(err instanceof Error ? err.message : String(err))
      }
    })()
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
        // liability-service.updateLiability(id, data) — only total_balance changes.
        await updateLiability(state.liability.id, { total_balance: round2(value) })
        setSavingTotal(false)
        setShowSetTotal(false)
        reload()
      } catch (err) {
        setSavingTotal(false)
        setSetTotalError(err instanceof Error ? err.message : String(err))
      }
    })()
  }

  return (
    <ScreenFrame title="Liability details" onBack={goBack} dock={false}>
      {state.status === 'loading' ? (
        <View layout={{ flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 24 }}>
          <Text color={palette.inkSoft} numberOfLines={1} iosRenderer="core-text">Loading liability…</Text>
        </View>
      ) : state.status === 'error' ? (
        <View layout={{ flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 24 }}>
          <Text color={palette.ember} fontWeight="semibold" numberOfLines={1} iosRenderer="core-text">Couldn’t load liability</Text>
          <Text color={palette.inkSoft} layout={{ marginTop: 8 }} numberOfLines={4}>{state.message}</Text>
        </View>
      ) : state.status === 'not-found' ? (
        <View layout={{ flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 24 }}>
          <Text color={palette.ink} fontWeight="semibold" numberOfLines={1} iosRenderer="core-text">Not found</Text>
          <Text color={palette.inkSoft} layout={{ marginTop: 8 }} numberOfLines={2}>This liability doesn’t exist or was deleted.</Text>
        </View>
      ) : (
        <ScrollView layout={{ flex: 1 }}>
          <ScrollViewContent layout={{ padding: 20, paddingTop: 8, paddingBottom: 40 }}>
            {(() => {
              const l = state.liability
              const isCommitment = String(l.category ?? '').toUpperCase() === 'COMMITMENT'
              const balance = l.total_balance
              const payment = round2(l.monthly_payment ?? 0)
              const heroLabel = isCommitment ? 'Monthly commitment' : 'Total balance'
              const heroAmount = isCommitment
                ? formatRM(payment)
                : balance != null
                  ? formatRM(balance)
                  : '—'
              // Mobile's repayment ratio, as text (no measured bar width here).
              const pct =
                !isCommitment && balance != null && round2(balance) > 0
                  ? Math.round(Math.min(1, payment / round2(balance)) * 100)
                  : null
              const months = l.remaining_month
              const detailLines: { key: string; label: string; value: string }[] = [
                { key: 'name', label: 'Name', value: l.name },
                { key: 'category', label: 'Category', value: categoryLabel(l.category) },
                {
                  key: 'balance',
                  label: 'Total balance',
                  value: balance != null ? formatRM(balance) : '—',
                },
                { key: 'payment', label: 'Monthly payment', value: formatRM(payment) },
                { key: 'status', label: 'Status', value: statusLabel(l) },
              ]
              if (months != null) {
                detailLines.push({
                  key: 'months',
                  label: 'Remaining',
                  value: `${months} ${months === 1 ? 'month' : 'months'} left`,
                })
              }
              if (l.pay_from_asset_id != null) {
                detailLines.push({
                  key: 'payfrom',
                  label: 'Pay from',
                  value: state.payFromName ?? `Account #${l.pay_from_asset_id}`,
                })
              }
              const reminderDate = isoDatePart(l.reminder_due_date)
              if (reminderDate) {
                detailLines.push({ key: 'reminder', label: 'Next payment due', value: reminderDate })
              }
              if (l.reminder_status) {
                detailLines.push({
                  key: 'reminderstatus',
                  label: 'Reminder',
                  value: String(l.reminder_status),
                })
              }
              const created = isoDatePart(l.created_at)
              if (created) detailLines.push({ key: 'created', label: 'Created', value: created })
              const updated = isoDatePart(l.updated_at)
              if (updated) detailLines.push({ key: 'updated', label: 'Updated', value: updated })

              return (
                <View>
                  <Plate layout={{ marginBottom: 16 }}>
                    <Text color={palette.inkSoft} fontSize={13} numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
                      {heroLabel}
                    </Text>
                    <Text color={palette.inkBright} font={fontDisplay} fontSize={28} layout={{ marginTop: 4 }} numberOfLines={1} iosRenderer="core-text">
                      {heroAmount}
                    </Text>
                    <Text color={palette.inkSoft} fontSize={12} layout={{ marginTop: 6 }} numberOfLines={2}>
                      {[l.name, categoryLabel(l.category), statusLabel(l)].join(' · ')}
                    </Text>
                    {pct != null ? (
                      <Text color={palette.inkFaint} fontSize={12} layout={{ marginTop: 4 }} numberOfLines={1} iosRenderer="core-text">
                        {`${formatRM(payment)} a month · ${pct}% of balance`}
                      </Text>
                    ) : null}
                  </Plate>

                  <Text color={palette.inkBright} font={fontSansSemiBold} fontSize={17} layout={{ marginBottom: 8 }} numberOfLines={1} iosRenderer="core-text">
                    Details
                  </Text>
                  <Plate layout={{ marginBottom: 16 }}>
                    {detailLines.map((row, i) => (
                      <View key={row.key}>
                        {i > 0 ? (
                          <View layout={{ height: 1 }} style={{ background: palette.hairlineSoft }} />
                        ) : null}
                        <View layout={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 8 }}>
                          <Text color={palette.inkSoft} fontSize={13} layout={{ flex: 1 }} numberOfLines={1} iosRenderer="core-text">
                            {row.label}
                          </Text>
                          <Text color={palette.inkBright} fontSize={14} fontWeight="semibold" numberOfLines={1} ellipsizeMode="tail" layout={{ flex: 1 }} iosRenderer="core-text">
                            {row.value}
                          </Text>
                        </View>
                      </View>
                    ))}
                  </Plate>
                </View>
              )
            })()}

            <View layout={{ marginTop: 8, gap: 8 }}>
              <SilverButton label="Pay now" variant="primary" full onPress={() => setShowPaySheet(true)} />
              <SilverButton label="Edit liability" variant="secondary" full onPress={() => setShowEditSheet(true)} />
              {showSetTotal ? (
                <View>
                  <Text {...fieldLabelText()}>Total balance</Text>
                  <View layout={fieldBoxLayout()} style={fieldBoxStyle()}>
                    <Text color={palette.inkSoft} fontSize={16} lineHeight={22} layout={{ marginRight: 8 }}>
                      RM
                    </Text>
                    <MoneyInput
                      placeholder="0.00"
                      value={setTotalText}
                      onChangeText={setSetTotalText}
                      editable={!savingTotal}
                      layout={{ flex: 1 }}
                    />
                  </View>
                  {setTotalError ? (
                    <Text color={palette.ember} fontSize={13} layout={{ marginTop: 8 }} numberOfLines={4}>
                      {`Couldn’t set total balance: ${setTotalError}`}
                    </Text>
                  ) : null}
                  <View layout={{ marginTop: 8, gap: 8 }}>
                    <SilverButton
                      label={savingTotal ? 'Saving…' : 'Save total balance'}
                      variant="primary"
                      full
                      loading={savingTotal}
                      disabled={savingTotal}
                      onPress={handleSetTotal}
                    />
                    <SilverButton
                      label="Cancel"
                      variant="secondary"
                      full
                      disabled={savingTotal}
                      onPress={() => setShowSetTotal(false)}
                    />
                  </View>
                </View>
              ) : (
                <SilverButton label="Set total balance" variant="secondary" full onPress={openSetTotal} />
              )}
            </View>

            {deleteError ? (
              <Text color={palette.ember} fontSize={13} layout={{ marginTop: 8, marginBottom: 8 }} numberOfLines={4}>
                {`Delete failed: ${deleteError}`}
              </Text>
            ) : null}
            {confirmDelete ? (
              <View layout={{ marginTop: 8, gap: 8 }}>
                <Text color={palette.inkSoft} fontSize={13} numberOfLines={2}>
                  Delete this liability? This cannot be undone.
                </Text>
                <SilverButton label="Delete liability" variant="danger" full loading={deleting} onPress={handleDelete} />
                <SilverButton label="Cancel" variant="secondary" full disabled={deleting} onPress={() => setConfirmDelete(false)} />
              </View>
            ) : (
              <View layout={{ marginTop: 8 }}>
                <SilverButton label="Delete liability" variant="danger" full onPress={() => setConfirmDelete(true)} />
              </View>
            )}
          </ScrollViewContent>
        </ScrollView>
      )}
      {state.status === 'ready' ? (
        <>
          <PayNowSheet
            visible={showPaySheet}
            liability={state.liability}
            onClose={() => setShowPaySheet(false)}
            onSaved={reload}
          />
          <LiabilitySheet
            visible={showEditSheet}
            liability={state.liability}
            onClose={() => setShowEditSheet(false)}
            onSaved={reload}
          />
        </>
      ) : null}
    </ScreenFrame>
  )
}
