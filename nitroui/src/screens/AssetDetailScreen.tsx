import { useEffect, useState } from 'react'
import { ScrollView, ScrollViewContent, Text, View } from 'nitro-ui-renderer'
import { fontDisplay, fontSansSemiBold } from '../theme/fonts'
import { Plate } from '../components/silver/plate'
import { ScreenFrame } from '../components/silver/screen-frame'
import { SilverButton } from '../components/silver/silver-button'
import { categoryColor, palette } from '../constants/palette'
import { goBack } from '../hooks/use-destination-nav'
import { AssetSheet } from '../components/asset/asset-sheet'
import { AllocationSheet, canMoveMoney, MoveMoneySheet } from '../components/asset/allocation-sheet'
import { TransactionSheet } from '../components/transactions/transaction-sheet'
import { categoryLabel, TRANSACTION_TYPE_LABELS } from '../components/transactions/category'
import { Dropdown } from '../components/silver/dropdown'
import { fieldBoxLayout, fieldBoxStyle, fieldLabelText } from '../components/silver/field-styles'
import { MoneyInput } from '../components/silver/money-input'
import type { AssetAllocation, AssetCategory, AssetInterface } from '../interface/asset'
import { INFLOW_TRANSACTION_TYPES, type TransactionInterface } from '../interface/transaction'
import { MALAYSIA_STATE_LABELS } from '../interface/nisab-state'
import type { ZakatTrackerDto } from '../interface/zakat'
import {
  deleteAsset,
  getAllocations,
  getAssetById,
  getAssetHistory,
  setAccountTotal,
  type AssetHistoryEntry,
} from '../local/asset-service'
import { getLinkableAccounts, type LinkableAccount } from '../local/capture-account-service'
import { getAllTransactions } from '../local/transaction-service'
import { getAllCategories } from '../local/zakat-service'
import { round2 } from '../local/money'

// Real asset detail (mobile app/asset/[id].tsx -> components/asset):
// account hero, allocations and value history. Edit account (AssetSheet),
// per-allocation edit/add/delete (AllocationSheet) and move money between
// lines (MoveMoneySheet) are ported. Set-total is an inline panel (like
// LiabilityDetailScreen): nitro has no SetTotalSheet component, but
// local/asset-service.setAccountTotal exists, so the mobile flow (type the
// new total, the gap lands on the chosen non-live-gold line) is kept.
// Transactions section mirrors mobile AccountActivity mapped onto this
// account's allocations (getAllTransactions + getLinkableAccounts for the
// other side of a transfer); rows open TransactionSheet, "Add transaction"
// opens it in add mode on the default cash line. Zakat section mirrors
// mobile AccountZakat: per-category share of the getAllCategories() DTOs.
// Delete account stays a simple tap-to-confirm inline state, then pops back
// via goBack() (AssetSheet's own delete instead reloads into not-found).

const CATEGORY_LABELS: Record<AssetCategory, string> = {
  CASH: 'Cash & Savings',
  GOLD: 'Gold',
  CRYPTO: 'Crypto',
  STOCK: 'Stock',
}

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

/** ISO date part (YYYY-MM-DD) shown directly, per pilot convention. */
function isoDatePart(iso: string | null | undefined): string | null {
  if (!iso) return null
  const part = String(iso).slice(0, 10)
  return /^\d{4}-\d{2}-\d{2}$/.test(part) ? part : String(iso)
}

/** Lines that can take the set-total difference (mobile canTakeDifference). */
const canTakeDifference = (a: AssetAllocation): boolean => !a.use_live_gold_price

/** Why an allocation is left out of zakat, in the user's words (mobile). */
function exclusionReason(a: AssetAllocation): string | null {
  if (!a.is_mine) return "Held for someone else, so it isn't counted"
  if (!a.is_zakatable) return 'Marked not zakatable'
  return null
}

function daysUntil(iso: string): number {
  return Math.ceil((new Date(iso).getTime() - Date.now()) / 86_400_000)
}

function shortDate(iso: string): string | null {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return isoDatePart(iso)
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
  return `${d.getDate()} ${MONTHS[d.getMonth()]}`
}

function nisabSourceLabel(dto: ZakatTrackerDto): string | null {
  const s = dto.nisab_source
  switch (s.kind) {
    case 'state':
      return MALAYSIA_STATE_LABELS[s.state]
    case 'ai_fallback':
      return `${MALAYSIA_STATE_LABELS[s.state]} (estimated)`
    case 'ppz_fallback':
      return 'PPZ-MAIWP (fallback)'
    default:
      return null
  }
}

function quantityLabel(a: AssetAllocation): string | null {
  if (a.quantity == null) return null
  const qty = Number.isInteger(a.quantity) ? String(a.quantity) : String(round2(a.quantity))
  return a.unit?.trim() ? `${qty} ${a.unit.trim()}` : qty
}

type TxnRow = {
  txn: TransactionInterface
  /** +1 money came into this account, -1 went out, 0 moved between its own lines. */
  direction: 1 | -1 | 0
  subtitle: string
}

type LoadState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'not-found' }
  | {
      status: 'ready'
      asset: AssetInterface
      allocations: AssetAllocation[]
      history: AssetHistoryEntry[]
      transactions: TransactionInterface[]
      linkable: LinkableAccount[]
      zakatCategories: ZakatTrackerDto[]
    }

export function AssetDetailScreen({ route }: { route: { params: { id: string } } }) {
  const [state, setState] = useState<LoadState>({ status: 'loading' })
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)
  const [editAccountOpen, setEditAccountOpen] = useState(false)
  const [allocationSheetOpen, setAllocationSheetOpen] = useState(false)
  const [editingAllocation, setEditingAllocation] = useState<AssetAllocation | null>(null)
  const [moveOpen, setMoveOpen] = useState(false)
  const [setTotalOpen, setSetTotalOpen] = useState(false)
  const [setTotalText, setSetTotalText] = useState('')
  const [setTotalTargetId, setSetTotalTargetId] = useState<number | null>(null)
  const [setTotalBusy, setSetTotalBusy] = useState(false)
  const [setTotalError, setSetTotalError] = useState<string | null>(null)
  const [txnSheetOpen, setTxnSheetOpen] = useState(false)
  const [editingTxn, setEditingTxn] = useState<TransactionInterface | null>(null)

  const handleSaved = () => setReloadKey((k) => k + 1)
  const openAddAllocation = () => {
    setEditingAllocation(null)
    setAllocationSheetOpen(true)
  }
  const openEditAllocation = (alloc: AssetAllocation) => {
    setEditingAllocation(alloc)
    setAllocationSheetOpen(true)
  }

  // Mobile parses with Number(id); empty/NaN/non-finite ids are not found.
  const rawId = route.params?.id ?? ''
  const assetId = Number(rawId)
  const idValid = rawId.trim().length > 0 && Number.isFinite(assetId)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      if (!idValid) {
        if (!cancelled) setState({ status: 'not-found' })
        return
      }
      try {
        const asset = await getAssetById(assetId)
        if (cancelled) return
        if (!asset) {
          setState({ status: 'not-found' })
          return
        }
        // Allocations are part of the detail; history / transactions /
        // zakat failures must not sink the whole screen, so each degrades
        // to an empty list.
        const [allocations, history, transactions, linkable, zakatCategories] = await Promise.all([
          getAllocations(assetId),
          getAssetHistory(assetId).catch(() => [] as AssetHistoryEntry[]),
          getAllTransactions().catch(() => [] as TransactionInterface[]),
          getLinkableAccounts().catch(() => [] as LinkableAccount[]),
          getAllCategories().catch(() => [] as ZakatTrackerDto[]),
        ])
        if (cancelled) return
        setState({
          status: 'ready',
          asset,
          allocations,
          history: history.slice(0, 20),
          transactions,
          linkable,
          zakatCategories,
        })
      } catch (err) {
        if (!cancelled) {
          setState({ status: 'error', message: err instanceof Error ? err.message : String(err) })
        }
      }
    })()
    return () => {
      cancelled = true
    }
  }, [assetId, idValid, reloadKey])

  const handleDelete = () => {
    if (deleting || state.status !== 'ready') return
    setDeleting(true)
    setDeleteError(null)
    ;(async () => {
      try {
        await deleteAsset(state.asset.id)
        goBack()
      } catch (err) {
        setDeleting(false)
        setConfirmDelete(false)
        setDeleteError(err instanceof Error ? err.message : String(err))
      }
    })()
  }

  const ready = state.status === 'ready' ? state : null
  const setTotalTargets = ready ? ready.allocations.filter(canTakeDifference) : []
  // What the account really holds, money held for others included (mobile).
  const currentTotal = ready ? round2(ready.allocations.reduce((s, a) => s + a.amount, 0)) : 0
  const cashLine = ready
    ? (ready.allocations.find((a) => a.is_default && a.category === 'CASH') ??
        ready.allocations.find((a) => a.category === 'CASH') ??
        null)
    : null

  const openSetTotal = () => {
    if (!ready) return
    setSetTotalText(currentTotal.toFixed(2))
    setSetTotalTargetId((setTotalTargets.find((a) => a.is_default) ?? setTotalTargets[0])?.id ?? null)
    setSetTotalError(null)
    setSetTotalOpen(true)
  }

  const handleSetTotal = () => {
    if (setTotalBusy || !ready || setTotalTargetId == null) return
    const parsed = Number(setTotalText)
    if (setTotalText.trim() === '' || !Number.isFinite(parsed)) {
      setSetTotalError('Enter a valid amount')
      return
    }
    setSetTotalBusy(true)
    setSetTotalError(null)
    ;(async () => {
      try {
        await setAccountTotal(ready.asset.id, round2(parsed), setTotalTargetId)
        setSetTotalBusy(false)
        setSetTotalOpen(false)
        handleSaved()
      } catch (err) {
        setSetTotalBusy(false)
        setSetTotalError(err instanceof Error ? err.message : String(err))
      }
    })()
  }

  // AccountActivity rows (mobile): a transaction belongs here when its
  // From/To line is one of this account's lines (own allocations, or a
  // linkable line mapped back to this asset for the other side's name).
  const txnRows: TxnRow[] = (() => {
    if (!ready) return []
    const lineById = new Map(ready.linkable.map((l) => [l.allocation_id, l]))
    const ownIds = new Set(ready.allocations.map((a) => a.id))
    const here = (id: number | null) =>
      id != null && (ownIds.has(id) || lineById.get(id)?.asset_id === ready.asset.id)
    const out: TxnRow[] = []
    for (const txn of ready.transactions) {
      const from = txn.allocation_id != null ? lineById.get(txn.allocation_id) : undefined
      const to = txn.to_allocation_id != null ? lineById.get(txn.to_allocation_id) : undefined
      const fromHere = here(txn.allocation_id)
      const toHere = here(txn.to_allocation_id)
      if (!fromHere && !toHere) continue
      const date = shortDate(txn.occurred_at)
      if (txn.type === 'transfer') {
        const direction: 1 | -1 | 0 = fromHere && toHere ? 0 : toHere ? 1 : -1
        const other =
          direction === 0
            ? 'Between its lines'
            : direction === 1
              ? `From ${from?.account_name ?? 'another account'}`
              : `To ${to?.account_name ?? 'another account'}`
        out.push({ txn, direction, subtitle: [other, date].filter(Boolean).join(' · ') })
      } else {
        const kind = txn.category ? categoryLabel(txn.type, txn.category) : TRANSACTION_TYPE_LABELS[txn.type]
        out.push({
          txn,
          direction: INFLOW_TRANSACTION_TYPES.includes(txn.type) ? 1 : -1,
          subtitle: [kind, date, txn.capture_source ? 'Auto' : null].filter(Boolean).join(' · '),
        })
      }
    }
    return out
  })()

  const monthTotals = (() => {
    const now = new Date()
    let inflow = 0
    let outflow = 0
    for (const { txn, direction } of txnRows) {
      const d = new Date(txn.occurred_at)
      if (Number.isNaN(d.getTime()) || d.getFullYear() !== now.getFullYear() || d.getMonth() !== now.getMonth()) continue
      if (direction === 1) inflow += txn.amount
      else if (direction === -1) outflow += txn.amount
    }
    return { inflow: round2(inflow), outflow: round2(outflow) }
  })()

  // AccountZakat rows (mobile): this account's counted part per category,
  // each against the category-wide DTO (value / nisab / zakat_due / haul).
  const zakatRows = (() => {
    if (!ready) return [] as { category: string; here: number; dto: ZakatTrackerDto | undefined }[]
    const byCategory = new Map<string, number>()
    for (const a of ready.allocations) {
      if (!a.is_mine || !a.is_zakatable) continue
      byCategory.set(a.category, (byCategory.get(a.category) ?? 0) + a.amount)
    }
    return [...byCategory.entries()]
      .map(([category, here]) => ({
        category,
        here: round2(here),
        dto: ready.zakatCategories.find((c) => c.category === category),
      }))
      .sort((a, b) => b.here - a.here)
  })()
  const zakatLeft = ready ? ready.allocations.filter((a) => exclusionReason(a) !== null) : []
  const zakatSourceDto = zakatRows.find((r) => r.dto)?.dto

  const zakatSrcLabel = zakatSourceDto ? nisabSourceLabel(zakatSourceDto) : null
  const setTotalParsed = setTotalText.trim() === '' ? NaN : Number(setTotalText)
  const setTotalValid = Number.isFinite(setTotalParsed)
  const setTotalDelta = setTotalValid ? round2(setTotalParsed - currentTotal) : 0
  const setTotalTarget = setTotalTargets.find((a) => a.id === setTotalTargetId) ?? null
  const setTotalHint = !setTotalValid
    ? 'Type the total the account holds now.'
    : setTotalDelta === 0
      ? 'Same as now. Nothing to change.'
      : `${setTotalTarget?.label?.trim() || ready?.asset.name || 'The chosen line'} ${
          setTotalDelta > 0 ? 'goes up' : 'goes down'
        } by ${formatRM(Math.abs(setTotalDelta))}, to ${formatRM(round2((setTotalTarget?.amount ?? 0) + setTotalDelta))}.`

  const openAddTxn = () => {
    setEditingTxn(null)
    setTxnSheetOpen(true)
  }
  const openEditTxn = (txn: TransactionInterface) => {
    setEditingTxn(txn)
    setTxnSheetOpen(true)
  }

  return (
    <View layout={{ flex: 1 }} style={{ background: palette.ground }}>
    <ScreenFrame title="Account details" onBack={goBack} dock={false}>
      {state.status === 'loading' ? (
        <View layout={{ flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 24 }}>
          <Text color={palette.inkSoft} numberOfLines={1} iosRenderer="core-text">Loading account…</Text>
        </View>
      ) : state.status === 'error' ? (
        <View layout={{ flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 24 }}>
          <Text color={palette.ember} fontWeight="semibold" numberOfLines={1} iosRenderer="core-text">Couldn’t load account</Text>
          <Text color={palette.inkSoft} layout={{ marginTop: 8 }} numberOfLines={4}>{state.message}</Text>
        </View>
      ) : state.status === 'not-found' ? (
        <View layout={{ flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 24 }}>
          <Text color={palette.ink} fontWeight="semibold" numberOfLines={1} iosRenderer="core-text">Not found</Text>
          <Text color={palette.inkSoft} layout={{ marginTop: 8 }} numberOfLines={2}>This account doesn’t exist or was deleted.</Text>
        </View>
      ) : (
        <ScrollView layout={{ flex: 1 }}>
          <ScrollViewContent layout={{ padding: 20, paddingTop: 8, paddingBottom: 40 }}>
            {(() => {
              const a = state.asset
              const categoryLabel = a.categories.map((c) => CATEGORY_LABELS[c] ?? c).join(' · ')
              const heroParts: string[] = []
              if (categoryLabel) heroParts.push(categoryLabel)
              if (a.platform?.trim()) heroParts.push(a.platform.trim())
              heroParts.push(a.status)
              return (
                <Plate layout={{ marginBottom: 16 }}>
                  <Text color={palette.inkSoft} fontSize={13} numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
                    {a.name}
                  </Text>
                  <Text color={palette.inkBright} font={fontDisplay} fontSize={28} layout={{ marginTop: 4 }} numberOfLines={1} iosRenderer="core-text">
                    {formatRM(a.price)}
                  </Text>
                  <Text color={palette.inkSoft} fontSize={12} layout={{ marginTop: 6 }} numberOfLines={2}>
                    {heroParts.join(' · ')}
                  </Text>
                  {a.profit_percent != null ? (
                    <Text color={palette.inkSoft} fontSize={12} layout={{ marginTop: 4 }} numberOfLines={1} iosRenderer="core-text">
                      {`${round2(a.profit_percent) >= 0 ? '+' : '-'}${Math.abs(a.profit_percent).toFixed(1)}% since cost`}
                    </Text>
                  ) : null}
                  {round2(a.not_mine_total) !== 0 ? (
                    <Text color={palette.inkFaint} fontSize={12} layout={{ marginTop: 4 }} numberOfLines={1} iosRenderer="core-text">
                      {`${formatRM(a.not_mine_total)} belongs to others (not counted)`}
                    </Text>
                  ) : null}
                  {a.note?.trim() ? (
                    <Text color={palette.inkSoft} fontSize={13} layout={{ marginTop: 8 }} numberOfLines={4}>
                      {a.note.trim()}
                    </Text>
                  ) : null}
                  {isoDatePart(a.created_at) ? (
                    <Text color={palette.inkFaint} fontSize={12} layout={{ marginTop: 8 }} numberOfLines={1} iosRenderer="core-text">
                      {`Created ${isoDatePart(a.created_at)}`}
                    </Text>
                  ) : null}
                  <View layout={{ marginTop: 12 }}>
                    <SilverButton label="Edit account" variant="secondary" full onPress={() => setEditAccountOpen(true)} />
                  </View>
                </Plate>
              )
            })()}

            <Text color={palette.inkBright} font={fontSansSemiBold} fontSize={17} layout={{ marginBottom: 8 }} numberOfLines={1} iosRenderer="core-text">
              Allocations
            </Text>
            {state.allocations.length === 0 ? (
              <Plate layout={{ marginBottom: 16 }}>
                <Text color={palette.inkSoft} fontSize={13} numberOfLines={2}>No allocations yet.</Text>
              </Plate>
            ) : (
              state.allocations.map((alloc) => {
                const label = alloc.label?.trim() ? alloc.label.trim() : state.asset.name
                const qty = quantityLabel(alloc)
                const tags: string[] = []
                if (qty) tags.push(qty)
                if (alloc.is_default) tags.push('Default')
                if (!alloc.is_mine) tags.push('Not mine')
                if (!alloc.is_zakatable) tags.push('Not zakatable')
                return (
                  <View
                    key={alloc.id}
                    layout={{ padding: 12, marginBottom: 8 }}
                    style={{ background: palette.plate, borderColor: palette.hairlineSoft, cornerRadius: 12 }}
                  >
                    <View layout={{ flexDirection: 'row', alignItems: 'center' }}>
                      <View layout={{ flex: 1 }}>
                        <Text color={palette.inkBright} fontSize={15} fontWeight="semibold" numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
                          {label}
                        </Text>
                        <Text color={categoryColor(alloc.category)} fontSize={12} layout={{ marginTop: 2 }} numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
                          {tags.length > 0
                            ? `${CATEGORY_LABELS[alloc.category] ?? alloc.category} · ${tags.join(' · ')}`
                            : (CATEGORY_LABELS[alloc.category] ?? alloc.category)}
                        </Text>
                      </View>
                      <Text color={palette.inkBright} fontSize={15} fontWeight="semibold" numberOfLines={1} iosRenderer="core-text">
                        {formatRM(alloc.amount)}
                      </Text>
                    </View>
                    <View layout={{ flexDirection: 'row', justifyContent: 'flex-end', marginTop: 4 }}>
                      <SilverButton label="Edit" variant="text" onPress={() => openEditAllocation(alloc)} />
                    </View>
                  </View>
                )
              })
            )}
            <View layout={{ gap: 8, marginBottom: 16 }}>
              <SilverButton label="Add allocation" variant="secondary" full onPress={openAddAllocation} />
              {!setTotalOpen && setTotalTargets.length > 0 ? (
                <SilverButton label="Set total" variant="secondary" full onPress={openSetTotal} />
              ) : null}
              {canMoveMoney(state.allocations) ? (
                <SilverButton label="Move money" variant="secondary" full onPress={() => setMoveOpen(true)} />
              ) : null}
            </View>

            {setTotalOpen ? (
              <View
                layout={{ padding: 12, marginBottom: 16 }}
                style={{ background: palette.plate, borderColor: palette.hairlineSoft, cornerRadius: 12 }}
              >
                <Text {...fieldLabelText()}>New total</Text>
                <View layout={fieldBoxLayout()} style={fieldBoxStyle()}>
                  <Text color={palette.inkSoft} fontSize={16} lineHeight={22} layout={{ marginRight: 8 }}>
                    RM
                  </Text>
                  <MoneyInput
                    placeholder="0.00"
                    value={setTotalText}
                    onChangeText={setSetTotalText}
                    editable={!setTotalBusy}
                    layout={{ flex: 1 }}
                  />
                </View>
                <Dropdown
                  label="The difference goes to"
                  value={setTotalTargetId != null ? String(setTotalTargetId) : ''}
                  options={setTotalTargets.map((a) => ({
                    value: String(a.id),
                    label: `${a.label?.trim() || state.asset.name} · ${formatRM(a.amount)}${a.is_default ? ' · Default' : ''}`,
                  }))}
                  onChange={(v) => setSetTotalTargetId(v ? Number(v) : null)}
                />
                <Text color={palette.inkSoft} fontSize={13} lineHeight={18} layout={{ marginTop: 8, marginBottom: 8 }} numberOfLines={3}>
                  {setTotalHint}
                </Text>
                {setTotalError ? (
                  <Text color={palette.ember} fontSize={13} layout={{ marginBottom: 8 }} numberOfLines={4}>
                    {`Couldn’t set total: ${setTotalError}`}
                  </Text>
                ) : null}
                <View layout={{ gap: 8 }}>
                  <SilverButton
                    label={setTotalBusy ? 'Saving…' : 'Save'}
                    variant="primary"
                    full
                    loading={setTotalBusy}
                    disabled={setTotalBusy || !setTotalValid || setTotalTargetId == null || setTotalDelta === 0}
                    onPress={handleSetTotal}
                  />
                  <SilverButton label="Cancel" variant="secondary" full disabled={setTotalBusy} onPress={() => setSetTotalOpen(false)} />
                </View>
              </View>
            ) : null}

            <Text color={palette.inkBright} font={fontSansSemiBold} fontSize={17} layout={{ marginTop: 8, marginBottom: 8 }} numberOfLines={1} iosRenderer="core-text">
              Zakat
            </Text>
            <Plate layout={{ marginBottom: 16 }}>
              {zakatRows.length === 0 ? (
                <Text color={palette.inkSoft} fontSize={13} numberOfLines={3}>
                  {`Nothing in ${state.asset.name} counts toward zakat yet.`}
                </Text>
              ) : (
                zakatRows.map((r, i) => {
                  const dto = r.dto
                  const unknown = !dto || dto.nisab_reached === null || dto.nisab === null
                  const reached = dto?.nisab_reached === true
                  const share = dto && dto.value > 0 ? round2((r.here / dto.value) * dto.zakat_due) : 0
                  const days = dto?.next_due_date ? daysUntil(dto.next_due_date) : null
                  const status = unknown ? 'Nisab unavailable' : reached ? 'Above nisab' : 'Below nisab'
                  return (
                    <View key={r.category} layout={{ paddingVertical: 12 }}>
                      {i > 0 ? <View layout={{ height: 1, marginBottom: 12 }} style={{ background: palette.hairlineSoft }} /> : null}
                      <View layout={{ flexDirection: 'row', alignItems: 'center' }}>
                        <Text color={palette.inkBright} fontSize={15} fontWeight="semibold" layout={{ flex: 1 }} numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
                          {CATEGORY_LABELS[r.category as AssetCategory] ?? r.category}
                        </Text>
                        <Text color={reached ? palette.verdigrisLt : palette.inkSoft} fontSize={12} fontWeight="semibold" numberOfLines={1} iosRenderer="core-text">
                          {status}
                        </Text>
                      </View>
                      <Text color={palette.inkBright} fontSize={20} fontWeight="semibold" layout={{ marginTop: 6 }} numberOfLines={1} iosRenderer="core-text">
                        {formatRM(r.here)}
                      </Text>
                      <Text color={palette.inkSoft} fontSize={12} numberOfLines={1} iosRenderer="core-text">
                        in this account
                      </Text>
                      {unknown ? (
                        <Text color={palette.inkSoft} fontSize={12} layout={{ marginTop: 6 }} numberOfLines={2}>
                          {"Zakat can't be worked out until nisab is available."}
                        </Text>
                      ) : dto ? (
                        <>
                          <Text color={palette.inkSoft} fontSize={12} layout={{ marginTop: 6 }} numberOfLines={1} iosRenderer="core-text">
                            {`${formatRM(dto.value)} in all accounts · Nisab ${formatRM(dto.nisab ?? 0)}`}
                          </Text>
                          <View layout={{ flexDirection: 'row', marginTop: 10 }}>
                            <View layout={{ flex: 1 }}>
                              <Text color={palette.inkSoft} fontSize={12} numberOfLines={1} iosRenderer="core-text">Zakat on this account</Text>
                              <Text color={reached ? palette.inkBright : palette.inkSoft} fontSize={14} fontWeight="semibold" layout={{ marginTop: 2 }} numberOfLines={1} iosRenderer="core-text">
                                {reached ? formatRM(share) : 'None due'}
                              </Text>
                              <Text color={palette.inkFaint} fontSize={11} numberOfLines={1} iosRenderer="core-text">
                                {reached ? "2.5% of its part" : 'Under nisab'}
                              </Text>
                            </View>
                            <View layout={{ flex: 1 }}>
                              <Text color={palette.inkSoft} fontSize={12} numberOfLines={1} iosRenderer="core-text">
                                {days !== null && days <= 0 ? 'Haul completed' : 'Haul completes'}
                              </Text>
                              <Text color={palette.inkBright} fontSize={14} fontWeight="semibold" layout={{ marginTop: 2 }} numberOfLines={1} iosRenderer="core-text">
                                {dto.next_due_date ? (isoDatePart(dto.next_due_date) ?? dto.next_due_date) : 'Not started'}
                              </Text>
                              <Text color={palette.inkFaint} fontSize={11} numberOfLines={1} iosRenderer="core-text">
                                {dto.next_due_date
                                  ? [days !== null && days > 0 ? `in ${days} ${days === 1 ? 'day' : 'days'}` : null, dto.next_due_date_hijri]
                                      .filter(Boolean)
                                      .join(' · ')
                                  : 'Starts when nisab is held'}
                              </Text>
                            </View>
                          </View>
                        </>
                      ) : null}
                    </View>
                  )
                })
              )}
              {zakatLeft.length > 0 ? (
                <View layout={{ marginTop: 4 }}>
                  {zakatRows.length > 0 ? <View layout={{ height: 1, marginBottom: 10 }} style={{ background: palette.hairlineSoft }} /> : null}
                  {zakatLeft.map((a) => (
                    <Text key={a.id} color={palette.inkSoft} fontSize={12} layout={{ marginBottom: 6 }} numberOfLines={3}>
                      {`${a.label?.trim() || state.asset.name} is left out. ${exclusionReason(a)}.`}
                    </Text>
                  ))}
                </View>
              ) : null}
              {zakatSrcLabel ? (
                <Text color={palette.inkFaint} fontSize={11} layout={{ marginTop: 2 }} numberOfLines={2}>
                  {`Nisab from ${zakatSrcLabel}`}
                </Text>
              ) : null}
            </Plate>

            <Text color={palette.inkBright} font={fontSansSemiBold} fontSize={17} layout={{ marginTop: 8, marginBottom: 8 }} numberOfLines={1} iosRenderer="core-text">
              {`Transactions${txnRows.length > 0 ? ` (${txnRows.length})` : ''}`}
            </Text>
            {txnRows.length > 0 ? (
              <Text color={palette.inkSoft} fontSize={13} layout={{ marginBottom: 8 }} numberOfLines={1} iosRenderer="core-text">
                {`This month: in ${formatRM(monthTotals.inflow)} · out ${formatRM(monthTotals.outflow)}`}
              </Text>
            ) : null}
            {txnRows.length === 0 ? (
              <Plate layout={{ marginBottom: 16 }}>
                <Text color={palette.inkSoft} fontSize={13} numberOfLines={3}>
                  Nothing recorded in this account yet. Payments you add or capture with it appear here.
                </Text>
              </Plate>
            ) : (
              <View layout={{ marginBottom: 16 }}>
                {txnRows.slice(0, 50).map(({ txn, direction, subtitle }) => {
                  const label = txn.description?.trim() ? txn.description.trim() : TRANSACTION_TYPE_LABELS[txn.type]
                  const sign = direction === 1 ? '+' : direction === -1 ? '-' : ''
                  return (
                    <View
                      key={txn.id}
                      layout={{ flexDirection: 'row', alignItems: 'center', padding: 12, marginBottom: 8 }}
                      style={{ background: palette.plate, borderColor: palette.hairlineSoft, cornerRadius: 12 }}
                    >
                      <View layout={{ flex: 1 }}>
                        <Text color={palette.inkBright} fontSize={15} fontWeight="semibold" numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
                          {label}
                        </Text>
                        <Text color={palette.inkSoft} fontSize={12} layout={{ marginTop: 2 }} numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
                          {subtitle}
                        </Text>
                      </View>
                      <Text
                        color={direction === 1 ? palette.verdigrisLt : palette.inkBright}
                        fontSize={15}
                        fontWeight="semibold"
                        layout={{ marginLeft: 12 }}
                        numberOfLines={1}
                        iosRenderer="core-text"
                      >
                        {`${sign}${formatRM(txn.amount)}`}
                      </Text>
                      <SilverButton label="Edit" variant="text" onPress={() => openEditTxn(txn)} />
                    </View>
                  )
                })}
              </View>
            )}
            <View layout={{ marginBottom: 16 }}>
              <SilverButton label="Add transaction" variant="secondary" full onPress={openAddTxn} />
            </View>

            <Text color={palette.inkBright} font={fontSansSemiBold} fontSize={17} layout={{ marginTop: 8, marginBottom: 8 }} numberOfLines={1} iosRenderer="core-text">
              Value history
            </Text>
            {state.history.length === 0 ? (
              <Plate layout={{ marginBottom: 16 }}>
                <Text color={palette.inkSoft} fontSize={13} numberOfLines={2}>No value history yet.</Text>
              </Plate>
            ) : (
              state.history.map((h) => {
                const date = isoDatePart(h.recorded_at) ?? h.recorded_at
                const qty = h.quantity != null ? ` · ${h.quantity}` : ''
                return (
                  <View
                    key={h.id}
                    layout={{ flexDirection: 'row', alignItems: 'center', padding: 12, marginBottom: 8 }}
                    style={{ background: palette.plate, borderColor: palette.hairlineSoft, cornerRadius: 12 }}
                  >
                    <Text color={palette.inkSoft} fontSize={13} layout={{ flex: 1 }} numberOfLines={1} iosRenderer="core-text">
                      {`${date}${qty}`}
                    </Text>
                    <Text color={palette.inkBright} fontSize={14} fontWeight="semibold" numberOfLines={1} iosRenderer="core-text">
                      {h.price != null ? formatRM(h.price) : '—'}
                    </Text>
                  </View>
                )
              })
            )}

            {deleteError ? (
              <Text color={palette.ember} fontSize={13} layout={{ marginTop: 8, marginBottom: 8 }} numberOfLines={4}>
                {`Delete failed: ${deleteError}`}
              </Text>
            ) : null}
            {confirmDelete ? (
              <View layout={{ marginTop: 8, gap: 8 }}>
                <Text color={palette.inkSoft} fontSize={13} numberOfLines={2}>
                  Delete this account and all its allocations? This cannot be undone.
                </Text>
                <SilverButton label="Delete account" variant="danger" full loading={deleting} onPress={handleDelete} />
                <SilverButton label="Cancel" variant="secondary" full disabled={deleting} onPress={() => setConfirmDelete(false)} />
              </View>
            ) : (
              <View layout={{ marginTop: 8 }}>
                <SilverButton label="Delete account" variant="danger" full onPress={() => setConfirmDelete(true)} />
              </View>
            )}
          </ScrollViewContent>
        </ScrollView>
      )}
    </ScreenFrame>
    <AssetSheet
      visible={editAccountOpen}
      asset={state.status === 'ready' ? state.asset : null}
      onClose={() => setEditAccountOpen(false)}
      onSaved={handleSaved}
    />
    <AllocationSheet
      visible={allocationSheetOpen}
      asset={state.status === 'ready' ? { id: state.asset.id, name: state.asset.name } : { id: assetId, name: '' }}
      allocation={editingAllocation}
      onClose={() => setAllocationSheetOpen(false)}
      onSaved={handleSaved}
    />
    <MoveMoneySheet
      visible={moveOpen}
      asset={state.status === 'ready' ? { id: state.asset.id, name: state.asset.name } : { id: assetId, name: '' }}
      allocations={state.status === 'ready' ? state.allocations : []}
      formatRM={formatRM}
      onClose={() => setMoveOpen(false)}
      onSaved={handleSaved}
    />
    <TransactionSheet
      visible={txnSheetOpen}
      transaction={editingTxn}
      initialType="expense"
      initialAllocationId={cashLine?.id ?? null}
      onClose={() => {
        setTxnSheetOpen(false)
        setEditingTxn(null)
      }}
      onSaved={handleSaved}
    />
    </View>
  )
}
