import { useEffect, useRef, useState } from 'react'
import { useAtom } from 'jotai'
import { List, ListDataSource, TapGestureRecognizer, Text, View, type ListRenderers } from 'nitro-ui-renderer'
import { fontDisplay } from '../theme/fonts'
import { LiabilitySheet } from '../components/liability/liability-sheet'
import { PayNowSheet } from '../components/liability/pay-now-sheet'
import { IconButton } from '../components/silver/icon-button'
import { palette } from '../constants/palette'
import { navigateToLiabilityDetail } from '../hooks/use-destination-nav'
import type { LiabilityInterface } from '../interface/liability'
import { getAllLiabilities } from '../local/liability-service'
import { round2 } from '../local/money'
import { hideAmountsAtom } from '../state/privacy.state'

// Real Commitments screen (read-only pilot): monthly-commitment header +
// liability rows via getAllLiabilities().
// Rendering follows TransactionsScreen/HomeScreen: `List` (native recycled
// cells via ListDataSource) because liabilities are an unbounded collection —
// ScrollView would keep every row in the tree (docs/components/list.md vs
// scroll-view.md). The renderers below are module-scope: they read the live
// `palette` object when a cell binds. Row tap goes through a
// TapGestureRecognizer (the renderer's press equivalent) created per cell
// bind, wired to navigateToLiabilityDetail(id) — the detail screen itself is
// still a placeholder route in App.tsx.
// Sections/sorting mirror mobile/components/liability: Debts first (due
// debts, then largest balance), then Commitments (largest monthly payment).
// Category casing is inconsistent between create ("Commitment") and edit
// ("COMMITMENT") flows, so compare case-insensitively.
// The header "+" opens LiabilitySheet (create; edit/delete ride along in
// its edit mode, driven from the detail screen). Each row's "Pay" pill
// opens PayNowSheet (pay-from dropdown + MoneyInput + date), following the
// GoalsScreen row-pill pattern: the module-scope `onPayLiability` callback
// below is re-pointed by CommitmentsScreen each render, since the List
// renderers are module-scope and recycled cells rebind with a new id.
// Hide-amounts (HomeScreen pattern): the header eye toggles
// `hideAmountsAtom`; the raw liabilities are kept in state and the row /
// header labels are rederived masked (`RM****`) whenever it flips, so
// masking never needs a refetch. Pull-to-refresh uses the List's native
// refreshControl (reloadKey refetch, `refreshing` until it settles).
// TODO(real port): remount/rebind on theme change, and custom fonts
// (system font for now).

type LiabilityRowData = {
  id: number
  title: string
  subtitle: string
  /** Monthly payment, shown when > 0; otherwise the balance leads. */
  monthlyLabel: string
  balanceLabel: string
  /** Due date / due-now / inactive line; null when there is nothing to flag. */
  badge: string | null
  badgeColor: string
}

type SectionRowData = {
  title: string
  totalLabel: string
}

type Rows = { section: SectionRowData; liability: LiabilityRowData }

/** Re-pointed by CommitmentsScreen each render; row Pay pills call it per cell bind. */
let onPayLiability: ((liabilityId: number) => void) | null = null

const renderers: ListRenderers<Rows> = {
  section: ({ item }) => {
    const d = item.data
    return (
      <View layout={{ flexDirection: 'row', alignItems: 'baseline', paddingHorizontal: 2, paddingTop: 14, paddingBottom: 6 }}>
        <Text color={palette.inkBright} fontSize={15} fontWeight="semibold" layout={{ flex: 1 }} numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
          {d.title}
        </Text>
        <Text color={palette.inkFaint} fontSize={12} numberOfLines={1} iosRenderer="core-text">
          {d.totalLabel}
        </Text>
      </View>
    )
  },
  liability: ({ item }) => {
    const d = item.data
    // Fresh recognizers per cell bind: recycled cells rebind with a new id.
    // The row tap sits on the content area only, so the sibling Pay pill
    // (its own recognizer) never also triggers navigation.
    const tap = new TapGestureRecognizer()
    tap.onTap = () => navigateToLiabilityDetail(d.id)
    const payTap = new TapGestureRecognizer()
    payTap.onTap = () => onPayLiability?.(d.id)
    return (
      <View
        layout={{ flexDirection: 'row', alignItems: 'center', padding: 12, marginBottom: 8 }}
        style={{ background: palette.plate, borderColor: palette.hairlineSoft, cornerRadius: 12 }}
      >
        <View layout={{ flexDirection: 'row', alignItems: 'center', flex: 1 }} gestureRecognizers={[tap]}>
        <View layout={{ flex: 1 }}>
          <Text color={palette.inkBright} fontSize={15} fontWeight="semibold" numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
            {d.title}
          </Text>
          <Text color={palette.inkSoft} fontSize={12} layout={{ marginTop: 2 }} numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
            {d.subtitle}
          </Text>
          {d.badge != null ? (
            <Text color={d.badgeColor} fontSize={11} fontWeight="medium" layout={{ marginTop: 2 }} numberOfLines={1} iosRenderer="core-text">
              {d.badge}
            </Text>
          ) : null}
        </View>
        <View layout={{ alignItems: 'flex-end', marginLeft: 12 }}>
          <Text color={palette.inkBright} fontSize={15} fontWeight="semibold" numberOfLines={1} iosRenderer="core-text">
            {d.monthlyLabel}
          </Text>
          <Text color={palette.inkFaint} fontSize={11} layout={{ marginTop: 2 }} numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
            {d.balanceLabel}
          </Text>
        </View>
        </View>
        <View
          layout={{ minHeight: 36, justifyContent: 'center', paddingHorizontal: 10, marginLeft: 10, borderWidth: 1 }}
          style={{ borderColor: palette.verdigrisDeep, cornerRadius: 18 }}
          gestureRecognizers={[payTap]}
        >
          <Text color={palette.verdigrisLt} fontSize={12} fontWeight="semibold" numberOfLines={1} iosRenderer="core-text">
            Pay
          </Text>
        </View>
      </View>
    )
  },
}

function createDataSource() {
  return new ListDataSource<Rows>({
    isContentEqualByType: {
      section: (before, after) =>
        before.data.title === after.data.title && before.data.totalLabel === after.data.totalLabel,
      liability: (before, after) =>
        before.data.id === after.data.id &&
        before.data.title === after.data.title &&
        before.data.subtitle === after.data.subtitle &&
        before.data.monthlyLabel === after.data.monthlyLabel &&
        before.data.balanceLabel === after.data.balanceLabel &&
        before.data.badge === after.data.badge &&
        before.data.badgeColor === after.data.badgeColor,
    },
  })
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
  return `RM ${body}`
}

/** Same mask as HomeScreen / hooks/use-format-rm, shown while amounts are hidden. */
const MASKED_AMOUNT = 'RM****'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

function formatDate(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10)
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`
}

const isCommitmentOf = (l: LiabilityInterface): boolean =>
  l.category?.toString().toUpperCase() === 'COMMITMENT'

// A debt with no months left is due (mirrors mobile).
const isDueDebt = (l: LiabilityInterface): boolean =>
  !isCommitmentOf(l) && (l.remaining_month ?? 0) <= 0

function toRow(l: LiabilityInterface, hideAmounts = false): LiabilityRowData {
  const isCommitment = isCommitmentOf(l)
  const monthly = round2(l.monthly_payment ?? 0)
  const balance = round2(l.total_balance ?? 0)
  const remainingMonths = l.remaining_month ?? 0
  const dueDate = l.reminder_due_date ? formatDate(String(l.reminder_due_date)) : null
  const due = isDueDebt(l)

  const subtitleParts = [isCommitment ? 'Commitment' : 'Debt']
  if (!isCommitment && remainingMonths > 0) {
    subtitleParts.push(`${remainingMonths} ${remainingMonths === 1 ? 'month' : 'months'} left`)
  }
  if (l.status != null && l.status !== 'ACTIVE') subtitleParts.push('Inactive')
  if (l.reminder_status === 'PAUSED') subtitleParts.push('Reminder paused')

  let badge: string | null = null
  let badgeColor = palette.gold
  if (due) {
    badge = 'Due now'
    badgeColor = palette.ember
  } else if (dueDate) {
    badge = `Next due ${dueDate}`
  }

  return {
    id: l.id,
    title: l.name,
    subtitle: subtitleParts.join(' · '),
    // Commitments lead with the monthly figure; debts lead with the balance
    // still owed, with the monthly payment underneath either way.
    monthlyLabel: hideAmounts
      ? isCommitment
        ? `${MASKED_AMOUNT}/mo`
        : MASKED_AMOUNT
      : isCommitment
        ? `${formatRM(monthly)}/mo`
        : formatRM(balance),
    balanceLabel: hideAmounts
      ? isCommitment
        ? `Balance ${MASKED_AMOUNT}`
        : `${MASKED_AMOUNT}/mo`
      : isCommitment
        ? `Balance ${formatRM(balance)}`
        : `${formatRM(monthly)}/mo`,
    badge,
    badgeColor,
  }
}

type ListItem =
  | { type: 'section'; key: string; data: SectionRowData; height: number }
  | { type: 'liability'; key: string; data: LiabilityRowData; height: number }

const ROW_HEIGHT = 76
const ROW_HEIGHT_WITH_BADGE = 94
const SECTION_ROW_HEIGHT = 44

function toListItems(liabilities: LiabilityInterface[], hideAmounts = false): ListItem[] {
  const debts = liabilities
    .filter((l) => !isCommitmentOf(l))
    .sort(
      (a, b) =>
        Number(isDueDebt(b)) - Number(isDueDebt(a)) || (b.total_balance ?? 0) - (a.total_balance ?? 0),
    )
  const commitments = liabilities
    .filter(isCommitmentOf)
    .sort((a, b) => (b.monthly_payment ?? 0) - (a.monthly_payment ?? 0))

  const items: ListItem[] = []
  const pushRow = (l: LiabilityInterface) => {
    const data = toRow(l, hideAmounts)
    items.push({
      type: 'liability',
      key: String(l.id),
      data,
      height: data.badge != null ? ROW_HEIGHT_WITH_BADGE : ROW_HEIGHT,
    })
  }

  if (debts.length > 0) {
    const total = round2(debts.reduce((sum, l) => sum + (l.total_balance ?? 0), 0))
    items.push({
      type: 'section',
      key: 'debts',
      data: { title: 'Debts', totalLabel: hideAmounts ? MASKED_AMOUNT : formatRM(total) },
      height: SECTION_ROW_HEIGHT,
    })
    debts.forEach(pushRow)
  }

  if (commitments.length > 0) {
    const total = round2(commitments.reduce((sum, l) => sum + (l.monthly_payment ?? 0), 0))
    items.push({
      type: 'section',
      key: 'commitments',
      data: { title: 'Commitments', totalLabel: hideAmounts ? `${MASKED_AMOUNT}/month` : `${formatRM(total)}/month` },
      height: SECTION_ROW_HEIGHT,
    })
    commitments.forEach(pushRow)
  }

  return items
}

type LoadState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; count: number; monthlyLabel: string; subLabel: string }

export function CommitmentsScreen() {
  const [dataSource] = useState(createDataSource)
  const [state, setState] = useState<LoadState>({ status: 'loading' })
  const [showLiabilitySheet, setShowLiabilitySheet] = useState(false)
  const [payTarget, setPayTarget] = useState<LiabilityInterface | null>(null)
  const [reloadKey, setReloadKey] = useState(0)
  const [refreshing, setRefreshing] = useState(false)
  const [hideAmounts, setHideAmounts] = useAtom(hideAmountsAtom)
  // Raw (unmasked) liabilities; row + header labels are (re)derived from them
  // whenever the hide-amounts toggle flips, so masking needs no refetch.
  const [liabilities, setLiabilities] = useState<LiabilityInterface[] | null>(null)
  // Row Pay pills resolve their liability from the last loaded list.
  const liabilitiesRef = useRef<LiabilityInterface[]>([])
  onPayLiability = (liabilityId: number) => {
    const liability = liabilitiesRef.current.find((l) => l.id === liabilityId)
    if (liability) setPayTarget(liability)
  }

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        // getAllLiabilities(): active liabilities with total_balance,
        // monthly_payment, remaining_month and the linked reminder due date.
        const rows = await getAllLiabilities()
        if (cancelled) return
        liabilitiesRef.current = rows
        setLiabilities(rows)
        setRefreshing(false)
      } catch (err) {
        if (!cancelled) {
          setRefreshing(false)
          setState({
            status: 'error',
            message: err instanceof Error ? err.message : String(err),
          })
        }
      }
    })()
    return () => {
      cancelled = true
    }
  }, [reloadKey])

  // (Re)build the list rows + header whenever the liabilities or the
  // hide-amounts toggle change (HomeScreen pattern); keys/heights stay
  // stable so only the labels re-render.
  useEffect(() => {
    if (!liabilities) return
    const totalMonthly = round2(liabilities.reduce((sum, l) => sum + (l.monthly_payment ?? 0), 0))
    const totalDebt = round2(
      liabilities.filter((l) => !isCommitmentOf(l)).reduce((sum, l) => sum + (l.total_balance ?? 0), 0),
    )
    dataSource.replaceData(toListItems(liabilities, hideAmounts))
    setState({
      status: 'ready',
      count: liabilities.length,
      monthlyLabel: hideAmounts ? `${MASKED_AMOUNT}/month` : `${formatRM(totalMonthly)}/month`,
      subLabel: `${hideAmounts ? MASKED_AMOUNT : formatRM(totalDebt)} total debt · ${liabilities.length} ${
        liabilities.length === 1 ? 'liability' : 'liabilities'
      }`,
    })
  }, [dataSource, liabilities, hideAmounts])

  return (
    <View layout={{ flex: 1 }} style={{ background: palette.ground }}>
      <View layout={{ paddingHorizontal: 20, paddingTop: 16, paddingBottom: 8 }}>
        <View layout={{ flexDirection: 'row', alignItems: 'center' }}>
          <Text color={palette.inkBright} font={fontDisplay} fontSize={26} layout={{ flex: 1 }} numberOfLines={1} iosRenderer="core-text">
            Commitments
          </Text>
          <IconButton
            icon={hideAmounts ? 'eye-off-outline' : 'eye-outline'}
            label={hideAmounts ? 'Show amounts' : 'Hide amounts'}
            onPress={() => setHideAmounts(!hideAmounts)}
          />
          <IconButton icon="add" label="Add debt or commitment" onPress={() => setShowLiabilitySheet(true)} />
        </View>
        {state.status === 'ready' ? (
          <View layout={{ marginTop: 8 }}>
            <Text color={palette.inkSoft} fontSize={13} numberOfLines={1} iosRenderer="core-text">
              {'Total monthly commitment'}
            </Text>
            <Text color={palette.inkBright} font={fontDisplay} fontSize={26} layout={{ marginTop: 2 }} numberOfLines={1} iosRenderer="core-text">
              {state.monthlyLabel}
            </Text>
            <Text color={palette.inkSoft} fontSize={13} layout={{ marginTop: 2 }} numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
              {state.subLabel}
            </Text>
          </View>
        ) : null}
      </View>

      {state.status === 'loading' ? (
        <View layout={{ flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 24 }}>
          <Text color={palette.inkSoft} numberOfLines={1} iosRenderer="core-text">Loading commitments…</Text>
        </View>
      ) : state.status === 'error' ? (
        <View layout={{ flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 24 }}>
          <Text color={palette.ember} fontWeight="semibold" numberOfLines={1} iosRenderer="core-text">Couldn’t load commitments</Text>
          <Text color={palette.inkSoft} layout={{ marginTop: 8 }} numberOfLines={4}>{state.message}</Text>
        </View>
      ) : state.count === 0 ? (
        <View layout={{ flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 24 }}>
          <Text color={palette.ink} fontWeight="semibold" numberOfLines={1} iosRenderer="core-text">No commitments yet</Text>
          <Text color={palette.inkSoft} layout={{ marginTop: 8 }} numberOfLines={2}>Debts and monthly commitments you add will appear here.</Text>
        </View>
      ) : (
        <List
          dataSource={dataSource}
          renderers={renderers}
          estimatedItemSize={ROW_HEIGHT}
          contentPadding={{ top: 8, right: 20, bottom: 24, left: 20 }}
          layout={{ flex: 1 }}
          refreshControl={{
            refreshing,
            tintColor: palette.verdigrisLt,
            onRefresh: () => {
              setRefreshing(true)
              setReloadKey((k) => k + 1)
            },
          }}
        />
      )}

      <LiabilitySheet
        visible={showLiabilitySheet}
        onClose={() => setShowLiabilitySheet(false)}
        onSaved={() => setReloadKey((k) => k + 1)}
      />
      <PayNowSheet
        visible={payTarget != null}
        liability={payTarget}
        onClose={() => setPayTarget(null)}
        onSaved={() => setReloadKey((k) => k + 1)}
      />
    </View>
  )
}
