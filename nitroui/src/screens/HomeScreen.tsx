import { useEffect, useState } from 'react'
import { useAtom } from 'jotai'
import { List, ListDataSource, TapGestureRecognizer, Text, View, type ListRenderers } from 'nitro-ui-renderer'
import { fontDisplay, fontSansSemiBold } from '../theme/fonts'
import logo from '../assets/logo.svg'
import { AssetSheet } from '../components/asset/asset-sheet'
import { IconButton } from '../components/silver/icon-button'
import { categoryColor, palette } from '../constants/palette'
import { navigateToAssetDetail } from '../hooks/use-destination-nav'
import type { AssetCategory, AssetInterface } from '../interface/asset'
import { getAllAllocations, getAllAssets } from '../local/asset-service'
import { getAllLiabilities } from '../local/liability-service'
import { CURRENT_SCHEMA_VERSION, getDb } from '../local/db'
import { round2 } from '../local/money'
import { initServerSession } from '../local/server-session'
import { hideAmountsAtom } from '../state/privacy.state'
import { captureMode, peekQueue } from '../transaction-capture'

// Real Home (pilot): net-worth header + account rows via asset-service.
// Rendering follows TransactionsScreen: `List` (native recycled cells)
// because accounts are an unbounded collection — ScrollView would keep
// every row in the tree (docs/components/list.md vs scroll-view.md).
// Row tap navigates to the asset detail route; the header "+" opens
// AssetSheet (create; edit mode is driven from the detail screen).
// Hide-amounts: the header eye toggles `hideAmountsAtom` (persisted by
// PrivacySync via ui-settings-service); row + net-worth amounts then render
// masked (`RM****`, same mask as hooks/use-format-rm) instead of
// formatSignedRM — masked manually here because this screen's amounts are
// precomputed signed/2-decimal labels rather than hook-format calls.
// TODO: pull-to-refresh, and custom fonts (system font for now).

type RowData = {
  id: number
  title: string
  subtitle: string
  categoryLabel: string
  categoryTint: string
  amountLabel: string
  amountColor: string
}

type Rows = { account: RowData }

const renderers: ListRenderers<Rows> = {
  account: ({ item }) => {
    const d = item.data
    // Fresh recognizer per cell bind: recycled cells rebind with a new id.
    const tap = new TapGestureRecognizer()
    tap.onTap = () => navigateToAssetDetail(d.id)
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
          {d.categoryLabel.length > 0 ? (
            <Text color={d.categoryTint} fontSize={11} fontWeight="medium" layout={{ marginTop: 2 }} numberOfLines={1} iosRenderer="core-text">
              {d.categoryLabel}
            </Text>
          ) : null}
        </View>
        <Text color={d.amountColor} fontSize={15} fontWeight="semibold" numberOfLines={1} iosRenderer="core-text">
          {d.amountLabel}
        </Text>
      </View>
    )
  },
}

function createDataSource() {
  return new ListDataSource<Rows>({
    isContentEqualByType: {
      account: (before, after) =>
        before.data.id === after.data.id &&
        before.data.title === after.data.title &&
        before.data.subtitle === after.data.subtitle &&
        before.data.categoryLabel === after.data.categoryLabel &&
        before.data.categoryTint === after.data.categoryTint &&
        before.data.amountLabel === after.data.amountLabel &&
        before.data.amountColor === after.data.amountColor,
    },
  })
}

// Category labels mirror mobile/components/zakat CATEGORY_LABELS.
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
  return `RM ${body}`
}

/** Same mask as hooks/use-format-rm's MASK, shown while amounts are hidden. */
const MASKED_AMOUNT = 'RM****'

/** Signed balance: negatives get a leading minus, positives a leading plus. */
function formatSignedRM(value: number, hideAmounts = false): string {
  if (hideAmounts) return MASKED_AMOUNT
  const rounded = round2(value)
  return `${rounded < 0 ? '-' : '+'}${formatRM(rounded)}`
}

function toRow(a: AssetInterface, hideAmounts = false): RowData {
  const subtitleParts: string[] = []
  if (a.platform?.trim()) subtitleParts.push(a.platform.trim())
  subtitleParts.push(`${a.allocation_count} ${a.allocation_count === 1 ? 'allocation' : 'allocations'}`)
  const firstCategory = a.categories[0]
  return {
    id: a.id,
    title: a.name,
    subtitle: subtitleParts.join(' · '),
    categoryLabel: a.categories.map((c) => CATEGORY_LABELS[c] ?? c).join(' · '),
    categoryTint: firstCategory ? categoryColor(firstCategory) : palette.inkSoft,
    amountLabel: formatSignedRM(a.price, hideAmounts),
    amountColor: round2(a.price) < 0 ? palette.ember : palette.inkBright,
  }
}

type LoadState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; count: number; netWorth: number }

export function HomeScreen() {
  const [dataSource] = useState(createDataSource)
  const [state, setState] = useState<LoadState>({ status: 'loading' })
  // Phase-1 migration smoke diagnostics, preserved as a small footer line
  // (parent verifies the ported layers through it). Kept verbatim in
  // content: db schema version + first tables, session signed-in or not,
  // capture mode + queued count.
  const [smoke, setSmoke] = useState('storage: starting…')
  const [showAssetSheet, setShowAssetSheet] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)
  const [hideAmounts, setHideAmounts] = useAtom(hideAmountsAtom)
  // Raw (unmasked) accounts; row labels are (re)derived from them whenever
  // the hide-amounts toggle flips, so masking never needs a refetch.
  const [assets, setAssets] = useState<AssetInterface[] | null>(null)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        // getAllAssets(): ACTIVE accounts with computed balances (price =
        // total of is_mine allocations, live gold applied) and categories.
        // getAllAllocations(): allocations of every ACTIVE account
        // (remote-first with local fallback, live gold applied to amount),
        // needed for the zakatable-only net-worth leg below.
        // getAllLiabilities(): ACTIVE liabilities only (remote-first with
        // local fallback, like getAllAssets). Mirrors mobile, where the
        // liabilities query is independent: a liability-read failure
        // degrades to no debt instead of blanking the accounts list.
        const [assetsResult, allocationsResult, liabilitiesResult] = await Promise.allSettled([
          getAllAssets(),
          getAllAllocations(),
          getAllLiabilities(),
        ])
        if (assetsResult.status === 'rejected') throw assetsResult.reason
        const assets = assetsResult.value
        const allocations = allocationsResult.status === 'fulfilled' ? allocationsResult.value : null
        const liabilities = liabilitiesResult.status === 'fulfilled' ? liabilitiesResult.value : []
        if (cancelled) return
        // User order first (sort_order), then oldest first — mirrors mobile.
        const ordered = [...assets].sort(
          (x, y) =>
            (x.sort_order ?? Number.MAX_SAFE_INTEGER) - (y.sort_order ?? Number.MAX_SAFE_INTEGER) ||
            String(x.created_at).localeCompare(String(y.created_at)) ||
            x.id - y.id,
        )
        // Mobile (components/asset/index.tsx L199-201, L245-253): the asset
        // leg is totalZakatable — sum of amount over allocations with
        // is_mine && is_zakatable (amount already has live gold applied) —
        // minus sum of total_balance over getAllLiabilities()'s ACTIVE-only
        // result. asset.price is the is_mine-only total, so it overstates
        // net worth by any mine-but-not-zakatable allocations.
        // Fallback: if the allocations read failed, degrade to the previous
        // sum(asset.price) leg instead of blanking the accounts list.
        const totalLiabilities = liabilities.reduce((sum, l) => sum + (l.total_balance ?? 0), 0)
        const totalZakatable =
          allocations != null
            ? allocations.reduce((sum, a) => sum + (a.is_mine && a.is_zakatable ? a.amount : 0), 0)
            : ordered.reduce((sum, a) => sum + a.price, 0)
        const netWorth = round2(totalZakatable - totalLiabilities)
        setAssets(ordered)
        setState({ status: 'ready', count: ordered.length, netWorth })
      } catch (err) {
        if (!cancelled) {
          setState({ status: 'error', message: err instanceof Error ? err.message : String(err) })
        }
      }
    })()
    return () => {
      cancelled = true
    }
  }, [reloadKey])

  // (Re)build the list rows whenever the accounts or the hide-amounts
  // toggle change; `height`/`key` stay stable so only labels re-render.
  useEffect(() => {
    if (!assets) return
    dataSource.replaceData(
      assets.map((a) => ({ type: 'account' as const, key: String(a.id), data: toRow(a, hideAmounts), height: 76 })),
    )
  }, [dataSource, assets, hideAmounts])

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const db = await getDb()
        const session = await initServerSession()
        const tables = await db.getAllAsync<{ name: string }>(
          "SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name LIMIT 3",
        )
        if (cancelled) return
        setSmoke(
          `db ok (schema v${CURRENT_SCHEMA_VERSION}, first tables: ${tables.map((t) => t.name).join(', ')}) · ` +
            `session: ${session ? 'signed in' : 'none'} · capture: ${captureMode() ?? 'none'} · queued: ${peekQueue().length}`,
        )
      } catch (err) {
        if (!cancelled) setSmoke(`storage failed: ${err instanceof Error ? err.message : String(err)}`)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  return (
    <View layout={{ flex: 1 }} style={{ background: palette.ground }}>
      <View layout={{ paddingHorizontal: 20, paddingTop: 16, paddingBottom: 8 }}>
        <View layout={{ flexDirection: 'row', alignItems: 'center' }}>
          <Text color={palette.inkBright} font={fontDisplay} fontSize={26} layout={{ flex: 1 }} numberOfLines={1} iosRenderer="core-text">
            Home
          </Text>
          <IconButton
            icon={hideAmounts ? 'eye-off-outline' : 'eye-outline'}
            label={hideAmounts ? 'Show amounts' : 'Hide amounts'}
            onPress={() => setHideAmounts(!hideAmounts)}
          />
          <IconButton icon="add" label="Add account" onPress={() => setShowAssetSheet(true)} />
        </View>
        {state.status === 'ready' ? (
          <View layout={{ marginTop: 8 }}>
            <Text color={palette.inkSoft} fontSize={13} numberOfLines={1} iosRenderer="core-text">
              {'Net worth'}
            </Text>
            <Text color={palette.inkBright} font={fontDisplay} fontSize={26} layout={{ marginTop: 2 }} numberOfLines={1} iosRenderer="core-text">
              {formatSignedRM(state.netWorth, hideAmounts)}
            </Text>
            <Text color={palette.inkSoft} fontSize={13} layout={{ marginTop: 2 }} numberOfLines={1} iosRenderer="core-text">
              {`${state.count} ${state.count === 1 ? 'account' : 'accounts'}`}
            </Text>
          </View>
        ) : null}
        <Text color={palette.inkBright} font={fontSansSemiBold} fontSize={17} layout={{ marginTop: 12 }} numberOfLines={1} iosRenderer="core-text">
          Accounts
        </Text>
      </View>

      {state.status === 'loading' ? (
        <View layout={{ flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 24 }}>
          <Text color={palette.inkSoft} numberOfLines={1} iosRenderer="core-text">Loading accounts…</Text>
        </View>
      ) : state.status === 'error' ? (
        <View layout={{ flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 24 }}>
          <Text color={palette.ember} fontWeight="semibold" numberOfLines={1} iosRenderer="core-text">Couldn’t load accounts</Text>
          <Text color={palette.inkSoft} layout={{ marginTop: 8 }} numberOfLines={4}>{state.message}</Text>
        </View>
      ) : state.count === 0 ? (
        <View layout={{ flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 24 }}>
          <Text color={palette.ink} fontWeight="semibold" numberOfLines={1} iosRenderer="core-text">No accounts yet</Text>
          <Text color={palette.inkSoft} layout={{ marginTop: 8 }} numberOfLines={2}>Accounts you add for cash, gold, crypto and stock will appear here.</Text>
        </View>
      ) : (
        <List
          dataSource={dataSource}
          renderers={renderers}
          estimatedItemSize={76}
          contentPadding={{ top: 8, right: 20, bottom: 24, left: 20 }}
          layout={{ flex: 1 }}
        />
      )}

      <View layout={{ paddingHorizontal: 20, paddingVertical: 8 }} style={{ borderColor: palette.hairlineSoft }}>
        <Text color={palette.inkFaint} fontSize={11} numberOfLines={4}>
          {smoke}
        </Text>
      </View>

      <AssetSheet
        visible={showAssetSheet}
        onClose={() => setShowAssetSheet(false)}
        onSaved={() => setReloadKey((k) => k + 1)}
      />
    </View>
  )
}
