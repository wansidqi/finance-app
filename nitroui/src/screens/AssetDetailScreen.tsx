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
import type { AssetAllocation, AssetCategory, AssetInterface } from '../interface/asset'
import {
  deleteAsset,
  getAllocations,
  getAssetById,
  getAssetHistory,
  type AssetHistoryEntry,
} from '../local/asset-service'
import { round2 } from '../local/money'

// Real asset detail (mobile app/asset/[id].tsx -> components/asset):
// account hero, allocations and value history. Edit account (AssetSheet),
// per-allocation edit/add/delete (AllocationSheet) and move money between
// lines (MoveMoneySheet) are ported; set-total / transactions / zakat
// sections from mobile are NOT ported yet — TODO. Delete account stays a
// simple tap-to-confirm inline state, then pops back via goBack()
// (AssetSheet's own delete instead reloads into the not-found state).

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

function quantityLabel(a: AssetAllocation): string | null {
  if (a.quantity == null) return null
  const qty = Number.isInteger(a.quantity) ? String(a.quantity) : String(round2(a.quantity))
  return a.unit?.trim() ? `${qty} ${a.unit.trim()}` : qty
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
        // Allocations are part of the detail; a history failure must not
        // sink the whole screen, so it degrades to an empty list.
        const [allocations, history] = await Promise.all([
          getAllocations(assetId),
          getAssetHistory(assetId).catch(() => [] as AssetHistoryEntry[]),
        ])
        if (cancelled) return
        setState({ status: 'ready', asset, allocations, history: history.slice(0, 20) })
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
              {canMoveMoney(state.allocations) ? (
                <SilverButton label="Move money" variant="secondary" full onPress={() => setMoveOpen(true)} />
              ) : null}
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
    </View>
  )
}
