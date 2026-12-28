import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  ScrollView,
  ScrollViewContent,
  TapGestureRecognizer,
  View,
  useKeyboardInset,
  useRootContext,
  type StyleProps,
  type ViewProps,
} from 'nitro-ui-renderer'
import { SvgXml } from 'nitro-ui-svg'
import { AppText } from '../components/silver/app-text'
import { Plate } from '../components/silver/plate'
import { HeroCard } from '../components/silver/hero-card'
import { ScreenFrame } from '../components/silver/screen-frame'
import { SilverButton } from '../components/silver/silver-button'
import { IconButton } from '../components/silver/icon-button'
import { VerdictFigure } from '../components/silver/verdict-figure'
import { EngravedBar } from '../components/silver/engraved-bar'
import { Seal } from '../components/silver/seal'
import { AmountField } from '../components/silver/amount-field'
import { SilverIcon } from '../components/silver/silver-icon'
import { ErrorState, LoadingRows } from '../components/silver/screen-state'
import { categoryColor, CONTENT_INSET, palette } from '../constants/palette'
import { formatFriendlyDate } from '../constants/format'
import { haptic } from '../constants/motion'
import { useDestinationNav } from '../hooks/use-destination-nav'
import { useFormatRM } from '../hooks/use-format-rm'
import { AssetSheet } from '../components/asset/asset-sheet'
import { AllocationSheet, canMoveMoney, MoveMoneySheet } from '../components/asset/allocation-sheet'
import { TransactionSheet } from '../components/transactions/transaction-sheet'
import { categoryLabel, TRANSACTION_TYPE_LABELS } from '../components/transactions/category'
import type { AssetAllocation, AssetCategory, AssetInterface } from '../interface/asset'
import { INFLOW_TRANSACTION_TYPES, type TransactionInterface } from '../interface/transaction'
import { MALAYSIA_STATE_LABELS } from '../interface/nisab-state'
import { effectiveMonthlyPayment, type LiabilityInterface } from '../interface/liability'
import type { ZakatTrackerDto } from '../interface/zakat'
import type { AccountCaptureRule, LinkableAccount } from '../local/capture-account-service'
import { round2 } from '../local/money'
import { useQueryClient } from '@tanstack/react-query'
import { useGetAllocations, useGetAssetHistory, useGetAssetsById, useSetAccountTotal } from '../services/asset'
import { useGetLiabilities } from '../services/liability'
import { useGetTransactions } from '../services/transaction'
import { useAccountCaptureRules, useLinkableAccounts } from '../services/transaction-capture'
import { useGetZakatCategories } from '../services/zakat'

// Pixel-exact port of mobile/app/asset/[id].tsx + components/asset/detail-*.tsx,
// account-{actions,activity,zakat,split,trend,links}.tsx onto nitro primitives.
// Layout order/geometry mirror mobile: HeroCard (name, verdict, profit, trend,
// split, held-for-others) -> Set total / Move money actions -> About plate ->
// Allocations plate -> Zakat plate -> Transactions plate -> Linked plate.
// Data layer is mobile's too: the ported react-query hooks (services/asset,
// services/transaction, services/zakat, services/liability,
// services/transaction-capture) replace the old one-shot Promise.all load;
// history/transactions/zakat/liabilities/linkable/capture each degrade to []
// while pending or on failure, allocations stay part of the detail.
// Committed nitro behaviours kept: set-total is an inline
// panel in mobile sheet copy (no SetTotalSheet component exists in nitro);
// allocation rows open AllocationSheet directly (no allocation detail sheet in
// nitro; its editor carries delete); the header pencil opens AssetSheet's edit
// mode (which carries rename/note/delete, folding mobile's AccountOptionsSheet
// into it). Amount colours follow mobile account-activity: inflow verdigrisLt,
// outflow/inline ink (never ember), hide-amounts labels sign-less RM****.

/** Mobile add-asset CATEGORY_LABEL (short forms used by tags/split/zakat). */
const CATEGORY_LABEL: Record<AssetCategory, string> = {
  CASH: 'Cash',
  GOLD: 'Gold',
  CRYPTO: 'Crypto',
  STOCK: 'Stocks',
}
const MASKED = 'RM****'
const SOFT_ON_HERO = 'rgba(255,255,255,0.72)'
const DEFAULT_LINE_EXPLAINER =
  "This is the account's payment line. Transactions linked to this account, typed in or caught from " +
  'payment alerts, add to or deduct from this line. Anything not tied to a specific line lands here too.'

/** Root-view width in points (sheet.tsx pattern; no useWindowDimensions in the renderer). */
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

type TapBoxProps = {
  onPress: () => void
  layout?: ViewProps['layout']
  style?: StyleProps
  disabled?: boolean
  hapticSelect?: boolean
  children?: ReactNode
}

/** Mobile Pressable/TouchableOpacity: a View carrying a tap recognizer. */
function TapBox({ onPress, layout, style, disabled, hapticSelect, children }: TapBoxProps) {
  const latest = useRef({ onPress, disabled, hapticSelect })
  latest.current = { onPress, disabled, hapticSelect }
  const tap = useMemo(() => {
    const recognizer = new TapGestureRecognizer()
    recognizer.onTap = () => {
      const { onPress: cb, disabled: d, hapticSelect: hs } = latest.current
      if (d) return
      if (hs) haptic.select()
      cb()
    }
    return recognizer
  }, [])
  return (
    <View isUserInteractionEnabled={!disabled} layout={layout} style={style} gestureRecognizers={[tap]}>
      {children}
    </View>
  )
}

/** Lines that can take the set-total difference (mobile canTakeDifference). */
const canTakeDifference = (a: AssetAllocation): boolean => !a.use_live_gold_price

/** Why an allocation is left out of zakat, in the user's words (mobile). */
function exclusionReason(a: AssetAllocation): string | null {
  if (!a.is_mine) return "Held for someone else, so it isn't counted"
  if (!a.is_zakatable) return 'Marked not zakatable'
  return null
}

/** SQLite stamps are "YYYY-MM-DD HH:MM:SS" (UTC) or ISO; both parse to a time (mobile parseStamp). */
function parseStamp(s: string): number {
  const t = Date.parse(/Z|[+-]\d\d:?\d\d$/.test(s) ? s : s.replace(' ', 'T') + 'Z')
  return Number.isNaN(t) ? 0 : t
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
function shortDateFromTime(t: number): string {
  const d = new Date(t)
  return `${d.getDate()} ${MONTHS[d.getMonth()]}`
}
function shortDate(iso: string): string | null {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return null
  return `${d.getDate()} ${MONTHS[d.getMonth()]}`
}

function daysUntil(iso: string): number {
  return Math.ceil((new Date(iso).getTime() - Date.now()) / 86_400_000)
}

function nisabSourceLabel(s: ZakatTrackerDto['nisab_source']): string | null {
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

type TxnRow = {
  txn: TransactionInterface
  /** +1 money came into this account, -1 went out, 0 moved between its own lines. */
  direction: 1 | -1 | 0
  subtitle: string
}

/** One history row, as returned by the asset-history query. */
type AssetHistoryEntry = NonNullable<ReturnType<typeof useGetAssetHistory>['data']>[number]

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
      liabilities: LiabilityInterface[]
      captureRules: AccountCaptureRule[]
    }

const TREND_RANGES = [
  { key: '30d', label: '30 days', days: 30 },
  { key: '6m', label: '6 months', days: 182 },
  { key: 'all', label: 'All', days: null },
] as const
type TrendRangeKey = (typeof TREND_RANGES)[number]['key']
const PLOT_H = 72
const PLOT_PAD = 4
const DAY_MS = 86_400_000

export function AssetDetailScreen({ route }: { route: { params: { id: string } } }) {
  const nav = useDestinationNav()
  const { formatRM, hideAmounts, setHideAmounts } = useFormatRM()
  const winW = useWindowWidth()
  const keyboardInset = useKeyboardInset()
  const queryClient = useQueryClient()
  const [editAccountOpen, setEditAccountOpen] = useState(false)
  const [previewSkeleton, setPreviewSkeleton] = useState(false)
  const [allocationSheetOpen, setAllocationSheetOpen] = useState(false)
  const [editingAllocation, setEditingAllocation] = useState<AssetAllocation | null>(null)
  const [expandedDefaultId, setExpandedDefaultId] = useState<number | null>(null)
  const [moveOpen, setMoveOpen] = useState(false)
  const [setTotalOpen, setSetTotalOpen] = useState(false)
  const [setTotalText, setSetTotalText] = useState('')
  const [setTotalTargetId, setSetTotalTargetId] = useState<number | null>(null)
  const [setTotalBusy, setSetTotalBusy] = useState(false)
  const [setTotalError, setSetTotalError] = useState<string | null>(null)
  const [txnSheetOpen, setTxnSheetOpen] = useState(false)
  const [editingTxn, setEditingTxn] = useState<TransactionInterface | null>(null)

  // Sheet mutations already invalidate their queries on success; this stays
  // as a harmless blanket refresh for the sheets' onSaved callbacks.
  const handleSaved = () => {
    void queryClient.invalidateQueries()
  }
  const retry = () => {
    void queryClient.resetQueries()
  }
  const openAddAllocation = () => {
    setEditingAllocation(null)
    setAllocationSheetOpen(true)
  }
  const openEditAllocation = (alloc: AssetAllocation) => {
    setEditingAllocation(alloc)
    setAllocationSheetOpen(true)
  }

  // Mobile parses with Number(id); empty/NaN/non-finite ids are not found.
  // The hooks take no enabled flag, so an invalid id queries the harmless
  // id 0 and the state derivation below short-circuits to not-found before
  // any of that data is used.
  const rawId = route.params?.id ?? ''
  const assetId = Number(rawId)
  const idValid = rawId.trim().length > 0 && Number.isFinite(assetId)
  const safeId = idValid ? assetId : 0

  const assetQuery = useGetAssetsById(safeId)
  const allocationsQuery = useGetAllocations(safeId)
  const historyQuery = useGetAssetHistory(safeId)
  const transactionsQuery = useGetTransactions()
  const linkableQuery = useLinkableAccounts()
  const zakatQuery = useGetZakatCategories()
  const liabilitiesQuery = useGetLiabilities()
  const captureRulesQuery = useAccountCaptureRules(safeId)
  const { mutateAsync: setAccountTotal } = useSetAccountTotal()

  // Same gating as the old sequential load: the asset resolves first (data
  // null is not-found, a query error is the error screen), then allocations
  // as part of the detail; history / transactions / zakat / liabilities /
  // linkable / capture degrade to [] while pending or on failure.
  const state: LoadState = !idValid
    ? { status: 'not-found' }
    : assetQuery.isError
      ? {
          status: 'error',
          message: assetQuery.error instanceof Error ? assetQuery.error.message : String(assetQuery.error),
        }
      : assetQuery.data === null
        ? { status: 'not-found' }
        : allocationsQuery.isError && assetQuery.data
          ? {
              status: 'error',
              message:
                allocationsQuery.error instanceof Error
                  ? allocationsQuery.error.message
                  : String(allocationsQuery.error),
            }
          : !assetQuery.data || !allocationsQuery.data
            ? { status: 'loading' }
            : {
                status: 'ready',
                asset: assetQuery.data,
                allocations: allocationsQuery.data,
                history: historyQuery.data ?? [],
                transactions: transactionsQuery.data ?? [],
                linkable: linkableQuery.data ?? [],
                zakatCategories: zakatQuery.data ?? [],
                liabilities: liabilitiesQuery.data ?? [],
                captureRules: captureRulesQuery.data ?? [],
              }

  const ready = state.status === 'ready' ? state : null
  const setTotalTargets = ready ? ready.allocations.filter(canTakeDifference) : []
  // What the account really holds, money held for others included (mobile set-total).
  const currentTotal = ready ? round2(ready.allocations.reduce((s, a) => s + a.amount, 0)) : 0
  // Payments move cash lines only; the default one first (mobile).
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
        await setAccountTotal({ assetId: ready.asset.id, total: round2(parsed), allocationId: setTotalTargetId })
        setSetTotalBusy(false)
        setSetTotalOpen(false)
      } catch (err) {
        setSetTotalBusy(false)
        setSetTotalError(err instanceof Error ? err.message : String(err))
      }
    })()
  }

  // AccountActivity rows (mobile): a transaction belongs here when its
  // From/To line is one of this account's lines.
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
        } by ${formatRM(Math.abs(setTotalDelta), { decimals: true })}, to ${formatRM(round2((setTotalTarget?.amount ?? 0) + setTotalDelta), { decimals: true })}.`

  const openAddTxn = () => {
    setEditingTxn(null)
    setTxnSheetOpen(true)
  }
  const openEditTxn = (txn: TransactionInterface) => {
    setEditingTxn(txn)
    setTxnSheetOpen(true)
  }

  const headerRight = (
    <>
      <IconButton
        icon={hideAmounts ? 'eye-off-outline' : 'eye-outline'}
        label={hideAmounts ? 'Show amounts' : 'Hide amounts'}
        onPress={() => setHideAmounts(!hideAmounts)}
      />
      <IconButton
        icon="create-outline"
        label="Edit account"
        disabled={!ready}
        onPress={() => setEditAccountOpen(true)}
      />
    </>
  )

  if (state.status === 'not-found') {
    return (
      <View layout={{ flex: 1, alignItems: 'center', justifyContent: 'center' }} style={{ background: palette.ground }}>
        <AppText fontSize={15} lineHeight={22} color={palette.inkSoft} numberOfLines={1} iosRenderer="core-text">
          Account not found
        </AppText>
      </View>
    )
  }

  return (
    <ScreenFrame title="Account details" onBack={nav.back} dock={false} devSkeleton={{ active: previewSkeleton, onToggle: () => setPreviewSkeleton((v) => !v) }} right={headerRight}>
      {state.status === 'loading' || previewSkeleton ? (
        <ScrollView layout={{ flex: 1 }} showsVerticalScrollIndicator={false} contentInsetAdjustmentBehavior="never">
          <ScrollViewContent layout={{ paddingHorizontal: CONTENT_INSET, paddingTop: 8, paddingBottom: 40 }}>
            <LoadingRows count={4} />
          </ScrollViewContent>
        </ScrollView>
      ) : state.status === 'error' ? (
        <ScrollView layout={{ flex: 1 }} showsVerticalScrollIndicator={false} contentInsetAdjustmentBehavior="never">
          <ScrollViewContent layout={{ paddingHorizontal: CONTENT_INSET, paddingTop: 8, paddingBottom: 40 }}>
            <ErrorState message={state.message} onRetry={retry} />
          </ScrollViewContent>
        </ScrollView>
      ) : ready ? (
        <ScrollView layout={{ flex: 1 }} showsVerticalScrollIndicator={false} contentInsetAdjustmentBehavior="never">
          <ScrollViewContent
            layout={{ paddingHorizontal: CONTENT_INSET, paddingTop: 8, paddingBottom: 40 + keyboardInset }}
          >
            <HeroCard>
              <AppText fontWeight="medium" fontSize={14} lineHeight={20} color={palette.ink} numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
                {ready.asset.name}
              </AppText>
              {/* Stretch + clip so VerdictFigure always gets the full HeroCard content box its shrink estimate assumes. */}
              <View layout={{ marginTop: 4, alignSelf: 'stretch', overflow: 'hidden' }}>
                <VerdictFigure amount={formatRM(ready.asset.price, { decimals: true })} />
              </View>
              {ready.asset.profit_percent != null ? (
                <AppText fontWeight="semibold" fontSize={14} lineHeight={20} color={palette.ink} layout={{ marginTop: 8 }} numberOfLines={1} iosRenderer="core-text">
                  {`${ready.asset.profit_percent >= 0 ? '+' : '−'}${Math.abs(ready.asset.profit_percent).toFixed(1)}% since cost`}
                </AppText>
              ) : null}
              <AccountTrend history={ready.history} current={ready.asset.price} plotWidth={winW > 0 ? winW - 86 : 0} />
              <AccountSplit
                parts={(() => {
                  const subtotals = new Map<AssetCategory, number>()
                  for (const a of ready.allocations) {
                    if (!a.is_mine) continue
                    subtotals.set(a.category, (subtotals.get(a.category) ?? 0) + a.amount)
                  }
                  return [...subtotals.entries()].map(([category, value]) => ({ category, value }))
                })()}
              />
              {!!ready.asset.not_mine_total ? (
                <AppText fontSize={13} lineHeight={18} color={palette.ink} layout={{ marginTop: 12 }} numberOfLines={2}>
                  {`${formatRM(ready.asset.not_mine_total)} belongs to others (not counted)`}
                </AppText>
              ) : null}
            </HeroCard>

            <AccountActions
              canSetTotal={ready.allocations.some(canTakeDifference)}
              onSetTotal={openSetTotal}
              canMoveMoney={canMoveMoney(ready.allocations)}
              onMoveMoney={() => setMoveOpen(true)}
            />

            {setTotalOpen ? (
              <View layout={{ marginBottom: 36 }}>
                <Plate>
                  <View layout={{ marginBottom: 16 }}>
                    <AmountField label="New total" value={setTotalText} onChangeText={setSetTotalText} editable={!setTotalBusy} />
                  </View>
                  <AppText fontWeight="medium" fontSize={13} lineHeight={16} color={palette.inkSoft} layout={{ marginBottom: 6 }} numberOfLines={1} iosRenderer="core-text">
                    The difference goes to
                  </AppText>
                  {setTotalTargets.map((a, i) => {
                    const selected = a.id === setTotalTargetId
                    const title = a.label?.trim() || ready.asset.name
                    return (
                      <View key={a.id}>
                        {i > 0 ? <View layout={{ height: 1 }} style={{ background: palette.hairlineSoft }} /> : null}
                        <TapBox
                          onPress={() => setSetTotalTargetId(a.id)}
                          disabled={setTotalBusy}
                          hapticSelect
                          layout={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52, paddingVertical: 8 }}
                        >
                          <View
                            layout={{ width: 20, height: 20, borderWidth: 1, alignItems: 'center', justifyContent: 'center' }}
                            style={{ borderColor: selected ? palette.verdigrisLt : palette.hairline, cornerRadius: 10 }}
                          >
                            {selected ? (
                              <View layout={{ width: 10, height: 10 }} style={{ background: palette.verdigrisLt, cornerRadius: 5 }} />
                            ) : null}
                          </View>
                          <AppText fontWeight="semibold" fontSize={15} lineHeight={20} color={palette.ink} layout={{ flex: 1 }} numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
                            {`${title}${a.is_default ? '  ·  Default' : ''}`}
                          </AppText>
                          <AppText fontSize={14} lineHeight={20} color={palette.inkSoft} numberOfLines={1} iosRenderer="core-text">
                            {formatRM(a.amount, { decimals: true })}
                          </AppText>
                        </TapBox>
                      </View>
                    )
                  })}
                  <AppText fontSize={13} lineHeight={20} color={palette.inkSoft} layout={{ marginTop: 12, marginBottom: 12 }} numberOfLines={4}>
                    {setTotalHint}
                  </AppText>
                  {setTotalError ? (
                    <AppText fontSize={13} lineHeight={18} color={palette.ember} layout={{ marginBottom: 12 }} numberOfLines={4}>
                      {`Couldn’t set total: ${setTotalError}`}
                    </AppText>
                  ) : null}
                  <View layout={{ gap: 8 }}>
                    <SilverButton
                      label="Save"
                      variant="primary"
                      full
                      loading={setTotalBusy}
                      disabled={setTotalBusy || !setTotalValid || setTotalTargetId == null || setTotalDelta === 0}
                      onPress={handleSetTotal}
                    />
                    <SilverButton label="Cancel" variant="secondary" full disabled={setTotalBusy} onPress={() => setSetTotalOpen(false)} />
                  </View>
                </Plate>
              </View>
            ) : null}

            <View layout={{ marginBottom: 36 }}>
              <AppText fontWeight="semibold" fontSize={17} lineHeight={24} color={palette.inkBright} layout={{ marginBottom: 12 }} numberOfLines={1} iosRenderer="core-text">
                About this account
              </AppText>
              <Plate>
                <View layout={{ paddingVertical: 4 }}>
                  <AppText fontWeight="semibold" fontSize={15} lineHeight={20} color={palette.ink} numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
                    {ready.asset.name}
                  </AppText>
                  {!!ready.asset.platform ? (
                    <AppText fontSize={13} lineHeight={18} color={palette.inkSoft} layout={{ marginTop: 4 }} numberOfLines={2}>
                      {`Platform: ${ready.asset.platform}`}
                    </AppText>
                  ) : null}
                  {!!ready.asset.note ? (
                    <AppText fontSize={14} lineHeight={20} color={palette.inkSoft} layout={{ marginTop: 8 }} numberOfLines={4}>
                      {ready.asset.note}
                    </AppText>
                  ) : null}
                  <View layout={{ height: 1, marginTop: 12 }} style={{ background: palette.hairlineSoft }} />
                  <View layout={{ flexDirection: 'row', paddingTop: 12 }}>
                    <View layout={{ flex: 1 }}>
                      <AppText fontSize={12} lineHeight={16} color={palette.inkSoft} numberOfLines={1} iosRenderer="core-text">
                        Created
                      </AppText>
                      <AppText fontWeight="semibold" fontSize={13} lineHeight={18} color={palette.ink} layout={{ marginTop: 2 }} numberOfLines={1} iosRenderer="core-text">
                        {formatFriendlyDate(ready.asset.created_at)}
                      </AppText>
                    </View>
                    {ready.asset.updated_at ? (
                      <>
                        <View layout={{ width: 1, marginVertical: 2 }} style={{ background: palette.hairlineSoft }} />
                        <View layout={{ flex: 1, paddingLeft: 16 }}>
                          <AppText fontSize={12} lineHeight={16} color={palette.inkSoft} numberOfLines={1} iosRenderer="core-text">
                            Updated
                          </AppText>
                          <AppText fontWeight="semibold" fontSize={13} lineHeight={18} color={palette.ink} layout={{ marginTop: 2 }} numberOfLines={1} iosRenderer="core-text">
                            {formatFriendlyDate(ready.asset.updated_at)}
                          </AppText>
                        </View>
                      </>
                    ) : null}
                  </View>
                </View>
              </Plate>
            </View>

            <View layout={{ marginBottom: 36 }}>
              <View layout={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
                <AppText fontWeight="semibold" fontSize={17} lineHeight={24} color={palette.inkBright} numberOfLines={1} iosRenderer="core-text">
                  Allocations
                </AppText>
                <TapBox onPress={openAddAllocation} layout={{ minHeight: 44, justifyContent: 'center' }}>
                  <AppText fontWeight="semibold" fontSize={14} lineHeight={20} color={palette.verdigrisLt} numberOfLines={1} iosRenderer="core-text">
                    Add
                  </AppText>
                </TapBox>
              </View>
              <Plate>
                {ready.allocations.length === 0 ? (
                  <AppText fontSize={14} lineHeight={20} color={palette.inkSoft} layout={{ paddingVertical: 4 }} numberOfLines={3}>
                    Add what is in this account: cash, tokens, gold, shares, or money held for someone else.
                  </AppText>
                ) : (
                  ready.allocations.map((a, i) => {
                    const name = a.label?.trim() || ready.asset.name
                    const mine = a.is_mine
                    const profit =
                      a.cost_basis !== null && a.cost_basis > 0 ? ((a.amount - a.cost_basis) / a.cost_basis) * 100 : null
                    const qty = a.quantity !== null && a.category !== 'CASH' ? `${a.quantity}${a.unit ? ` ${a.unit}` : ''}` : null
                    const gain = a.cost_basis !== null && a.cost_basis > 0 ? a.amount - a.cost_basis : null
                    const unitPrice = a.quantity && a.quantity > 0 && a.category !== 'CASH' ? a.amount / a.quantity : null
                    const detailLine = [
                      qty,
                      unitPrice !== null ? `${formatRM(unitPrice, { decimals: true })} each` : null,
                      gain !== null
                        ? `${gain >= 0 ? '+' : '−'}${formatRM(Math.abs(gain), { decimals: true })}${profit !== null ? ` (${profit >= 0 ? '+' : '−'}${Math.abs(profit).toFixed(1)}%)` : ''}`
                        : null,
                    ]
                      .filter(Boolean)
                      .join('  ·  ')
                    const defaultOpen = expandedDefaultId === a.id
                    return (
                      <View key={a.id}>
                        {i > 0 ? <View layout={{ height: 1 }} style={{ background: palette.hairlineSoft }} /> : null}
                        <TapBox
                          onPress={() => {
                            haptic.select()
                            openEditAllocation(a)
                          }}
                          layout={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingVertical: 10 }}
                        >
                          <View layout={{ flex: 1 }}>
                            <AppText fontWeight="semibold" fontSize={14} lineHeight={20} color={palette.ink} numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
                              {name}
                            </AppText>
                            <View layout={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6, marginTop: 4 }}>
                              {a.is_default ? (
                                <TapBox
                                  onPress={() => setExpandedDefaultId((cur) => (cur === a.id ? null : a.id))}
                                  hapticSelect
                                  layout={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 2, borderWidth: 1 }}
                                  style={{ borderColor: palette.verdigrisLt, cornerRadius: 999 }}
                                >
                                  <AppText fontWeight="semibold" fontSize={11} lineHeight={16} color={palette.verdigrisLt} numberOfLines={1} iosRenderer="core-text">
                                    Default
                                  </AppText>
                                  <SilverIcon name="information-circle-outline" size={12} color={palette.verdigrisLt} />
                                </TapBox>
                              ) : null}
                              <Tag label={CATEGORY_LABEL[a.category]} dot={categoryColor(a.category)} />
                              {!mine && a.is_zakatable ? <Tag label="Not mine" /> : null}
                              {!a.is_zakatable ? <Tag label="Not zakatable" /> : null}
                            </View>
                            {a.is_default && defaultOpen ? (
                              <View
                                layout={{ width: '100%', paddingHorizontal: 12, paddingVertical: 8, marginTop: 4 }}
                                style={{ background: palette.plateHi, cornerRadius: 12 }}
                              >
                                <AppText fontSize={12} lineHeight={17} color={palette.inkSoft} numberOfLines={6}>
                                  {DEFAULT_LINE_EXPLAINER}
                                </AppText>
                              </View>
                            ) : null}
                            {detailLine !== '' ? (
                              <AppText fontSize={12} lineHeight={16} color={palette.inkSoft} layout={{ marginTop: 4 }} numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
                                {detailLine}
                              </AppText>
                            ) : null}
                          </View>
                          <AppText fontWeight="semibold" fontSize={14} lineHeight={20} color={mine ? palette.ink : palette.inkSoft} numberOfLines={1} iosRenderer="core-text">
                            {formatRM(a.amount, { decimals: true })}
                          </AppText>
                          <SilverIcon name="chevron-forward" size={16} color={palette.inkSoft} />
                        </TapBox>
                      </View>
                    )
                  })
                )}
              </Plate>
            </View>

            <AccountZakat
              allocations={ready.allocations}
              accountName={ready.asset.name}
              categories={ready.zakatCategories}
              onOpenZakat={() => nav.open('zakat')}
            />

            <AccountActivity
              rows={txnRows}
              monthInflow={monthTotals.inflow}
              monthOutflow={monthTotals.outflow}
              onOpen={openEditTxn}
              onAdd={openAddTxn}
              onViewAll={() => nav.open('activity')}
            />

            <AccountLinks
              paid={ready.liabilities.filter((l) => l.pay_from_asset_id === ready.asset.id && l.status !== 'INACTIVE')}
              rules={ready.captureRules}
              onOpenCommitments={() => nav.open('commitment')}
            />
          </ScrollViewContent>
        </ScrollView>
      ) : null}
      <AssetSheet
        visible={editAccountOpen}
        asset={ready ? ready.asset : null}
        onClose={() => setEditAccountOpen(false)}
        onSaved={handleSaved}
      />
      <AllocationSheet
        visible={allocationSheetOpen}
        asset={ready ? { id: ready.asset.id, name: ready.asset.name } : { id: assetId, name: '' }}
        allocation={editingAllocation}
        onClose={() => setAllocationSheetOpen(false)}
        onSaved={handleSaved}
      />
      <MoveMoneySheet
        visible={moveOpen}
        asset={ready ? { id: ready.asset.id, name: ready.asset.name } : { id: assetId, name: '' }}
        allocations={ready ? ready.allocations : []}
        formatRM={(v) => formatRM(v)}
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
    </ScreenFrame>
  )
}

function Tag({ label, dot }: { label: string; dot?: string }) {
  return (
    <View
      layout={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 2, borderWidth: 1 }}
      style={{ borderColor: palette.hairline, cornerRadius: 999 }}
    >
      {dot ? <View layout={{ width: 8, height: 8 }} style={{ background: dot, cornerRadius: 4 }} /> : null}
      <AppText fontSize={11} lineHeight={16} color={palette.inkSoft} numberOfLines={1} iosRenderer="core-text">
        {label}
      </AppText>
    </View>
  )
}

/** Mobile account-actions.tsx: Set total / Move money plates row under the hero. */
function AccountActions({
  canSetTotal,
  onSetTotal,
  canMoveMoney: canMove,
  onMoveMoney,
}: {
  canSetTotal: boolean
  onSetTotal: () => void
  canMoveMoney: boolean
  onMoveMoney: () => void
}) {
  if (!canSetTotal && !canMove) return <View layout={{ height: 36 }} />
  return (
    <View layout={{ flexDirection: 'row', gap: 12, marginTop: 24, marginBottom: 36 }}>
      {canSetTotal ? (
        <ActionPlateButton label="Set total" icon="calculator-outline" onPress={onSetTotal} />
      ) : null}
      {canMove ? <ActionPlateButton label="Move money" icon="swap-horizontal-outline" onPress={onMoveMoney} /> : null}
    </View>
  )
}

function ActionPlateButton({
  label,
  icon,
  onPress,
}: {
  label: string
  icon: string
  onPress: () => void
}) {
  return (
    <TapBox
      onPress={onPress}
      hapticSelect
      layout={{
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
        minHeight: 52,
        borderWidth: 1,
        paddingHorizontal: 16,
      }}
      style={{ borderColor: palette.hairline, background: palette.plate, cornerRadius: 16 }}
    >
      <SilverIcon name={icon} size={20} color={palette.verdigrisLt} />
      <AppText fontWeight="bold" fontSize={15} lineHeight={20} color={palette.ink} numberOfLines={1} iosRenderer="core-text">
        {label}
      </AppText>
    </TapBox>
  )
}

/** Mobile account-trend.tsx: step line over 30d/6m/All, rendered as one SvgXml (ReportsScreen pattern). */
function AccountTrend({
  history,
  current,
  plotWidth,
}: {
  history: AssetHistoryEntry[]
  current: number
  plotWidth: number
}) {
  const { formatRM, hideAmounts } = useFormatRM()
  const [range, setRange] = useState<TrendRangeKey>('30d')

  const view = useMemo(() => {
    const now = Date.now()
    const entries = history
      .filter((h) => h.price !== null)
      .map((h) => ({ t: parseStamp(h.recorded_at), v: h.price as number }))
      .sort((a, b) => a.t - b.t)
    if (entries.length === 0) return null
    const days = TREND_RANGES.find((r) => r.key === range)!.days
    const from = days === null ? entries[0].t : now - days * DAY_MS
    const before = [...entries].reverse().find((e) => e.t <= from)
    const inside = entries.filter((e) => e.t > from)
    const pts = [{ t: Math.max(from, entries[0].t), v: (before ?? inside[0] ?? entries[0]).v }, ...inside]
    pts.push({ t: now, v: current })
    if (pts.length < 2 || pts[pts.length - 1].t - pts[0].t < DAY_MS / 2) return null
    const start = pts[0].v
    return { pts, start, delta: current - start, percent: start > 0 ? ((current - start) / start) * 100 : null }
  }, [history, range, current])

  const chart = useMemo(() => {
    if (!view || plotWidth <= 0) return null
    const { pts } = view
    const t0 = pts[0].t
    const t1 = pts[pts.length - 1].t
    const vs = pts.map((p) => p.v)
    let lo = Math.min(...vs)
    let hi = Math.max(...vs)
    if (hi - lo < 1) {
      lo -= 1
      hi += 1
    }
    const x = (t: number) => PLOT_PAD + ((t - t0) / (t1 - t0 || 1)) * (plotWidth - PLOT_PAD * 2)
    const y = (v: number) => PLOT_PAD + (1 - (v - lo) / (hi - lo)) * (PLOT_H - PLOT_PAD * 2)
    let d = `M ${x(pts[0].t).toFixed(2)} ${y(pts[0].v).toFixed(2)}`
    for (let i = 1; i < pts.length; i++) {
      d += ` L ${x(pts[i].t).toFixed(2)} ${y(pts[i - 1].v).toFixed(2)} L ${x(pts[i].t).toFixed(2)} ${y(pts[i].v).toFixed(2)}`
    }
    const xml =
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${plotWidth} ${PLOT_H}">` +
      `<line x1="0" x2="${plotWidth}" y1="${PLOT_H - 0.5}" y2="${PLOT_H - 0.5}" stroke="rgba(255,255,255,0.18)" stroke-width="1"/>` +
      `<path d="${d}" stroke="${palette.verdigrisLt}" stroke-width="2" fill="none" stroke-linejoin="round"/>` +
      `</svg>`
    return { xml, t0 }
  }, [view, plotWidth])

  const up = (view?.delta ?? 0) >= 0
  const changeText = view
    ? view.delta === 0
      ? 'No change'
      : `${up ? '+' : '−'}${formatRM(Math.abs(view.delta), { decimals: true })}${view.percent !== null && !hideAmounts ? `  (${up ? '+' : '−'}${Math.abs(view.percent).toFixed(1)}%)` : ''}`
    : null

  return (
    <View layout={{ marginTop: 20 }}>
      <View layout={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 32 }}>
        {/* flexShrink/minWidth 0: the change string ellipsizes in its flex share instead of squeezing the shrink-0 range tabs. */}
        <AppText fontWeight="semibold" fontSize={14} lineHeight={20} color="#FFFFFF" layout={{ flex: 1, flexShrink: 1, minWidth: 0 }} numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
          {changeText ?? 'Value over time'}
        </AppText>
        <View layout={{ flexDirection: 'row', flexShrink: 0 }}>
          {TREND_RANGES.map((r) => {
            const active = r.key === range
            return (
              <TapBox
                key={r.key}
                onPress={() => {
                  if (!active) haptic.select()
                  setRange(r.key)
                }}
                layout={{ minHeight: 32, justifyContent: 'center', paddingHorizontal: 8, flexShrink: 0 }}
              >
                <AppText
                  fontWeight={active ? 'semibold' : 'regular'}
                  fontSize={12}
                  lineHeight={16}
                  color={active ? '#FFFFFF' : SOFT_ON_HERO}
                  numberOfLines={1}
                  iosRenderer="core-text"
                  // Fixed label width (measured advances at 12px + slack):
                  // an unconstrained Text gets squeezed/ellipsized when the
                  // change string beside the tabs is wide ('6m' → '6…').
                  layout={{ flexShrink: 0, width: r.key === 'all' ? 20 : r.key === '30d' ? 30 : 24 }}
                >
                  {r.key === 'all' ? 'All' : r.key === '30d' ? '30d' : '6m'}
                </AppText>
              </TapBox>
            )
          })}
        </View>
      </View>
      <View layout={{ marginTop: 4 }}>
        {chart ? (
          <>
            <SvgXml xml={chart.xml} layout={{ width: plotWidth, height: PLOT_H }} />
            <View layout={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 4 }}>
              <AppText fontSize={11} lineHeight={16} color={SOFT_ON_HERO} numberOfLines={1} iosRenderer="core-text">
                {shortDateFromTime(chart.t0)}
              </AppText>
              <AppText fontSize={11} lineHeight={16} color={SOFT_ON_HERO} numberOfLines={1} iosRenderer="core-text">
                Today
              </AppText>
            </View>
          </>
        ) : (
          <AppText fontSize={13} lineHeight={18} color={SOFT_ON_HERO} layout={{ paddingVertical: 12 }} numberOfLines={3}>
            {view === null && history.length > 0
              ? 'Nothing has changed in this time yet.'
              : 'The trend appears once the value has changed a few times.'}
          </AppText>
        )}
      </View>
    </View>
  )
}

/** Mobile account-split.tsx: proportional bar + legend, only for mixed-category accounts. */
function AccountSplit({ parts }: { parts: { category: AssetCategory; value: number }[] }) {
  const { formatRM } = useFormatRM()
  const shown = parts.filter((p) => p.value > 0).sort((a, b) => b.value - a.value)
  const total = shown.reduce((s, p) => s + p.value, 0)
  if (shown.length < 2 || total <= 0) return null
  return (
    <View layout={{ marginTop: 16 }}>
      <View layout={{ height: 10 }} style={{ background: 'rgba(255,255,255,0.12)', cornerRadius: 5 }}>
        <View layout={{ flexDirection: 'row', height: 10, overflow: 'hidden' }} style={{ cornerRadius: 5 }}>
          {shown.map((p, i) => (
            <View
              key={p.category}
              layout={{ width: `${(p.value / total) * 100}%`, height: 10, paddingRight: i < shown.length - 1 ? 2 : 0 }}
            >
              <View layout={{ flex: 1, height: 10 }} style={{ background: categoryColor(p.category) }} />
            </View>
          ))}
        </View>
      </View>
      <View layout={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 16, rowGap: 4, marginTop: 8 }}>
        {shown.map((p) => (
          <View key={p.category} layout={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <View
              layout={{ width: 10, height: 10, borderWidth: 1 }}
              style={{ background: categoryColor(p.category), borderColor: 'rgba(255,255,255,0.6)', cornerRadius: 5 }}
            />
            <AppText fontSize={12} lineHeight={16} color={SOFT_ON_HERO} numberOfLines={1} iosRenderer="core-text">
              {`${CATEGORY_LABEL[p.category]} ${formatRM(p.value)}`}
            </AppText>
          </View>
        ))}
      </View>
    </View>
  )
}

/** Mobile account-zakat.tsx: per-category block against its DTO, left-out lines, nisab source. */
function AccountZakat({
  allocations,
  accountName,
  categories,
  onOpenZakat,
}: {
  allocations: AssetAllocation[]
  accountName: string
  categories: ZakatTrackerDto[]
  onOpenZakat: () => void
}) {
  const { formatRM } = useFormatRM()
  const counted = allocations.filter((a) => a.is_mine && a.is_zakatable)
  const left = allocations.filter((a) => exclusionReason(a) !== null)
  const byCategory = new Map<string, number>()
  for (const a of counted) byCategory.set(a.category, (byCategory.get(a.category) ?? 0) + a.amount)
  const rows = [...byCategory.entries()]
    .map(([category, here]) => ({ category, here, dto: categories.find((c) => c.category === category) }))
    .sort((a, b) => b.here - a.here)
  const source = rows.find((r) => r.dto)?.dto?.nisab_source
  const src = source ? nisabSourceLabel(source) : null

  return (
    <View layout={{ marginBottom: 36 }}>
      <View layout={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
        <AppText fontWeight="semibold" fontSize={17} lineHeight={24} color={palette.inkBright} numberOfLines={1} iosRenderer="core-text">
          Zakat
        </AppText>
        <TapBox onPress={onOpenZakat} layout={{ flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 44 }}>
          <AppText fontWeight="semibold" fontSize={14} lineHeight={20} color={palette.verdigrisLt} numberOfLines={1} iosRenderer="core-text">
            All zakat
          </AppText>
          <SilverIcon name="chevron-forward" size={16} color={palette.verdigrisLt} />
        </TapBox>
      </View>
      <Plate>
        {rows.length === 0 ? (
          <AppText fontSize={14} lineHeight={20} color={palette.inkSoft} numberOfLines={3}>
            {`Nothing in ${accountName} counts toward zakat yet.`}
          </AppText>
        ) : (
          rows.map((r, i) => {
            const dto = r.dto
            const reached = dto?.nisab_reached === true
            const unknown = !dto || dto.nisab_reached === null || dto.nisab === null
            const share = dto && dto.value > 0 ? (r.here / dto.value) * dto.zakat_due : 0
            const days = dto?.next_due_date ? daysUntil(dto.next_due_date) : null
            const due = dto?.haul_status === 'DUE' || dto?.haul_status === 'OVERDUE'
            const ratio = dto && dto.nisab ? Math.min(dto.value / dto.nisab, 1) : 0
            const status = unknown ? 'Nisab unavailable' : reached ? 'Above nisab' : 'Below nisab'
            return (
              <View key={r.category}>
                {i > 0 ? <View layout={{ height: 1 }} style={{ background: palette.hairlineSoft }} /> : null}
                <View layout={{ paddingVertical: 16, paddingTop: i === 0 ? 0 : 16 }}>
                  <View layout={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                    <View layout={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      <View
                        layout={{ width: 10, height: 10, borderWidth: 1 }}
                        style={{ background: categoryColor(r.category), borderColor: palette.hairline, cornerRadius: 5 }}
                      />
                      <AppText fontWeight="semibold" fontSize={15} lineHeight={20} color={palette.ink} numberOfLines={1} iosRenderer="core-text">
                        {CATEGORY_LABEL[r.category as AssetCategory] ?? r.category}
                      </AppText>
                    </View>
                    {due && dto?.next_due_date ? (
                      <Seal
                        label={
                          dto.haul_status === 'OVERDUE'
                            ? 'Overdue'
                            : `Due ${shortDate(dto.next_due_date) ?? dto.next_due_date.slice(5, 10)}`
                        }
                        delay={300}
                      />
                    ) : (
                      <AppText fontWeight="semibold" fontSize={13} lineHeight={18} color={reached ? palette.verdigrisLt : palette.inkSoft} numberOfLines={1} iosRenderer="core-text">
                        {status}
                      </AppText>
                    )}
                  </View>
                  <AppText fontWeight="semibold" fontSize={22} lineHeight={28} color={palette.inkBright} layout={{ marginTop: 8 }} numberOfLines={1} iosRenderer="core-text">
                    {formatRM(r.here, { decimals: true })}
                  </AppText>
                  <AppText fontSize={12} lineHeight={16} color={palette.inkSoft} numberOfLines={1} iosRenderer="core-text">
                    in this account
                  </AppText>
                  {!unknown && dto && dto.nisab !== null ? (
                    <View layout={{ marginTop: 12 }}>
                      <EngravedBar widthPercent={ratio * 100} height={8} tone={reached ? 'ok' : 'plain'} />
                      <View layout={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 6 }}>
                        <AppText fontSize={12} lineHeight={16} color={palette.inkSoft} numberOfLines={1} iosRenderer="core-text">
                          {`${formatRM(dto.value)} in all accounts`}
                        </AppText>
                        <AppText fontSize={12} lineHeight={16} color={palette.inkSoft} numberOfLines={1} iosRenderer="core-text">
                          {`Nisab ${formatRM(dto.nisab, { alwaysShow: true })}`}
                        </AppText>
                      </View>
                    </View>
                  ) : null}
                  {unknown ? (
                    <AppText fontSize={13} lineHeight={18} color={palette.inkSoft} layout={{ marginTop: 8 }} numberOfLines={3}>
                      {"Zakat can't be worked out until nisab is available."}
                    </AppText>
                  ) : null}
                  {!unknown && dto ? (
                    <View layout={{ flexDirection: 'row', marginTop: 16 }}>
                      <View layout={{ flex: 1, paddingRight: 12 }}>
                        <AppText fontSize={12} lineHeight={16} color={palette.inkSoft} numberOfLines={1} iosRenderer="core-text">
                          Zakat on this account
                        </AppText>
                        <AppText fontWeight="semibold" fontSize={15} lineHeight={20} color={reached ? palette.ink : palette.inkSoft} layout={{ marginTop: 2 }} numberOfLines={1} iosRenderer="core-text">
                          {reached ? formatRM(share, { decimals: true }) : 'None due'}
                        </AppText>
                        <AppText fontSize={12} lineHeight={16} color={palette.inkFaint} numberOfLines={1} iosRenderer="core-text">
                          {reached ? '2.5% of its part' : 'Under nisab'}
                        </AppText>
                      </View>
                      <View layout={{ width: 1, marginVertical: 2 }} style={{ background: palette.hairlineSoft }} />
                      <View layout={{ flex: 1, paddingLeft: 16 }}>
                        <AppText fontSize={12} lineHeight={16} color={palette.inkSoft} numberOfLines={1} iosRenderer="core-text">
                          {days !== null && days <= 0 ? 'Haul completed' : 'Haul completes'}
                        </AppText>
                        <AppText fontWeight="semibold" fontSize={15} lineHeight={20} color={palette.ink} layout={{ marginTop: 2 }} numberOfLines={1} iosRenderer="core-text">
                          {dto.next_due_date ? formatFriendlyDate(dto.next_due_date) : 'Not started'}
                        </AppText>
                        <AppText fontSize={12} lineHeight={16} color={palette.inkFaint} numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
                          {dto.next_due_date
                            ? [days !== null && days > 0 ? `in ${days} ${days === 1 ? 'day' : 'days'}` : null, dto.next_due_date_hijri]
                                .filter(Boolean)
                                .join(' · ')
                            : 'Starts when nisab is held'}
                        </AppText>
                      </View>
                    </View>
                  ) : null}
                </View>
              </View>
            )
          })
        )}
        {left.length > 0 ? (
          <View>
            {rows.length > 0 ? <View layout={{ height: 1 }} style={{ background: palette.hairlineSoft }} /> : null}
            <View layout={{ paddingTop: 12 }}>
              {left.map((a) => (
                <View key={a.id} layout={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8, marginBottom: 6 }}>
                  <View layout={{ marginTop: 2 }}>
                    <SilverIcon name="remove-circle-outline" size={15} color={palette.inkSoft} />
                  </View>
                  <AppText fontSize={13} lineHeight={18} color={palette.inkSoft} layout={{ flex: 1 }} numberOfLines={3}>
                    {`${a.label?.trim() || accountName} is left out. ${exclusionReason(a)}.`}
                  </AppText>
                </View>
              ))}
            </View>
          </View>
        ) : null}
        {src ? (
          <AppText fontSize={12} lineHeight={16} color={palette.inkFaint} layout={{ marginTop: 8 }} numberOfLines={2}>
            {`Nisab from ${src}`}
          </AppText>
        ) : null}
      </Plate>
    </View>
  )
}

/** Mobile account-activity.tsx (detail instance): heading + count + add, month line, plate rows, View-all footer. */
function AccountActivity({
  rows,
  monthInflow,
  monthOutflow,
  onOpen,
  onAdd,
  onViewAll,
}: {
  rows: TxnRow[]
  monthInflow: number
  monthOutflow: number
  onOpen: (txn: TransactionInterface) => void
  onAdd: () => void
  onViewAll: () => void
}) {
  const { formatRM, hideAmounts } = useFormatRM()
  // Mobile caps the plate's inner scroll at five 62pt rows; the first five are
  // its visible window, the rest live on Activity via the footer.
  const visible = rows.slice(0, 5)
  return (
    <View layout={{ marginBottom: 36, marginTop: 20 }}>
      <View layout={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
        <AppText fontWeight="semibold" fontSize={17} lineHeight={24} color={palette.inkBright} layout={{ flex: 1, marginRight: 12 }} numberOfLines={1} iosRenderer="core-text">
          Transactions
        </AppText>
        <AppText fontSize={13} lineHeight={20} color={palette.inkSoft} numberOfLines={1} iosRenderer="core-text">
          {rows.length === 1 ? '1 transaction' : `${rows.length} transactions`}
        </AppText>
        <View layout={{ marginLeft: 4, marginRight: -5 }}>
          <IconButton icon="add" label="Add transaction" onPress={onAdd} />
        </View>
      </View>
      {rows.length > 0 ? (
        <AppText fontSize={13} lineHeight={20} color={palette.inkSoft} layout={{ marginTop: -4, marginBottom: 8 }} numberOfLines={1} iosRenderer="core-text">
          {`This month: in ${formatRM(monthInflow, { decimals: true })}  ·  out ${formatRM(monthOutflow, { decimals: true })}`}
        </AppText>
      ) : null}
      <Plate>
        {rows.length === 0 ? (
          <AppText fontSize={14} lineHeight={20} color={palette.inkSoft} numberOfLines={3}>
            Nothing recorded in this account yet. Payments you add or capture with it appear here.
          </AppText>
        ) : (
          <View>
            {visible.map(({ txn, direction, subtitle }, i) => {
              const label = txn.description?.trim() ? txn.description.trim() : TRANSACTION_TYPE_LABELS[txn.type]
              // Committed nitro masking: sign-less RM**** while hidden (mobile keeps the sign).
              const amountLabel = hideAmounts
                ? MASKED
                : `${direction === 1 ? '+' : direction === -1 ? '−' : ''}${formatRM(txn.amount, { decimals: true })}`
              return (
                <View key={txn.id}>
                  <TapBox
                    onPress={() => onOpen(txn)}
                    layout={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 10, minHeight: 62 }}
                  >
                    <View layout={{ flex: 1, paddingRight: 16 }}>
                      <AppText fontWeight="semibold" fontSize={15} lineHeight={20} color={palette.ink} numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
                        {label}
                      </AppText>
                      <AppText fontSize={13} lineHeight={20} color={palette.inkSoft} layout={{ marginTop: 2 }} numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
                        {subtitle}
                      </AppText>
                    </View>
                    <AppText
                      fontWeight="semibold"
                      fontSize={15}
                      lineHeight={20}
                      color={direction === 1 ? palette.verdigrisLt : palette.ink}
                      numberOfLines={1}
                      iosRenderer="core-text"
                    >
                      {amountLabel}
                    </AppText>
                  </TapBox>
                  {i < visible.length - 1 ? <View layout={{ height: 1 }} style={{ background: palette.hairlineSoft }} /> : null}
                </View>
              )
            })}
          </View>
        )}
        <View layout={{ height: 1, marginTop: 8 }} style={{ background: palette.hairlineSoft }} />
        <TapBox
          onPress={onViewAll}
          layout={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, minHeight: 44 }}
        >
          <AppText fontWeight="semibold" fontSize={14} lineHeight={20} color={palette.verdigrisLt} numberOfLines={1} iosRenderer="core-text">
            View all transactions
          </AppText>
          <SilverIcon name="chevron-forward" size={16} color={palette.verdigrisLt} />
        </TapBox>
      </Plate>
    </View>
  )
}

/** Mobile account-links.tsx: commitments paid from here + payment-alert rules. Renders nothing when neither exists. */
function AccountLinks({
  paid,
  rules,
  onOpenCommitments,
}: {
  paid: LiabilityInterface[]
  rules: AccountCaptureRule[]
  onOpenCommitments: () => void
}) {
  const { formatRM } = useFormatRM()
  if (paid.length === 0 && rules.length === 0) return null
  return (
    <View layout={{ marginBottom: 36 }}>
      <AppText fontWeight="semibold" fontSize={17} lineHeight={24} color={palette.inkBright} layout={{ marginBottom: 12 }} numberOfLines={1} iosRenderer="core-text">
        Linked
      </AppText>
      <Plate>
        {paid.length > 0 ? (
          <View>
            <AppText fontWeight="semibold" fontSize={13} lineHeight={18} color={palette.inkSoft} numberOfLines={1} iosRenderer="core-text">
              Paid from this account
            </AppText>
            {paid.map((l) => (
              <TapBox
                key={l.id}
                onPress={onOpenCommitments}
                layout={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44, paddingVertical: 6 }}
              >
                <AppText fontWeight="semibold" fontSize={14} lineHeight={20} color={palette.ink} layout={{ flex: 1 }} numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
                  {l.name}
                </AppText>
                <AppText fontSize={14} lineHeight={20} color={palette.inkSoft} numberOfLines={1} iosRenderer="core-text">
                  {`${formatRM(effectiveMonthlyPayment(l), { decimals: true })} / month`}
                </AppText>
                <SilverIcon name="chevron-forward" size={16} color={palette.inkSoft} />
              </TapBox>
            ))}
          </View>
        ) : null}
        {rules.length > 0 ? (
          <View layout={{ marginTop: paid.length > 0 ? 8 : 0 }}>
            {paid.length > 0 ? (
              <>
                <View layout={{ height: 1 }} style={{ background: palette.hairlineSoft }} />
                <View layout={{ paddingTop: 12 }}>
                  <AppText fontWeight="semibold" fontSize={13} lineHeight={18} color={palette.inkSoft} numberOfLines={1} iosRenderer="core-text">
                    Payment alerts recorded here
                  </AppText>
                  {rules.map((r) => (
                    <AppText key={`${r.source_app}|${r.account_hint}`} fontSize={14} lineHeight={20} color={palette.ink} layout={{ marginTop: 4 }} numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
                      {`${r.source_app}${r.account_hint ? `  ·  ${r.account_hint}` : ''}`}
                    </AppText>
                  ))}
                </View>
              </>
            ) : (
              <View>
                <AppText fontWeight="semibold" fontSize={13} lineHeight={18} color={palette.inkSoft} numberOfLines={1} iosRenderer="core-text">
                  Payment alerts recorded here
                </AppText>
                {rules.map((r) => (
                  <AppText key={`${r.source_app}|${r.account_hint}`} fontSize={14} lineHeight={20} color={palette.ink} layout={{ marginTop: 4 }} numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
                    {`${r.source_app}${r.account_hint ? `  ·  ${r.account_hint}` : ''}`}
                  </AppText>
                ))}
              </View>
            )}
          </View>
        ) : null}
      </Plate>
    </View>
  )
}
