import { useEffect, useMemo, useRef, useState } from 'react'
import { List, ListDataSource, TapGestureRecognizer, Text, View, type ListRenderers } from 'nitro-ui-renderer'
import { fontDisplay, fontSansSemiBold } from '../theme/fonts'
import { haptic } from '../constants/motion'
import { palette } from '../constants/palette'
import type { TaxReliefCategoryKey } from '../interface/tax-relief'
import { getSyncState } from '../local/lhdn-relief-sync-service'
import { round2 } from '../local/money'
import { getCapsForYear, getReliefSummary, getReliefTransactions } from '../local/tax-relief-service'

// Read-only Tax Relief (pilot): per-category claimed vs cap for a chosen
// assessment year. Rendering follows TransactionsScreen/HomeScreen: `List`
// (native recycled cells via ListDataSource) for the category rows, with
// the year stepper and totals in the static header above it.
// No navigation here: the parent (App.tsx) wires routes.
// TODO: edit caps (updateCap), LHDN check/apply flow
// (runAndRecordSyncCheck/applySyncDiffs) and the evidence export — all
// write/network actions deliberately out of this read-only port.
// Custom fonts also TODO (system font for now).

type RowData = {
  title: string
  claimedLabel: string
  claimedColor: string
  subtitle: string
  subtitleColor: string
}

type Rows = { relief: RowData }

const renderers: ListRenderers<Rows> = {
  relief: ({ item }) => {
    const d = item.data
    return (
      <View
        layout={{ flexDirection: 'row', alignItems: 'center', padding: 12, marginBottom: 8 }}
        style={{ background: palette.plate, borderColor: palette.hairlineSoft, cornerRadius: 12 }}
      >
        <View layout={{ flex: 1 }}>
          <Text color={palette.inkBright} fontSize={15} fontWeight="semibold" numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
            {d.title}
          </Text>
          <Text color={d.subtitleColor} fontSize={12} layout={{ marginTop: 2 }} numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
            {d.subtitle}
          </Text>
        </View>
        <Text color={d.claimedColor} fontSize={15} fontWeight="semibold" layout={{ marginLeft: 12 }} numberOfLines={1} iosRenderer="core-text">
          {d.claimedLabel}
        </Text>
      </View>
    )
  },
}

function createDataSource() {
  return new ListDataSource<Rows>({
    isContentEqualByType: {
      relief: (before, after) =>
        before.data.title === after.data.title &&
        before.data.claimedLabel === after.data.claimedLabel &&
        before.data.claimedColor === after.data.claimedColor &&
        before.data.subtitle === after.data.subtitle &&
        before.data.subtitleColor === after.data.subtitleColor,
    },
  })
}

/** 44px tap target with a chevron glyph — the IconButton/SilverButton TapGestureRecognizer pattern. */
function StepperButton({ glyph, label, onPress }: { glyph: string; label: string; onPress: () => void }) {
  void label
  const latest = useRef({ onPress })
  latest.current = { onPress }

  const tap = useMemo(() => {
    const recognizer = new TapGestureRecognizer()
    recognizer.onTap = () => {
      haptic.select()
      latest.current.onPress()
    }
    return recognizer
  }, [])

  return (
    <View
      layout={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}
      gestureRecognizers={[tap]}
    >
      <Text color={palette.gold} fontSize={26} fontWeight="semibold" numberOfLines={1} iosRenderer="core-text">
        {glyph}
      </Text>
    </View>
  )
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

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

function formatDate(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10)
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`
}

/** Cap for the row comes from getCapsForYear (the editable source of truth), falling back to the summary's own cap. */
function toRow(args: {
  label: string
  claimed: number
  cap: number
}): RowData {
  const claimed = round2(args.claimed)
  const cap = round2(args.cap)
  const overCap = claimed > cap
  const remaining = Math.max(round2(cap - claimed), 0)
  const over = round2(claimed - cap)
  return {
    title: args.label,
    claimedLabel: formatRM(claimed),
    claimedColor: overCap ? palette.gold : palette.inkBright,
    subtitle: overCap
      ? `Cap ${formatRM(cap)} · ${formatRM(over)} over cap`
      : `Cap ${formatRM(cap)} · ${formatRM(remaining)} remaining`,
    subtitleColor: overCap ? palette.ember : palette.inkSoft,
  }
}

type LhdnLine =
  | { kind: 'none' }
  | { kind: 'ok'; label: string }
  | { kind: 'error'; label: string }

type LoadState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | {
      status: 'ready'
      categoryCount: number
      totalClaimedLabel: string
      totalLine: string
      lhdnLine: LhdnLine
    }

export function TaxScreen() {
  const [dataSource] = useState(createDataSource)
  const [year, setYear] = useState(() => new Date().getFullYear())
  const [state, setState] = useState<LoadState>({ status: 'loading' })

  const stepYear = (delta: number) => {
    setState({ status: 'loading' })
    setYear((y) => y + delta)
  }

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const [summary, caps, transactions] = await Promise.all([
          getReliefSummary(year),
          getCapsForYear(year),
          getReliefTransactions(year),
        ])
        // LHDN sync state is context only — a failure there must not blank
        // the relief figures, so it degrades to "no line" independently.
        const sync = await getSyncState().catch(() => null)
        if (cancelled) return

        const capByCategory = new Map<TaxReliefCategoryKey, number>(
          caps.map((c) => [c.category_key, c.cap_amount]),
        )
        let totalClaimed = 0
        let totalCap = 0
        dataSource.replaceData(
          summary.map((s) => {
            const cap = capByCategory.get(s.category_key) ?? s.cap
            totalClaimed += s.claimed
            totalCap += cap
            return {
              type: 'relief' as const,
              key: s.category_key,
              data: toRow({ label: s.label, claimed: s.claimed, cap }),
              height: 62,
            }
          }),
        )

        let lhdnLine: LhdnLine = { kind: 'none' }
        if (sync?.lastError) {
          lhdnLine = { kind: 'error', label: `LHDN check failed: ${sync.lastError}` }
        } else if (sync?.lastCheckedAt) {
          const parts = [`LHDN last checked ${formatDate(sync.lastCheckedAt)}`]
          if (sync.pendingDiffs.length > 0) {
            parts.push(
              `${sync.pendingDiffs.length} ${sync.pendingDiffs.length === 1 ? 'update' : 'updates'} pending review`,
            )
          }
          if (sync.unmatched.length > 0) {
            parts.push(`${sync.unmatched.length} unverified`)
          }
          lhdnLine = { kind: 'ok', label: parts.join(' · ') }
        } else if (sync) {
          lhdnLine = { kind: 'ok', label: 'LHDN caps not checked yet' }
        }

        setState({
          status: 'ready',
          categoryCount: summary.length,
          totalClaimedLabel: formatRM(totalClaimed),
          totalLine:
            `of ${formatRM(totalCap)} across all categories · ` +
            `${transactions.length} relief ${transactions.length === 1 ? 'transaction' : 'transactions'}`,
          lhdnLine,
        })
      } catch (err) {
        if (!cancelled) {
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
  }, [dataSource, year])

  return (
    <View layout={{ flex: 1 }} style={{ background: palette.ground }}>
      <View layout={{ paddingHorizontal: 20, paddingTop: 16, paddingBottom: 8 }}>
        <Text color={palette.inkBright} font={fontDisplay} fontSize={26} numberOfLines={1} iosRenderer="core-text">
          Tax relief
        </Text>

        <View layout={{ flexDirection: 'row', alignItems: 'center', marginTop: 8 }}>
          <StepperButton glyph="‹" label="Previous year" onPress={() => stepYear(-1)} />
          <View layout={{ flex: 1, alignItems: 'center' }}>
            <Text color={palette.inkBright} font={fontSansSemiBold} fontSize={17} numberOfLines={1} iosRenderer="core-text">
              {`YA${year}`}
            </Text>
          </View>
          <StepperButton glyph="›" label="Next year" onPress={() => stepYear(1)} />
        </View>

        {state.status === 'ready' ? (
          <View layout={{ marginTop: 8 }}>
            <Text color={palette.inkSoft} fontSize={13} numberOfLines={1} iosRenderer="core-text">
              {'Total claimed'}
            </Text>
            <Text color={palette.gold} font={fontDisplay} fontSize={26} layout={{ marginTop: 2 }} numberOfLines={1} iosRenderer="core-text">
              {state.totalClaimedLabel}
            </Text>
            <Text color={palette.inkSoft} fontSize={13} layout={{ marginTop: 2 }} numberOfLines={2} ellipsizeMode="tail">
              {state.totalLine}
            </Text>
            {state.lhdnLine.kind === 'ok' ? (
              <Text color={palette.inkFaint} fontSize={12} layout={{ marginTop: 4 }} numberOfLines={2} ellipsizeMode="tail">
                {state.lhdnLine.label}
              </Text>
            ) : state.lhdnLine.kind === 'error' ? (
              <Text color={palette.ember} fontSize={12} layout={{ marginTop: 4 }} numberOfLines={2} ellipsizeMode="tail">
                {state.lhdnLine.label}
              </Text>
            ) : null}
          </View>
        ) : null}
      </View>

      {state.status === 'loading' ? (
        <View layout={{ flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 24 }}>
          <Text color={palette.inkSoft} numberOfLines={1} iosRenderer="core-text">Loading tax relief…</Text>
        </View>
      ) : state.status === 'error' ? (
        <View layout={{ flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 24 }}>
          <Text color={palette.ember} fontWeight="semibold" numberOfLines={1} iosRenderer="core-text">Couldn’t load tax relief</Text>
          <Text color={palette.inkSoft} layout={{ marginTop: 8 }} numberOfLines={4}>{state.message}</Text>
        </View>
      ) : state.categoryCount === 0 ? (
        <View layout={{ flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 24 }}>
          <Text color={palette.ink} fontWeight="semibold" numberOfLines={1} iosRenderer="core-text">No relief categories</Text>
          <Text color={palette.inkSoft} layout={{ marginTop: 8 }} numberOfLines={2}>{`Relief categories for YA${year} will appear here.`}</Text>
        </View>
      ) : (
        <List
          dataSource={dataSource}
          renderers={renderers}
          estimatedItemSize={62}
          contentPadding={{ top: 8, right: 20, bottom: 24, left: 20 }}
          layout={{ flex: 1 }}
        />
      )}
    </View>
  )
}
