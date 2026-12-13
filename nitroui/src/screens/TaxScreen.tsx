import { useEffect, useMemo, useRef, useState } from 'react'
import { useAtom } from 'jotai'
import { List, ListDataSource, TapGestureRecognizer, Text, View, type ListRenderers } from 'nitro-ui-renderer'
import { Share } from 'nitro-ui-share'
import { fontDisplay, fontSansSemiBold } from '../theme/fonts'
import { haptic } from '../constants/motion'
import { palette } from '../constants/palette'
import { hideAmountsAtom } from '../state/privacy.state'
import { Directory, File, Paths } from '../platform/file-system'
import { IconButton } from '../components/silver/icon-button'
import { ErrorModal } from '../components/modal/error-modal'
import { useErrorModal } from '../components/modal/useErrorModal'
import { MoneyInput } from '../components/silver/money-input'
import { Sheet } from '../components/silver/sheet'
import { SheetHost } from '../components/silver/sheet-host'
import { SilverButton } from '../components/silver/silver-button'
import { fieldBoxLayout, fieldBoxStyle, fieldLabelText, hintText } from '../components/silver/field-styles'
import { TAX_RELIEF_CATEGORY_LABELS, type TaxReliefCategoryKey } from '../interface/tax-relief'
import {
  applySyncDiffs,
  getSyncState,
  runAndRecordSyncCheck,
  type LhdnReliefDiff,
} from '../local/lhdn-relief-sync-service'
import { round2 } from '../local/money'
import { getCapsForYear, getReliefSummary, getReliefTransactions, updateCap } from '../local/tax-relief-service'

// Tax Relief: per-category claimed vs cap for a chosen assessment year.
// Rendering follows TransactionsScreen/HomeScreen: `List` (native recycled
// cells via ListDataSource) for the category rows, with the year stepper,
// totals and the LHDN check/apply section in the static header above it.
// Tapping a category row opens the edit-cap sheet (updateCap); the header's
// "Check LHDN" runs runAndRecordSyncCheck and, when getSyncState reports
// pending diffs, "Apply changes" applies all of them via
// applySyncDiffs(year, keys) — mobile's selective-review modal is simplified
// to apply-all here (diffs are listed inline above the button).
// No navigation here: the parent (App.tsx) wires routes.
// Evidence export (mobile handleExport) writes the same two-section CSV
// to cache/tax-relief-export and hands the file URI to the share sheet
// (the BackupScreen pattern; nitro-ui-share has no file API). Hide-amounts
// (hideAmountsAtom, eye toggle in the header) masks claimed/cap figures.
// Custom fonts also TODO (system font for now).

type RowData = {
  categoryKey: TaxReliefCategoryKey
  cap: number
  title: string
  claimedLabel: string
  claimedColor: string
  subtitle: string
  subtitleColor: string
}

type Rows = { relief: RowData }

function createDataSource() {
  return new ListDataSource<Rows>({
    isContentEqualByType: {
      relief: (before, after) =>
        before.data.categoryKey === after.data.categoryKey &&
        before.data.cap === after.data.cap &&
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

/** Same mask as HomeScreen / hooks/use-format-rm, shown while amounts are hidden. */
const MASKED_AMOUNT = 'RM****'

function formatRM(value: number, hideAmounts = false): string {
  if (hideAmounts) return MASKED_AMOUNT
  const rounded = round2(Math.abs(value))
  const body = rmFormatter ? rmFormatter.format(rounded) : groupSelected(rounded)
  return `${round2(value) < 0 ? '-' : ''}RM ${body}`
}

function csvEscape(value: string): string {
  return `"${value.replace(/"/g, '""')}"`
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

function formatDate(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10)
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`
}

/** Cap for the row comes from getCapsForYear (the editable source of truth), falling back to the summary's own cap. */
function toRow(args: {
  categoryKey: TaxReliefCategoryKey
  label: string
  claimed: number
  cap: number
  hideAmounts?: boolean
}): RowData {
  const hide = args.hideAmounts ?? false
  const claimed = round2(args.claimed)
  const cap = round2(args.cap)
  const overCap = claimed > cap
  const remaining = Math.max(round2(cap - claimed), 0)
  const over = round2(claimed - cap)
  return {
    categoryKey: args.categoryKey,
    cap,
    title: args.label,
    claimedLabel: formatRM(claimed, hide),
    claimedColor: overCap ? palette.gold : palette.inkBright,
    subtitle: overCap
      ? `Cap ${formatRM(cap, hide)} · ${formatRM(over, hide)} over cap`
      : `Cap ${formatRM(cap, hide)} · ${formatRM(remaining, hide)} remaining`,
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
      pendingDiffs: LhdnReliefDiff[]
    }

type EditingCap = { categoryKey: TaxReliefCategoryKey; label: string }

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

export function TaxScreen() {
  const [dataSource] = useState(createDataSource)
  const [year, setYear] = useState(() => new Date().getFullYear())
  const [state, setState] = useState<LoadState>({ status: 'loading' })
  const [reloadNonce, setReloadNonce] = useState(0)
  const { error, isVisible, hideError, showError } = useErrorModal()

  // Edit-cap sheet.
  const [editing, setEditing] = useState<EditingCap | null>(null)
  const [capInput, setCapInput] = useState('')
  const [capError, setCapError] = useState<string | null>(null)
  const [savingCap, setSavingCap] = useState(false)

  const [hideAmounts, setHideAmounts] = useAtom(hideAmountsAtom)

  // LHDN check/apply.
  const [syncBusy, setSyncBusy] = useState<'check' | 'apply' | null>(null)
  const [lhdnMessage, setLhdnMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)

  // Evidence export.
  const [exporting, setExporting] = useState(false)
  const [exportMessage, setExportMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)

  const stepYear = (delta: number) => {
    setState({ status: 'loading' })
    setYear((y) => y + delta)
  }

  const reload = () => setReloadNonce((n) => n + 1)

  const openEditCap = (categoryKey: TaxReliefCategoryKey, label: string, cap: number) => {
    setEditing({ categoryKey, label })
    setCapInput(String(cap))
    setCapError(null)
  }
  const openEditRef = useRef(openEditCap)
  openEditRef.current = openEditCap

  // In-component renderers (VaultScreen pattern): a fresh TapGestureRecognizer
  // per cell bind, wired to the latest openEditCap via ref — recycled cells
  // rebind with a new category/cap.
  const renderers = useMemo<ListRenderers<Rows>>(
    () => ({
      relief: ({ item }) => {
        const d = item.data
        const tap = new TapGestureRecognizer()
        tap.onTap = () => {
          haptic.select()
          openEditRef.current(d.categoryKey, d.title, d.cap)
        }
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
              <Text color={d.subtitleColor} fontSize={12} layout={{ marginTop: 2 }} numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
                {d.subtitle}
              </Text>
            </View>
            <Text color={d.claimedColor} fontSize={15} fontWeight="semibold" layout={{ marginLeft: 12 }} numberOfLines={1} iosRenderer="core-text">
              {d.claimedLabel}
            </Text>
            <Text color={palette.gold} fontSize={15} fontWeight="semibold" layout={{ marginLeft: 6 }} numberOfLines={1} iosRenderer="core-text">
              ›
            </Text>
          </View>
        )
      },
    }),
    [],
  )

  const handleSaveCap = async () => {
    if (!editing || savingCap) return
    const amount = Number(capInput.replace(/,/g, ''))
    if (!Number.isFinite(amount) || amount <= 0) {
      setCapError('Enter a cap amount above RM 0')
      return
    }
    setSavingCap(true)
    setCapError(null)
    try {
      await updateCap(year, editing.categoryKey, amount)
      haptic.success()
      setEditing(null)
      reload()
    } catch (err) {
      setCapError(errorMessage(err))
      showError({ message: errorMessage(err) })
    } finally {
      setSavingCap(false)
    }
  }

  // Port of mobile tax-relief.tsx handleExport: two-section CSV (summary
  // with the editable caps, then per-transaction evidence), fetched fresh
  // so the screen itself never holds every transaction in memory.
  const handleExport = async () => {
    if (exporting) return
    setExporting(true)
    setExportMessage(null)
    try {
      const [summary, caps, transactions] = await Promise.all([
        getReliefSummary(year),
        getCapsForYear(year),
        getReliefTransactions(year),
      ])
      const capByCategory = new Map<TaxReliefCategoryKey, number>(
        caps.map((c) => [c.category_key, c.cap_amount]),
      )
      const lines: string[] = []
      lines.push(`Tax Relief Evidence — YA${year}`)
      lines.push('')
      lines.push('Category,Claimed,Cap,Remaining')
      for (const s of summary) {
        const cap = round2(capByCategory.get(s.category_key) ?? s.cap)
        const remaining = Math.max(round2(cap - s.claimed), 0)
        lines.push([csvEscape(s.label), s.claimed, cap, remaining].join(','))
      }
      lines.push('')
      lines.push('Category,Date,Description,Amount,Receipts Attached')
      for (const t of transactions) {
        const d = new Date(t.occurred_at)
        const dateLabel = Number.isNaN(d.getTime()) ? t.occurred_at.slice(0, 10) : d.toLocaleDateString('en-MY')
        lines.push(
          [csvEscape(t.category_label), dateLabel, csvEscape(t.description ?? t.note ?? ''), t.amount, t.receipt_count].join(','),
        )
      }

      const dir = new Directory(Paths.cache, 'tax-relief-export')
      if (!(await dir.exists())) await dir.create({ intermediates: true })
      const file = new File(dir, `TaxRelief-YA${year}.csv`)
      if (await file.exists()) await file.delete()
      await file.write(lines.join('\n'))

      // nitro-ui-share has no file API: a file:// URL shares the file on
      // iOS and as text on Android (BackupScreen pattern) — keep the saved
      // path as the fallback either way.
      try {
        await Share.share({ url: file.uri, title: `TaxRelief-YA${year}.csv` })
      } catch {
        // Saved path below is the fallback.
      }
      haptic.success()
      setExportMessage({ kind: 'ok', text: `Evidence saved: ${file.uri}` })
    } catch (err) {
      setExportMessage({ kind: 'error', text: `Couldn’t export evidence: ${errorMessage(err)}` })
      showError({ message: errorMessage(err) })
    } finally {
      setExporting(false)
    }
  }

  const handleCheckLhdn = async () => {
    if (syncBusy) return
    setSyncBusy('check')
    setLhdnMessage(null)
    try {
      const result = await runAndRecordSyncCheck(year)
      haptic.success()
      setLhdnMessage({
        kind: 'ok',
        text:
          result.diffs.length > 0
            ? `LHDN check complete — ${result.diffs.length} cap ${result.diffs.length === 1 ? 'update' : 'updates'} to review below.`
            : 'LHDN check complete — no cap changes found.',
      })
    } catch (err) {
      setLhdnMessage({ kind: 'error', text: `Couldn’t check LHDN: ${errorMessage(err)}` })
      showError({ message: errorMessage(err) })
    } finally {
      setSyncBusy(null)
      reload()
    }
  }

  const handleApplyLhdn = async () => {
    if (syncBusy || state.status !== 'ready' || state.pendingDiffs.length === 0) return
    const keys = state.pendingDiffs.map((d) => d.category_key)
    setSyncBusy('apply')
    setLhdnMessage(null)
    try {
      await applySyncDiffs(year, keys)
      haptic.success()
      setLhdnMessage({
        kind: 'ok',
        text: `Applied ${keys.length} LHDN cap ${keys.length === 1 ? 'update' : 'updates'}.`,
      })
    } catch (err) {
      setLhdnMessage({ kind: 'error', text: `Couldn’t apply LHDN updates: ${errorMessage(err)}` })
      showError({ message: errorMessage(err) })
    } finally {
      setSyncBusy(null)
      reload()
    }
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
              data: toRow({ categoryKey: s.category_key, label: s.label, claimed: s.claimed, cap, hideAmounts }),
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
          totalClaimedLabel: formatRM(totalClaimed, hideAmounts),
          totalLine:
            `of ${formatRM(totalCap, hideAmounts)} across all categories · ` +
            `${transactions.length} relief ${transactions.length === 1 ? 'transaction' : 'transactions'}`,
          lhdnLine,
          pendingDiffs: sync?.pendingDiffs ?? [],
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
  }, [dataSource, year, reloadNonce, hideAmounts])

  return (
    <>
    <View layout={{ flex: 1 }} style={{ background: palette.ground }}>
      <View layout={{ paddingHorizontal: 20, paddingTop: 16, paddingBottom: 8 }}>
        <View layout={{ flexDirection: 'row', alignItems: 'center' }}>
          <Text color={palette.inkBright} font={fontDisplay} fontSize={26} layout={{ flex: 1 }} numberOfLines={1} iosRenderer="core-text">
            Tax relief
          </Text>
          <IconButton
            icon={hideAmounts ? 'eye-off-outline' : 'eye-outline'}
            label={hideAmounts ? 'Show amounts' : 'Hide amounts'}
            onPress={() => setHideAmounts(!hideAmounts)}
          />
        </View>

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

            <View layout={{ marginTop: 12, gap: 8 }}>
              <SilverButton
                label={exporting ? 'Preparing export…' : 'Export evidence (CSV)'}
                variant="secondary"
                full
                loading={exporting}
                disabled={exporting}
                accessibilityLabel="Export tax relief evidence as CSV"
                onPress={handleExport}
              />
              {exportMessage ? (
                <Text
                  color={exportMessage.kind === 'error' ? palette.ember : palette.inkSoft}
                  fontSize={12}
                  numberOfLines={3}
                  ellipsizeMode="tail"
                >
                  {exportMessage.text}
                </Text>
              ) : null}
              <SilverButton
                label={syncBusy === 'check' ? 'Checking LHDN…' : 'Check LHDN'}
                variant="secondary"
                full
                loading={syncBusy === 'check'}
                disabled={syncBusy != null}
                accessibilityLabel="Check LHDN for relief updates"
                onPress={handleCheckLhdn}
              />
              {state.pendingDiffs.length > 0 ? (
                <>
                  <Text color={palette.inkSoft} fontSize={12} layout={{ marginTop: 2 }} numberOfLines={1}>
                    {`LHDN may have updated ${state.pendingDiffs.length} relief ${state.pendingDiffs.length === 1 ? 'category' : 'categories'}:`}
                  </Text>
                  {state.pendingDiffs.map((d) => (
                    <Text key={d.category_key} color={palette.inkSoft} fontSize={12} numberOfLines={1} ellipsizeMode="tail">
                      {`• ${TAX_RELIEF_CATEGORY_LABELS[d.category_key]}: ${formatRM(d.current_cap, hideAmounts)} → ${formatRM(d.scraped_amount, hideAmounts)}`}
                    </Text>
                  ))}
                  <SilverButton
                    label={syncBusy === 'apply' ? 'Applying…' : `Apply changes (${state.pendingDiffs.length})`}
                    variant="primary"
                    full
                    loading={syncBusy === 'apply'}
                    disabled={syncBusy != null}
                    accessibilityLabel="Apply LHDN relief updates"
                    onPress={handleApplyLhdn}
                  />
                </>
              ) : null}
              {lhdnMessage ? (
                <Text
                  color={lhdnMessage.kind === 'error' ? palette.ember : palette.inkSoft}
                  fontSize={12}
                  layout={{ marginTop: 2 }}
                  numberOfLines={3}
                  ellipsizeMode="tail"
                >
                  {lhdnMessage.text}
                </Text>
              ) : null}
            </View>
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

      <SheetHost
        visible={editing != null}
        onClose={() => {
          if (!savingCap) setEditing(null)
        }}
      >
        <Sheet
          title="Edit cap"
          subtitle={editing ? editing.label : undefined}
          onClose={() => {
            if (!savingCap) setEditing(null)
          }}
          footer={
            <View layout={{ gap: 12 }}>
              <SilverButton
                label={savingCap ? 'Saving…' : 'Save'}
                variant="primary"
                full
                loading={savingCap}
                disabled={savingCap}
                onPress={handleSaveCap}
              />
              <SilverButton
                label="Cancel"
                variant="secondary"
                full
                disabled={savingCap}
                onPress={() => setEditing(null)}
              />
            </View>
          }
        >
          <Text color={palette.inkSoft} fontSize={14} lineHeight={20} layout={{ marginBottom: 16 }}>
            {`LHDN revises relief caps yearly. Adjust this if YA${year}'s published amount differs.`}
          </Text>
          <View layout={{ marginBottom: 4 }}>
            <Text {...fieldLabelText()}>Cap amount</Text>
            <View layout={fieldBoxLayout()} style={fieldBoxStyle()}>
              <Text color={palette.inkSoft} fontSize={16} lineHeight={22} layout={{ marginRight: 8 }}>
                RM
              </Text>
              <MoneyInput
                placeholder="0.00"
                value={capInput}
                onChangeText={setCapInput}
                editable={!savingCap}
                layout={{ flex: 1 }}
              />
            </View>
            {capError ? (
              <Text color={palette.ember} fontSize={12} lineHeight={16} layout={{ marginTop: 6 }}>
                {capError}
              </Text>
            ) : (
              <Text {...hintText()}>Tap a digit to enter the amount in sen steps.</Text>
            )}
          </View>
        </Sheet>
      </SheetHost>
    </View>
    <ErrorModal visible={isVisible} error={error} onClose={hideError} />
    </>
  )
}
