import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useAtom } from 'jotai'
import { List, ListDataSource, ScrollView, ScrollViewContent, TapGestureRecognizer, Text, View, type ListRenderers } from 'nitro-ui-renderer'
import { fontDisplay } from '../theme/fonts'
import { QuickAddButton, QuickAddSheet } from '../components/silver/quick-add'
import { TransactionSheet } from '../components/transactions/transaction-sheet'
import { ConfirmDeleteModal } from '../components/modal/confirm-delete-modal'
import { ErrorModal } from '../components/modal/error-modal'
import { useErrorModal } from '../components/modal/useErrorModal'
import { IconButton } from '../components/silver/icon-button'
import { SilverButton } from '../components/silver/silver-button'
import { Sheet } from '../components/silver/sheet'
import { SheetHost } from '../components/silver/sheet-host'
import { chipLayout, chipStyle, chipText } from '../components/silver/field-styles'
import { haptic } from '../constants/motion'
import { palette } from '../constants/palette'
import {
  inPeriod,
  monthHeading,
  PERIOD_KINDS,
  periodContaining,
  periodLabel,
  periodNearName,
  shiftPeriod,
  stepBounds,
  type Period,
  type PeriodKind,
} from '../components/transactions/period'
import type { TransactionCategory, TransactionInterface, TransactionType } from '../interface/transaction'
import { round2 } from '../local/money'
import { acknowledgeTransaction, deleteTransaction, getAllTransactions } from '../local/transaction-service'
import { hideAmountsAtom } from '../state/privacy.state'

// Pilot note: rendering uses nitro-ui-renderer's `List` (native recycled
// cells via ListDataSource) rather than ScrollView+ScrollViewContent,
// because a transaction feed is exactly the long, many-row case List is
// built for (docs/components/list.md) — ScrollView keeps every child in
// the tree, which is for short pages/forms. The renderer below is
// module-scope: it reads the live `palette` object when a cell binds.
// Implemented mobile-parity items:
// - Hide-amounts: header eye toggles `hideAmountsAtom` (persisted via
//   PrivacySync); rows + header totals then render MASKED_AMOUNT,
//   mirroring HomeScreen's formatSignedRM mask (no sign while masked).
//   Row labels are re-derived from the raw transactions whenever the
//   toggle flips, so masking never needs a refetch.
// - Pull-to-refresh: List's native `refreshControl` (ListProps) re-runs
//   the load with `refreshing` shown until it settles.
// - Period picker: Week/Month/Year/All chips + stepper, mirroring
//   mobile's PeriodBar and ReportsScreen's PeriodChip pattern; default
//   is the current month, as in mobile.
// - Paging: "Show more" appends the next PAGE_SIZE rows. The service
//   (getAllTransactions) has no limit/offset, but mobile also loads all
//   rows and slices client-side (inView.slice(0, shown)), so this
//   mirrors it 1:1 without a service change.
// - Capture review sheet: transactions flagged `attention`
//   (needs_account / possible_duplicate) are the review queue in the
//   current server-capture design. The sheet lists them with
//   Keep (acknowledgeTransaction) / Link account (edit sheet, which
//   clears needs_account on save) / Delete (confirm) actions, all of
//   which already exist. Raw native-queue events (peekQueue) are NOT
//   listed: they are auto-ingested server-side by
//   services/transaction-capture.ingestCapturedEvents, and acking one
//   without ingesting would lose the payment.
// TODO(real port): remount/rebind on theme change (applyPalette) so rows
// pick up new colours without waiting for a data refresh. Swipe-to-
// delete is NOT implemented: nitro-ui-renderer List has no swipe-actions
// API (ListProps) and mobile has no swipe-delete either — delete lives
// in the edit sheet's confirm modal there, as here.
// (Add/edit now works: header "+" = QuickAddSheet, row tap = edit sheet.)
// TODO: load custom fonts (system font for now).
// Add/edit wiring: the header "+" opens QuickAddSheet (add), a row tap
// opens TransactionSheet in edit mode for that transaction; onSaved
// reloads the list. Row renderers are module-scope (List recycled cells),
// so the tap handler is a module variable the component re-points at its
// latest lookup each render — the CommitmentsScreen pattern.

/** Rows rendered before "Show more" (mobile PAGE_SIZE). */
const PAGE_SIZE = 60

type RowData = {
  id: number
  title: string
  subtitle: string
  amountLabel: string
  amountColor: string
  dateLabel: string
  badge: string | null
}

type Rows = { transaction: RowData }

let onTransactionTap: ((id: number) => void) | null = null

const renderers: ListRenderers<Rows> = {
  transaction: ({ item }) => {
    const d = item.data
    // Fresh recognizer per cell bind: recycled cells rebind with a new id.
    const tap = new TapGestureRecognizer()
    tap.onTap = () => onTransactionTap?.(d.id)
    return (
      <View
        layout={{ flexDirection: 'row', alignItems: 'center', padding: 12, marginBottom: 8 }}
        style={{ background: palette.plate, borderColor: palette.hairlineSoft, cornerRadius: 12 }}
        gestureRecognizers={[tap]}
      >
        <View layout={{ flex: 1 }}>
          <Text color={palette.inkBright} fontSize={15} fontWeight="semibold" numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
            {d.title}
          </Text>
          <Text color={palette.inkSoft} fontSize={12} layout={{ marginTop: 2 }} numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
            {d.subtitle}
          </Text>
          {d.badge != null ? (
            <Text color={palette.gold} fontSize={11} fontWeight="medium" layout={{ marginTop: 2 }} numberOfLines={1} iosRenderer="core-text">
              {d.badge}
            </Text>
          ) : null}
        </View>
        <View layout={{ alignItems: 'flex-end', marginLeft: 12 }}>
          <Text color={d.amountColor} fontSize={15} fontWeight="semibold" numberOfLines={1} iosRenderer="core-text">
            {d.amountLabel}
          </Text>
          <Text color={palette.inkFaint} fontSize={11} layout={{ marginTop: 2 }} numberOfLines={1} iosRenderer="core-text">
            {d.dateLabel}
          </Text>
        </View>
      </View>
    )
  },
}

function createDataSource() {
  return new ListDataSource<Rows>({
    isContentEqualByType: {
      transaction: (before, after) =>
        before.data.id === after.data.id &&
        before.data.title === after.data.title &&
        before.data.subtitle === after.data.subtitle &&
        before.data.amountLabel === after.data.amountLabel &&
        before.data.amountColor === after.data.amountColor &&
        before.data.dateLabel === after.data.dateLabel &&
        before.data.badge === after.data.badge,
    },
  })
}

// Category labels mirror mobile/components/transactions/category.ts
// (behaviour reference only; the RN file itself is not ported).
const SPENDING_LABELS: Partial<Record<TransactionCategory, string>> = {
  food: 'Food & drinks',
  groceries: 'Groceries',
  transport: 'Transport',
  bills: 'Bills & utilities',
  shopping: 'Shopping',
  health: 'Health',
  education: 'Education',
  family: 'Family & kids',
  entertainment: 'Entertainment',
  travel: 'Travel',
  giving: 'Sadaqah & gifts',
  debt: 'Loans & debt',
  zakat: 'Zakat',
  investment: 'Investing',
  other: 'Others',
}

const INCOME_LABELS: Partial<Record<TransactionCategory, string>> = {
  salary: 'Salary',
  business: 'Business & side income',
  dividend: 'Dividends',
  interest: 'Interest & hibah',
  gift: 'Gifts received',
  refund: 'Refunds & cashback',
  investment: 'Investment sold',
  other: 'Others',
}

const TYPE_LABELS: Record<TransactionType, string> = {
  income: 'Income',
  expense: 'Expense',
  transfer: 'Transfer',
}

function categoryLabel(type: TransactionType, category: TransactionCategory | null): string {
  if (category == null) return type === 'transfer' ? 'Transfer' : 'Uncategorised'
  const labels = type === 'income' ? INCOME_LABELS : SPENDING_LABELS
  return labels[category] ?? 'Others'
}

/** Same mask as hooks/use-format-rm's MASK (and HomeScreen), shown while amounts are hidden. */
const MASKED_AMOUNT = 'RM****'

/** RM formatting (mirrors mobile useFormatRM, including the hide-amounts mask). */
function formatRM(value: number, hideAmounts = false): string {
  if (hideAmounts) return MASKED_AMOUNT
  const rounded = round2(value)
  const hasSen = Math.round(Math.abs(rounded) * 100) % 100 !== 0
  const body = Math.abs(rounded).toLocaleString('en-US', {
    minimumFractionDigits: hasSen ? 2 : 0,
    maximumFractionDigits: hasSen ? 2 : 0,
  })
  return `RM${body}`
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

function formatDate(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`
}

function attentionLabel(t: TransactionInterface): string | null {
  if (t.attention === 'needs_account') return '⚠ Needs account'
  if (t.attention === 'possible_duplicate') return '⚠ Possible duplicate'
  return t.attention ? `⚠ ${t.attention}` : null
}

function toRow(t: TransactionInterface, hideAmounts = false): RowData {
  const description = t.description?.trim() ?? ''
  const title = description.length > 0 ? description : categoryLabel(t.type, t.category)
  const subtitleParts = [categoryLabel(t.type, t.category), TYPE_LABELS[t.type]]
  if (t.capture_app) subtitleParts.push(t.capture_app)

  let amountLabel: string
  let amountColor: string
  if (hideAmounts) {
    // Masked like HomeScreen's formatSignedRM: no sign, just the mask.
    amountLabel = MASKED_AMOUNT
    amountColor = palette.inkSoft
  } else if (t.type === 'transfer') {
    amountLabel = `⇄ ${formatRM(t.amount)}`
    amountColor = palette.inkSoft
  } else if (t.type === 'income') {
    amountLabel = `+${formatRM(t.amount)}`
    amountColor = palette.verdigrisLt
  } else {
    amountLabel = `−${formatRM(t.amount)}`
    amountColor = palette.ember
  }

  return {
    id: t.id,
    title,
    subtitle: subtitleParts.join(' · '),
    amountLabel,
    amountColor,
    dateLabel: formatDate(t.occurred_at),
    badge: attentionLabel(t),
  }
}

/** "this month", "last week", "in March 2025" (mobile emptyPhrase). */
function emptyPhrase(p: Period): string {
  const near = periodNearName(p, new Date())
  if (near) return near.toLowerCase()
  return p.kind === 'week' ? `in the week of ${periodLabel(p)}` : `in ${periodLabel(p)}`
}

/** One segmented-pill option: TapGestureRecognizer on the chip box (the
 *  ReportsScreen PeriodChip / transaction-sheet Chip pattern). */
function PeriodChip({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  const latest = useRef(onPress)
  latest.current = onPress
  const tap = useMemo(() => {
    const recognizer = new TapGestureRecognizer()
    recognizer.onTap = () => {
      haptic.select()
      latest.current()
    }
    return recognizer
  }, [])
  return (
    <View layout={chipLayout()} style={chipStyle(selected)} gestureRecognizers={[tap]}>
      <Text {...chipText(selected)}>{label}</Text>
    </View>
  )
}

type LoadState = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready' }

export function TransactionsScreen() {
  const [dataSource] = useState(createDataSource)
  const [state, setState] = useState<LoadState>({ status: 'loading' })
  // Raw (unmasked) transactions; row labels, totals and the period slice
  // are (re)derived from them whenever the period, paging or the
  // hide-amounts toggle changes, so none of those need a refetch.
  const [transactions, setTransactions] = useState<TransactionInterface[]>([])
  const [sheetOpen, setSheetOpen] = useState(false)
  const [editingTxn, setEditingTxn] = useState<TransactionInterface | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const [hideAmounts, setHideAmounts] = useAtom(hideAmountsAtom)
  // Mobile default period: the current month.
  const [period, setPeriod] = useState<Period>(() => periodContaining('month', new Date()))
  const [shown, setShown] = useState(PAGE_SIZE)
  const [reviewOpen, setReviewOpen] = useState(false)
  const [deletingTxn, setDeletingTxn] = useState<TransactionInterface | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [reviewBusyId, setReviewBusyId] = useState<number | null>(null)
  const { error, isVisible, hideError, showError } = useErrorModal()

  const load = useCallback(async (opts?: { refreshing?: boolean }) => {
    const isRefresh = opts?.refreshing === true
    if (isRefresh) setRefreshing(true)
    try {
      // getAllTransactions() already returns newest first (local day,
      // then id DESC — see transaction-service). Remote-first with an
      // offline local-DB fallback.
      const rows = await getAllTransactions()
      setTransactions(rows)
      setState({ status: 'ready' })
    } catch (err) {
      // A failed pull-to-refresh keeps the list already on screen.
      if (!isRefresh) {
        setState({
          status: 'error',
          message: err instanceof Error ? err.message : String(err),
        })
      }
    } finally {
      if (isRefresh) setRefreshing(false)
    }
  }, [])

  const onRefresh = useCallback(() => {
    void load({ refreshing: true })
  }, [load])

  useEffect(() => {
    void load()
  }, [load])

  // Transactions inside the selected period, newest first (the service
  // order is preserved by filter), and the subset actually rendered.
  const inView = useMemo(
    () => transactions.filter((t) => inPeriod(period, t.occurred_at)),
    [transactions, period],
  )
  const visible = useMemo(() => inView.slice(0, shown), [inView, shown])
  const occurredAts = useMemo(() => transactions.map((t) => t.occurred_at), [transactions])
  const bounds = useMemo(
    () => stepBounds(period, occurredAts, new Date()),
    [period, occurredAts],
  )
  const nearName = periodNearName(period, new Date())

  const { totalIn, totalOut, attentionCount } = useMemo(() => {
    let inTotal = 0
    let outTotal = 0
    let flagged = 0
    for (const t of inView) {
      if (t.type === 'income') inTotal += t.amount
      else if (t.type === 'expense') outTotal += t.amount
    }
    for (const t of transactions) {
      if (t.attention != null) flagged += 1
    }
    return { totalIn: inTotal, totalOut: outTotal, attentionCount: flagged }
  }, [inView, transactions])

  /** Captured payments awaiting review, across all periods. */
  const pendingReview = useMemo(
    () => transactions.filter((t) => t.attention != null),
    [transactions],
  )

  // Keep looking at the same stretch of time when switching kind
  // (mobile changeKind): from All to Month lands on this month, from a
  // past year to Month lands on its last month.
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

  // (Re)build the list rows whenever the rendered slice or the
  // hide-amounts toggle changes; `height`/`key` stay stable so only
  // labels re-render.
  useEffect(() => {
    if (state.status !== 'ready') return
    dataSource.replaceData(
      visible.map((t) => ({ type: 'transaction' as const, key: String(t.id), data: toRow(t, hideAmounts), height: 68 })),
    )
  }, [dataSource, state.status, visible, hideAmounts])

  // Latest lookup for the module-scope row renderers (see note above).
  onTransactionTap = (id) => {
    const t = transactions.find((row) => row.id === id)
    if (!t) return
    setEditingTxn(t)
    setSheetOpen(true)
  }

  const reviewTap = useMemo(() => {
    const recognizer = new TapGestureRecognizer()
    recognizer.onTap = () => {
      haptic.select()
      setReviewOpen(true)
    }
    return recognizer
  }, [])

  const openAdd = () => {
    setEditingTxn(null)
    setSheetOpen(true)
  }

  const closeSheet = () => {
    setSheetOpen(false)
    setEditingTxn(null)
  }

  const handleSaved = () => {
    closeSheet()
    void load()
  }

  const errorPayload = (err: unknown) => {
    const anyErr = err as { response?: { data?: unknown }; message?: unknown } | null
    if (anyErr?.response?.data != null) return anyErr.response.data
    return { message: err instanceof Error ? err.message : String(err) }
  }

  /** "Keep" on a possible duplicate: clears the server soft-flag. */
  const handleKeep = async (t: TransactionInterface) => {
    if (reviewBusyId != null) return
    setReviewBusyId(t.id)
    try {
      await acknowledgeTransaction(t.id)
      haptic.success()
      await load()
    } catch (err) {
      haptic.error()
      showError(errorPayload(err))
    } finally {
      setReviewBusyId(null)
    }
  }

  const handleConfirmDelete = async () => {
    if (deletingTxn == null || deleting) return
    setDeleting(true)
    try {
      await deleteTransaction(deletingTxn.id)
      haptic.success()
      setDeletingTxn(null)
      await load()
    } catch (err) {
      haptic.error()
      setDeletingTxn(null)
      showError(errorPayload(err))
    } finally {
      setDeleting(false)
    }
  }

  /** Link a needs-account capture: close the review sheet, open its edit sheet. */
  const handleReviewEdit = (t: TransactionInterface) => {
    setReviewOpen(false)
    setEditingTxn(t)
    setSheetOpen(true)
  }

  return (
    <View layout={{ flex: 1 }} style={{ background: palette.ground }}>
      <View layout={{ paddingHorizontal: 20, paddingTop: 16, paddingBottom: 8 }}>
        <View layout={{ flexDirection: 'row', alignItems: 'flex-start' }}>
          <View layout={{ flex: 1 }}>
            <Text color={palette.inkBright} font={fontDisplay} fontSize={26} numberOfLines={1} iosRenderer="core-text">
              Activity
            </Text>
            {state.status === 'ready' ? (
              <Text color={palette.inkSoft} fontSize={13} layout={{ marginTop: 4 }} numberOfLines={1} iosRenderer="core-text">
                {`${inView.length} transactions · in ${formatRM(totalIn, hideAmounts)} · out ${formatRM(totalOut, hideAmounts)}`}
              </Text>
            ) : null}
            {state.status === 'ready' && attentionCount > 0 ? (
              <View layout={{ marginTop: 6 }} gestureRecognizers={[reviewTap]}>
                <Text color={palette.gold} fontSize={13} fontWeight="medium" numberOfLines={1} iosRenderer="core-text">
                  {`⚠ ${attentionCount} captured ${attentionCount === 1 ? 'payment needs' : 'payments need'} review — tap to review`}
                </Text>
              </View>
            ) : null}
          </View>
          <IconButton
            icon={hideAmounts ? 'eye-off-outline' : 'eye-outline'}
            label={hideAmounts ? 'Show amounts' : 'Hide amounts'}
            onPress={() => setHideAmounts(!hideAmounts)}
          />
          <QuickAddButton label="Add transaction" onPress={openAdd} />
        </View>

        {state.status === 'ready' && transactions.length > 0 ? (
          <View layout={{ marginTop: 12 }}>
            <View layout={{ flexDirection: 'row', gap: 8 }}>
              {PERIOD_KINDS.map((k) => (
                <PeriodChip key={k.key} label={k.label} selected={period.kind === k.key} onPress={() => changeKind(k.key)} />
              ))}
            </View>
            <View layout={{ flexDirection: 'row', alignItems: 'center', marginTop: 8 }}>
              {period.kind === 'all' ? (
                <View layout={{ width: 52, height: 48 }} />
              ) : (
                <SilverButton label="‹" variant="secondary" disabled={!bounds.canBack} onPress={() => step(-1)} />
              )}
              <View layout={{ flex: 1, marginHorizontal: 8, alignItems: 'center' }}>
                <Text color={palette.inkBright} fontSize={16} fontWeight="semibold" numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
                  {periodLabel(period)}
                </Text>
                {period.kind === 'all' ? (
                  occurredAts.length > 0 ? (
                    <Text color={palette.inkSoft} fontSize={12} numberOfLines={1} iosRenderer="core-text">
                      {`Since ${monthHeading(new Date(occurredAts.reduce((a, b) => (new Date(b).getTime() < new Date(a).getTime() ? b : a))))}`}
                    </Text>
                  ) : null
                ) : nearName ? (
                  <Text color={palette.inkSoft} fontSize={12} numberOfLines={1} iosRenderer="core-text">
                    {nearName}
                  </Text>
                ) : null}
              </View>
              {period.kind === 'all' ? (
                <View layout={{ width: 52, height: 48 }} />
              ) : (
                <SilverButton label="›" variant="secondary" disabled={!bounds.canForward} onPress={() => step(1)} />
              )}
            </View>
          </View>
        ) : null}
      </View>

      {state.status === 'loading' ? (
        <View layout={{ flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 24 }}>
          <Text color={palette.inkSoft} numberOfLines={1} iosRenderer="core-text">Loading transactions…</Text>
        </View>
      ) : state.status === 'error' ? (
        <View layout={{ flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 24 }}>
          <Text color={palette.ember} fontWeight="semibold" numberOfLines={1} iosRenderer="core-text">Couldn’t load transactions</Text>
          <Text color={palette.inkSoft} layout={{ marginTop: 8 }} numberOfLines={4}>{state.message}</Text>
        </View>
      ) : transactions.length === 0 ? (
        <View layout={{ flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 24 }}>
          <Text color={palette.ink} fontWeight="semibold" numberOfLines={1} iosRenderer="core-text">No transactions yet</Text>
          <Text color={palette.inkSoft} layout={{ marginTop: 8 }} numberOfLines={2}>Income and spending you add or capture will appear here.</Text>
        </View>
      ) : inView.length === 0 ? (
        <View layout={{ flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 24 }}>
          <Text color={palette.inkSoft} fontWeight="semibold" numberOfLines={2}>{`Nothing recorded ${emptyPhrase(period)}.`}</Text>
        </View>
      ) : (
        <List
          dataSource={dataSource}
          renderers={renderers}
          estimatedItemSize={68}
          contentPadding={{ top: 8, right: 20, bottom: 24, left: 20 }}
          refreshControl={{ onRefresh, refreshing, tintColor: palette.gold }}
          layout={{ flex: 1 }}
        />
      )}

      {state.status === 'ready' && visible.length < inView.length ? (
        <View layout={{ paddingHorizontal: 20, paddingBottom: 12 }}>
          <SilverButton
            label={`Show ${Math.min(PAGE_SIZE, inView.length - visible.length)} more`}
            variant="secondary"
            full
            onPress={() => setShown((n) => n + PAGE_SIZE)}
          />
        </View>
      ) : null}

      <QuickAddSheet visible={sheetOpen && editingTxn == null} onClose={closeSheet} onSaved={handleSaved} />
      <TransactionSheet
        visible={sheetOpen && editingTxn != null}
        transaction={editingTxn}
        onClose={closeSheet}
        onSaved={handleSaved}
      />

      <SheetHost visible={reviewOpen} onClose={() => setReviewOpen(false)}>
        <Sheet
          fill
          title="Capture review"
          subtitle="Captured payments that need a look before they settle"
          onClose={() => setReviewOpen(false)}
        >
          <ScrollView layout={{ flex: 1 }}>
            <ScrollViewContent layout={{ paddingBottom: 8 }}>
              {pendingReview.length === 0 ? (
                <Text color={palette.inkSoft} fontSize={13} lineHeight={18} numberOfLines={2}>
                  Nothing waiting for review. Captured payments appear here when they need an account or look like a duplicate.
                </Text>
              ) : (
                pendingReview.map((t) => {
                  const row = toRow(t, hideAmounts)
                  const busy = reviewBusyId === t.id
                  return (
                    <View
                      key={t.id}
                      layout={{ padding: 12, marginBottom: 8 }}
                      style={{ background: palette.plate, borderColor: palette.hairlineSoft, cornerRadius: 12 }}
                    >
                      <View layout={{ flexDirection: 'row', alignItems: 'flex-start' }}>
                        <View layout={{ flex: 1 }}>
                          <Text color={palette.inkBright} fontSize={15} fontWeight="semibold" numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
                            {row.title}
                          </Text>
                          <Text color={palette.inkSoft} fontSize={12} layout={{ marginTop: 2 }} numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
                            {row.subtitle}
                          </Text>
                          {row.badge != null ? (
                            <Text color={palette.gold} fontSize={11} fontWeight="medium" layout={{ marginTop: 2 }} numberOfLines={1} iosRenderer="core-text">
                              {row.badge}
                            </Text>
                          ) : null}
                        </View>
                        <View layout={{ alignItems: 'flex-end', marginLeft: 12 }}>
                          <Text color={row.amountColor} fontSize={15} fontWeight="semibold" numberOfLines={1} iosRenderer="core-text">
                            {row.amountLabel}
                          </Text>
                          <Text color={palette.inkFaint} fontSize={11} layout={{ marginTop: 2 }} numberOfLines={1} iosRenderer="core-text">
                            {row.dateLabel}
                          </Text>
                        </View>
                      </View>
                      <View layout={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
                        {t.attention === 'possible_duplicate' ? (
                          <>
                            <View layout={{ flex: 1 }}>
                              <SilverButton label={busy ? 'Keeping…' : 'Keep'} variant="primary" full disabled={busy} loading={busy} onPress={() => void handleKeep(t)} />
                            </View>
                            <View layout={{ flex: 1 }}>
                              <SilverButton label="Delete" variant="danger" full disabled={busy} onPress={() => setDeletingTxn(t)} />
                            </View>
                          </>
                        ) : (
                          <>
                            <View layout={{ flex: 1 }}>
                              <SilverButton label="Link account" variant="primary" full disabled={busy} onPress={() => handleReviewEdit(t)} />
                            </View>
                            <View layout={{ flex: 1 }}>
                              <SilverButton label="Delete" variant="danger" full disabled={busy} onPress={() => setDeletingTxn(t)} />
                            </View>
                          </>
                        )}
                      </View>
                    </View>
                  )
                })
              )}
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
      <ErrorModal visible={isVisible} error={error} onClose={hideError} />
    </View>
  )
}
