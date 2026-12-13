import { useCallback, useEffect, useState } from 'react'
import { List, ListDataSource, TapGestureRecognizer, Text, View, type ListRenderers } from 'nitro-ui-renderer'
import { fontDisplay } from '../theme/fonts'
import { QuickAddButton, QuickAddSheet } from '../components/silver/quick-add'
import { TransactionSheet } from '../components/transactions/transaction-sheet'
import { palette } from '../constants/palette'
import type { TransactionCategory, TransactionInterface, TransactionType } from '../interface/transaction'
import { round2 } from '../local/money'
import { getAllTransactions } from '../local/transaction-service'

// Pilot note: rendering uses nitro-ui-renderer's `List` (native recycled
// cells via ListDataSource) rather than ScrollView+ScrollViewContent,
// because a transaction feed is exactly the long, many-row case List is
// built for (docs/components/list.md) — ScrollView keeps every child in
// the tree, which is for short pages/forms. The renderer below is
// module-scope: it reads the live `palette` object when a cell binds.
// TODO(real port): remount/rebind on theme change (applyPalette) so rows
// pick up new colours without waiting for a data refresh; add pull-to-
// refresh (List refreshControl), period picker, paging ("Show more"),
// swipe deletes, capture review sheet, and the
// hide-amounts privacy toggle (no jotai wiring in the pilot).
// (Add/edit now works: header "+" = QuickAddSheet, row tap = edit sheet.)
// TODO: load custom fonts (system font for now).
// Add/edit wiring: the header "+" opens QuickAddSheet (add), a row tap
// opens TransactionSheet in edit mode for that transaction; onSaved
// reloads the list. Row renderers are module-scope (List recycled cells),
// so the tap handler is a module variable the component re-points at its
// latest lookup each render — the CommitmentsScreen pattern.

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

/** RM formatting (mirrors mobile useFormatRM without the hide-amounts mask). */
function formatRM(value: number): string {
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

function toRow(t: TransactionInterface): RowData {
  const description = t.description?.trim() ?? ''
  const title = description.length > 0 ? description : categoryLabel(t.type, t.category)
  const subtitleParts = [categoryLabel(t.type, t.category), TYPE_LABELS[t.type]]
  if (t.capture_app) subtitleParts.push(t.capture_app)

  let amountLabel: string
  let amountColor: string
  if (t.type === 'transfer') {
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

type LoadState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; count: number; inLabel: string; outLabel: string; attentionCount: number }

export function TransactionsScreen() {
  const [dataSource] = useState(createDataSource)
  const [state, setState] = useState<LoadState>({ status: 'loading' })
  const [transactions, setTransactions] = useState<TransactionInterface[]>([])
  const [sheetOpen, setSheetOpen] = useState(false)
  const [editingTxn, setEditingTxn] = useState<TransactionInterface | null>(null)

  const load = useCallback(async () => {
    try {
      // getAllTransactions() already returns newest first (local day,
      // then id DESC — see transaction-service). Remote-first with an
      // offline local-DB fallback.
      const rows = await getAllTransactions()
      let totalIn = 0
      let totalOut = 0
      let attentionCount = 0
      for (const t of rows) {
        if (t.type === 'income') totalIn += t.amount
        else if (t.type === 'expense') totalOut += t.amount
        if (t.attention != null) attentionCount += 1
      }
      dataSource.replaceData(
        rows.map((t) => ({ type: 'transaction' as const, key: String(t.id), data: toRow(t), height: 68 })),
      )
      setTransactions(rows)
      setState({
        status: 'ready',
        count: rows.length,
        inLabel: formatRM(totalIn),
        outLabel: formatRM(totalOut),
        attentionCount,
      })
    } catch (err) {
      setState({
        status: 'error',
        message: err instanceof Error ? err.message : String(err),
      })
    }
  }, [dataSource])

  useEffect(() => {
    void load()
  }, [load])

  // Latest lookup for the module-scope row renderers (see note above).
  onTransactionTap = (id) => {
    const t = transactions.find((row) => row.id === id)
    if (!t) return
    setEditingTxn(t)
    setSheetOpen(true)
  }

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

  return (
    <View layout={{ flex: 1 }} style={{ background: palette.ground }}>
      <View layout={{ paddingHorizontal: 20, paddingTop: 16, paddingBottom: 8, flexDirection: 'row', alignItems: 'flex-start' }}>
        <View layout={{ flex: 1 }}>
          <Text color={palette.inkBright} font={fontDisplay} fontSize={26} numberOfLines={1} iosRenderer="core-text">
            Activity
          </Text>
          {state.status === 'ready' ? (
            <Text color={palette.inkSoft} fontSize={13} layout={{ marginTop: 4 }} numberOfLines={1} iosRenderer="core-text">
              {`${state.count} transactions · in ${state.inLabel} · out ${state.outLabel}`}
            </Text>
          ) : null}
          {state.status === 'ready' && state.attentionCount > 0 ? (
            <Text color={palette.gold} fontSize={13} fontWeight="medium" layout={{ marginTop: 6 }} numberOfLines={1} iosRenderer="core-text">
              {`⚠ ${state.attentionCount} captured ${state.attentionCount === 1 ? 'payment needs' : 'payments need'} review`}
            </Text>
          ) : null}
        </View>
        <QuickAddButton label="Add transaction" onPress={openAdd} />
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
      ) : state.count === 0 ? (
        <View layout={{ flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 24 }}>
          <Text color={palette.ink} fontWeight="semibold" numberOfLines={1} iosRenderer="core-text">No transactions yet</Text>
          <Text color={palette.inkSoft} layout={{ marginTop: 8 }} numberOfLines={2}>Income and spending you add or capture will appear here.</Text>
        </View>
      ) : (
        <List
          dataSource={dataSource}
          renderers={renderers}
          estimatedItemSize={68}
          contentPadding={{ top: 8, right: 20, bottom: 24, left: 20 }}
          layout={{ flex: 1 }}
        />
      )}

      <QuickAddSheet visible={sheetOpen && editingTxn == null} onClose={closeSheet} onSaved={handleSaved} />
      <TransactionSheet
        visible={sheetOpen && editingTxn != null}
        transaction={editingTxn}
        onClose={closeSheet}
        onSaved={handleSaved}
      />
    </View>
  )
}
