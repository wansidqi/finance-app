import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ScrollView, ScrollViewContent, TapGestureRecognizer, View, type StyleProps, type ViewProps } from 'nitro-ui-renderer'
import { Share } from 'nitro-ui-share'
import { AppText } from '../components/silver/app-text'
import { HeroCard } from '../components/silver/hero-card'
import { IconButton } from '../components/silver/icon-button'
import { MoneyInput } from '../components/silver/money-input'
import { Plate } from '../components/silver/plate'
import { ScreenFrame } from '../components/silver/screen-frame'
import { Sheet } from '../components/silver/sheet'
import { SheetHost } from '../components/silver/sheet-host'
import { SilverButton } from '../components/silver/silver-button'
import { SilverIcon } from '../components/silver/silver-icon'
import { VerdictFigure } from '../components/silver/verdict-figure'
import { EmptyState, ErrorState, LoadingRows } from '../components/silver/screen-state'
import { fieldBoxLayout, fieldBoxStyle, fieldLabelText, hintText } from '../components/silver/field-styles'
import { MeasureRow } from '../components/zakat/measure-row'
import { ErrorModal } from '../components/modal/error-modal'
import { useErrorModal } from '../components/modal/useErrorModal'
import { haptic } from '../constants/motion'
import { CONTENT_INSET, palette } from '../constants/palette'
import { formatFriendlyDate } from '../constants/format'
import { useDestinationNav } from '../hooks/use-destination-nav'
import { useFormatRM } from '../hooks/use-format-rm'
import { TAX_RELIEF_CATEGORY_LABELS, type TaxReliefCategoryKey } from '../interface/tax-relief'
import {
  applySyncDiffs,
  dismissPendingDiffs,
  getSyncState,
  runAndRecordSyncCheck,
  shouldRunScheduledCheck,
  type LhdnReliefDiff,
} from '../local/lhdn-relief-sync-service'
import { round2 } from '../local/money'
import { getCapsForYear, getReliefSummary, getReliefTransactions, updateCap } from '../local/tax-relief-service'
import { Directory, File, Paths } from '../platform/file-system'

// Pixel-exact port of mobile/app/tax-relief.tsx: ScreenFrame, HeroCard +
// VerdictFigure ("Total claimed" / "of … across all categories"), one
// Plate grouping the year stepper (gold chevrons, as shipped), Export,
// the LHDN rows and Check, then "Relief categories" MeasureRows in a
// Plate (own-max scaling per row, exactly as mobile).
//
// Deliberate divergences from mobile:
// - Year stepper is bounded (2000..current year); mobile's is unbounded.
// - LHDN error/pending/unmatched rows stack (all visible, in mobile's
//   order) instead of mobile's ternary, which hides the later states.
// - The two centred hand-rolled Plate dialogs (edit cap, LHDN review)
//   become Sheets WITH a close control (mobile's have none).
// - Caps are public LHDN figures and stay visible (`alwaysShow`) while
//   hide-amounts is on; mobile masks them. Claimed/remaining/total stay
//   masked (sign-less), matching mobile's personal-amount masking.
// - The scheduled quarterly LHDN check runs once on mount, as mobile.

const MIN_YEAR = 2000

function csvEscape(value: string): string {
  return `"${value.replace(/"/g, '""')}"`
}

type ReadyItem = {
  categoryKey: TaxReliefCategoryKey
  label: string
  claimed: number
  cap: number
  remaining: number
  overCap: boolean
}

type SyncState = {
  lastCheckedAt: string | null
  pendingDiffs: LhdnReliefDiff[]
  unmatched: TaxReliefCategoryKey[]
  lastError: string | null
}

type LoadState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; items: ReadyItem[]; sync: SyncState | null }

type EditingCap = { categoryKey: TaxReliefCategoryKey; label: string }

/** Mobile Pressable/TouchableOpacity row: a View carrying a tap recognizer. */
function TapBox({
  onPress,
  layout,
  style,
  disabled,
  children,
}: {
  onPress: () => void
  layout?: ViewProps['layout']
  style?: StyleProps
  disabled?: boolean
  children?: ReactNode
}) {
  const latest = useRef({ onPress, disabled })
  latest.current = { onPress, disabled }
  const tap = useMemo(() => {
    const recognizer = new TapGestureRecognizer()
    recognizer.onTap = () => {
      if (latest.current.disabled) return
      latest.current.onPress()
    }
    return recognizer
  }, [])
  return (
    <View isUserInteractionEnabled={!disabled} layout={layout} style={style} gestureRecognizers={[tap]}>
      {children}
    </View>
  )
}

export function TaxScreen() {
  const nav = useDestinationNav()
  const { formatRM, hideAmounts, setHideAmounts } = useFormatRM()
  const currentYear = new Date().getFullYear()
  const [year, setYear] = useState(currentYear)
  const [state, setState] = useState<LoadState>({ status: 'loading' })
  const [reloadNonce, setReloadNonce] = useState(0)
  const { error, isVisible, hideError, showError } = useErrorModal()

  const [editing, setEditing] = useState<EditingCap | null>(null)
  const [capInput, setCapInput] = useState('')
  const [capError, setCapError] = useState<string | null>(null)
  const [savingCap, setSavingCap] = useState(false)

  const [syncBusy, setSyncBusy] = useState<'check' | 'apply' | 'dismiss' | null>(null)
  const [lhdnMessage, setLhdnMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)
  const [showSyncModal, setShowSyncModal] = useState(false)
  const [selectedDiffs, setSelectedDiffs] = useState<Set<TaxReliefCategoryKey>>(new Set())

  const [exporting, setExporting] = useState(false)
  const [exportMessage, setExportMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)

  const reload = () => setReloadNonce((n) => n + 1)

  const stepYear = (delta: number) => {
    haptic.select()
    setState({ status: 'loading' })
    setYear((y) => Math.max(MIN_YEAR, Math.min(currentYear, y + delta)))
  }

  // Scheduled quarterly check, once per mount, silent (failures surface
  // via sync state on the next load, exactly as mobile).
  const ranScheduledCheck = useRef(false)
  useEffect(() => {
    if (ranScheduledCheck.current) return
    ranScheduledCheck.current = true
    shouldRunScheduledCheck()
      .then((due) => (due ? runAndRecordSyncCheck(currentYear) : null))
      .then(() => reload())
      .catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const [summary, caps, sync] = await Promise.all([
          getReliefSummary(year),
          getCapsForYear(year),
          getSyncState().catch((): SyncState | null => null),
        ])
        if (cancelled) return
        const capByCategory = new Map<TaxReliefCategoryKey, number>(caps.map((c) => [c.category_key, c.cap_amount]))
        const items: ReadyItem[] = summary.map((s) => {
          const cap = round2(capByCategory.get(s.category_key) ?? s.cap)
          const claimed = round2(s.claimed)
          return {
            categoryKey: s.category_key,
            label: s.label,
            claimed,
            cap,
            remaining: Math.max(round2(cap - claimed), 0),
            overCap: claimed > cap,
          }
        })
        setState({ status: 'ready', items, sync })
      } catch (err) {
        if (!cancelled) {
          setState({ status: 'error', message: err instanceof Error ? err.message : String(err) })
        }
      }
    })()
    return () => {
      cancelled = true
    }
  }, [year, reloadNonce])

  const ready = state.status === 'ready' ? state : null
  const items = ready?.items ?? []
  const sync = ready?.sync ?? null
  const pendingDiffs = sync?.pendingDiffs ?? []
  const unmatched = sync?.unmatched ?? []
  const lastError = sync?.lastError ?? null
  const totalClaimed = items.reduce((sum, s) => sum + s.claimed, 0)
  const totalCap = items.reduce((sum, s) => sum + s.cap, 0)

  const openEditCap = (categoryKey: TaxReliefCategoryKey, label: string, cap: number) => {
    setEditing({ categoryKey, label })
    setCapInput(String(cap))
    setCapError(null)
  }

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
      const message = err instanceof Error ? err.message : String(err)
      setCapError(message)
      showError({ message })
    } finally {
      setSavingCap(false)
    }
  }

  const handleExport = async () => {
    if (exporting) return
    setExporting(true)
    setExportMessage(null)
    try {
      const transactions = await getReliefTransactions(year)
      const lines: string[] = []
      lines.push(`Tax Relief Evidence — YA${year}`)
      lines.push('')
      lines.push('Category,Claimed,Cap,Remaining')
      for (const s of items) {
        lines.push([csvEscape(s.label), s.claimed, s.cap, s.remaining].join(','))
      }
      lines.push('')
      lines.push('Category,Date,Description,Amount,Receipts Attached')
      for (const t of transactions) {
        const d = new Date(t.occurred_at)
        const dateLabel = Number.isNaN(d.getTime()) ? t.occurred_at.slice(0, 10) : d.toLocaleDateString('en-MY')
        lines.push([csvEscape(t.category_label), dateLabel, csvEscape(t.description ?? t.note ?? ''), t.amount, t.receipt_count].join(','))
      }

      const dir = new Directory(Paths.cache, 'tax-relief-export')
      if (!(await dir.exists())) await dir.create({ intermediates: true })
      const file = new File(dir, `TaxRelief-YA${year}.csv`)
      if (await file.exists()) await file.delete()
      await file.write(lines.join('\n'))

      try {
        await Share.share({ url: file.uri, title: `TaxRelief-YA${year}.csv` })
      } catch {
        // Saved path below is the fallback (mobile shares the file directly).
      }
      haptic.success()
      setExportMessage({ kind: 'ok', text: `Evidence saved: ${file.uri}` })
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      setExportMessage({ kind: 'error', text: `Couldn’t export evidence: ${message}` })
      showError({ message })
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
            ? `LHDN check complete — ${result.diffs.length} cap update${result.diffs.length === 1 ? '' : 's'} to review.`
            : 'LHDN check complete — no cap changes found.',
      })
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      setLhdnMessage({ kind: 'error', text: `Couldn’t check LHDN: ${message}` })
      showError({ message })
    } finally {
      setSyncBusy(null)
      reload()
    }
  }

  const openSyncModal = () => {
    setSelectedDiffs(new Set(pendingDiffs.map((d) => d.category_key)))
    setShowSyncModal(true)
  }

  const toggleDiffSelected = (key: TaxReliefCategoryKey) => {
    haptic.select()
    setSelectedDiffs((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  const handleApplySelectedDiffs = async () => {
    if (syncBusy || selectedDiffs.size === 0) return
    setSyncBusy('apply')
    try {
      await applySyncDiffs(year, Array.from(selectedDiffs))
      haptic.success()
      setShowSyncModal(false)
      reload()
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      setLhdnMessage({ kind: 'error', text: `Couldn’t apply LHDN updates: ${message}` })
      showError({ message })
    } finally {
      setSyncBusy(null)
    }
  }

  const handleDismissDiffs = async () => {
    if (syncBusy) return
    setSyncBusy('dismiss')
    try {
      await dismissPendingDiffs()
      setShowSyncModal(false)
      reload()
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      showError({ message })
    } finally {
      setSyncBusy(null)
    }
  }

  const divider = () => <View layout={{ height: 1, width: '100%' }} style={{ background: palette.hairlineSoft }} />

  return (
    <>
      <ScreenFrame
        title="Tax relief"
        onBack={nav.back}
        dock={false}
        right={
          <IconButton
            icon={hideAmounts ? 'eye-off-outline' : 'eye-outline'}
            label={hideAmounts ? 'Show amounts' : 'Hide amounts'}
            onPress={() => setHideAmounts(!hideAmounts)}
          />
        }
      >
        <ScrollView layout={{ flex: 1 }} showsVerticalScrollIndicator={false} contentInsetAdjustmentBehavior="never">
          <ScrollViewContent layout={{ paddingHorizontal: CONTENT_INSET, paddingTop: 8, paddingBottom: 40 }}>
            {state.status === 'loading' ? (
              <LoadingRows count={4} />
            ) : state.status === 'error' ? (
              <ErrorState message={`Couldn't load tax relief. ${state.message}`} onRetry={reload} />
            ) : (
              <>
                <HeroCard>
                  <AppText color={palette.ink} fontWeight="medium" fontSize={14} lineHeight={20}>
                    Total claimed
                  </AppText>
                  <View layout={{ marginTop: 4 }}>
                    <VerdictFigure amount={formatRM(totalClaimed, { decimals: true })} />
                  </View>
                  <AppText color={palette.ink} fontSize={14} lineHeight={20} layout={{ marginTop: 12 }}>
                    {`of ${formatRM(totalCap, { decimals: true, alwaysShow: true })} across all categories`}
                  </AppText>
                </HeroCard>

                <Plate layout={{ marginTop: 24 }}>
                  <View layout={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingBottom: 12 }}>
                    <TapBox
                      onPress={() => stepYear(-1)}
                      disabled={year <= MIN_YEAR}
                      layout={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}
                      style={{ opacity: year <= MIN_YEAR ? 0.3 : 1 }}
                    >
                      <SilverIcon name="chevron-back" size={20} color={palette.gold} />
                    </TapBox>
                    <AppText color={palette.inkBright} fontWeight="semibold" fontSize={17} lineHeight={24} layout={{ flex: 1 }} textAlign="center">
                      {`YA${year}`}
                    </AppText>
                    <TapBox
                      onPress={() => stepYear(1)}
                      disabled={year >= currentYear}
                      layout={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}
                      style={{ opacity: year >= currentYear ? 0.3 : 1 }}
                    >
                      <SilverIcon name="chevron-forward" size={20} color={palette.gold} />
                    </TapBox>
                  </View>
                  {divider()}

                  <View layout={{ paddingTop: 16 }}>
                    <SilverButton
                      label={exporting ? 'Preparing export' : 'Export evidence (CSV)'}
                      variant="secondary"
                      full
                      loading={exporting}
                      disabled={exporting}
                      accessibilityLabel="Export tax relief evidence as CSV"
                      onPress={handleExport}
                    />
                    {exportMessage ? (
                      <AppText color={exportMessage.kind === 'error' ? palette.ember : palette.inkSoft} fontSize={12} lineHeight={16} layout={{ marginTop: 8 }}>
                        {exportMessage.text}
                      </AppText>
                    ) : null}

                    {lastError ? (
                      <>
                        <TapBox
                          onPress={() => void handleCheckLhdn()}
                          disabled={syncBusy != null}
                          layout={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8 }}
                        >
                          <SilverIcon name="cloud-offline-outline" size={18} color={palette.ember} />
                          <AppText color={palette.ember} fontSize={14} lineHeight={20} layout={{ flex: 1 }}>
                            {`Couldn't check LHDN (${lastError}). Tap to retry.`}
                          </AppText>
                        </TapBox>
                        {divider()}
                      </>
                    ) : null}
                    {pendingDiffs.length > 0 ? (
                      <>
                        <TapBox onPress={openSyncModal} layout={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8 }}>
                          <SilverIcon name="alert-circle-outline" size={18} color={palette.verdigrisLt} />
                          <AppText color={palette.ink} fontSize={14} lineHeight={20} layout={{ flex: 1 }}>
                            {`LHDN may have updated ${pendingDiffs.length} relief ${pendingDiffs.length === 1 ? 'category' : 'categories'}. Tap to review.`}
                          </AppText>
                          <SilverIcon name="chevron-forward" size={16} color={palette.gold} />
                        </TapBox>
                        {divider()}
                      </>
                    ) : null}
                    {unmatched.length > 0 ? (
                      <>
                        <TapBox onPress={openSyncModal} layout={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8 }}>
                          <SilverIcon name="help-circle-outline" size={18} color={palette.inkSoft} />
                          <AppText color={palette.ink} fontSize={14} lineHeight={20} layout={{ flex: 1 }}>
                            {`Couldn't verify ${unmatched.length} relief ${unmatched.length === 1 ? 'category' : 'categories'} on LHDN's page. Tap to review.`}
                          </AppText>
                          <SilverIcon name="chevron-forward" size={16} color={palette.inkSoft} />
                        </TapBox>
                        {divider()}
                      </>
                    ) : null}

                    <TapBox
                      onPress={() => void handleCheckLhdn()}
                      disabled={syncBusy != null}
                      layout={{ marginBottom: 8, marginTop: 4, minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8 }}
                    >
                      <SilverIcon name="cloud-download-outline" size={16} color={palette.gold} />
                      <AppText color={palette.inkSoft} fontSize={14} lineHeight={20} layout={{ flex: 1 }}>
                        {syncBusy === 'check'
                          ? 'Checking hasil.gov.my...'
                          : sync?.lastCheckedAt
                            ? `Last checked LHDN ${formatFriendlyDate(sync.lastCheckedAt)} · Check now`
                            : 'Check LHDN for relief updates'}
                      </AppText>
                    </TapBox>

                    {lhdnMessage ? (
                      <AppText color={lhdnMessage.kind === 'error' ? palette.ember : palette.inkSoft} fontSize={12} lineHeight={16} layout={{ marginBottom: 8 }}>
                        {lhdnMessage.text}
                      </AppText>
                    ) : null}
                  </View>
                </Plate>

                <AppText color={palette.inkBright} fontWeight="semibold" fontSize={17} lineHeight={24} layout={{ marginBottom: 4, marginTop: 28 }}>
                  Relief categories
                </AppText>
                <AppText color={palette.inkFaint} fontSize={12} lineHeight={16} layout={{ marginBottom: 12 }}>
                  Each bar is what you claimed. Teal is within that category&apos;s cap; gold is the amount over it. Tap one to edit its cap.
                </AppText>

                {items.length === 0 ? (
                  <EmptyState title="No relief categories" body={`Relief categories for YA${year} will appear here.`} />
                ) : (
                  <Plate>
                    {items.map((s, i) => (
                      <View key={s.categoryKey}>
                        <TapBox onPress={() => openEditCap(s.categoryKey, s.label, s.cap)} layout={{ paddingVertical: 4 }}>
                          <MeasureRow
                            label={s.label.length > 26 ? `${s.label.slice(0, 25).trimEnd()}…` : s.label}
                            status={`Cap ${formatRM(s.cap, { decimals: true, alwaysShow: true })}`}
                            value={s.claimed}
                            amount={formatRM(s.claimed, { decimals: true })}
                            distance={s.overCap ? `${formatRM(s.claimed - s.cap, { decimals: true })} over` : `${formatRM(s.remaining, { decimals: true })} left`}
                            tone={s.overCap ? 'gold' : 'ok'}
                            index={i}
                            max={Math.max(s.cap, s.claimed, 1) * 1.15}
                            nisab={s.cap}
                          />
                          {s.overCap ? (
                            <AppText color={palette.ember} fontWeight="semibold" fontSize={12} lineHeight={16} layout={{ paddingBottom: 4 }}>
                              Over cap
                            </AppText>
                          ) : null}
                        </TapBox>
                        {i < items.length - 1 ? divider() : null}
                      </View>
                    ))}
                  </Plate>
                )}
              </>
            )}
          </ScrollViewContent>
        </ScrollView>
      </ScreenFrame>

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
              <SilverButton label={savingCap ? 'Saving' : 'Save'} variant="primary" full loading={savingCap} disabled={savingCap} onPress={() => void handleSaveCap()} />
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
          <AppText color={palette.inkSoft} fontSize={14} lineHeight={20} layout={{ marginBottom: 16 }}>
            {`LHDN revises relief caps yearly. Adjust this if YA${year}'s published amount differs.`}
          </AppText>
          <View layout={{ marginBottom: 4 }}>
            <AppText {...fieldLabelText()}>Cap amount</AppText>
            <View layout={fieldBoxLayout()} style={fieldBoxStyle()}>
              <AppText color={palette.inkSoft} fontSize={16} lineHeight={22} layout={{ marginRight: 8 }}>
                RM
              </AppText>
              <MoneyInput placeholder="0.00" value={capInput} onChangeText={setCapInput} editable={!savingCap} layout={{ flex: 1 }} />
            </View>
            {capError ? (
              <AppText color={palette.ember} fontSize={12} lineHeight={16} layout={{ marginTop: 6 }}>
                {capError}
              </AppText>
            ) : (
              <AppText {...hintText()}>Tap a digit to enter the amount in sen steps.</AppText>
            )}
          </View>
        </Sheet>
      </SheetHost>

      <SheetHost visible={showSyncModal} onClose={() => setShowSyncModal(false)}>
        <Sheet
          title="LHDN relief check"
          subtitle={`Scraped from hasil.gov.my. Review each before applying. This changes YA${year}'s caps.`}
          onClose={() => setShowSyncModal(false)}
          footer={
            pendingDiffs.length > 0 ? (
              <View layout={{ gap: 12 }}>
                <SilverButton
                  label={syncBusy === 'apply' ? 'Applying' : `Apply (${selectedDiffs.size})`}
                  variant="primary"
                  full
                  loading={syncBusy === 'apply'}
                  disabled={syncBusy != null || selectedDiffs.size === 0}
                  onPress={() => void handleApplySelectedDiffs()}
                />
                <SilverButton label={syncBusy === 'dismiss' ? 'Dismissing' : 'Dismiss all'} variant="secondary" full loading={syncBusy === 'dismiss'} disabled={syncBusy != null} onPress={() => void handleDismissDiffs()} />
              </View>
            ) : (
              <SilverButton label="Close" variant="secondary" full onPress={() => setShowSyncModal(false)} />
            )
          }
        >
          <ScrollView showsVerticalScrollIndicator={false} layout={{ maxHeight: 320 }}>
            <ScrollViewContent>
              {pendingDiffs.length > 0 ? (
                <View layout={{ marginBottom: 16 }}>
                  {pendingDiffs.map((d) => {
                    const selected = selectedDiffs.has(d.category_key)
                    return (
                      <View key={d.category_key}>
                        <TapBox onPress={() => toggleDiffSelected(d.category_key)} layout={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 }}>
                          <SilverIcon name={selected ? 'checkbox' : 'square-outline'} size={20} color={selected ? palette.verdigrisLt : palette.inkSoft} />
                          <View layout={{ flex: 1 }}>
                            <AppText color={palette.ink} fontWeight="semibold" fontSize={14} lineHeight={20}>
                              {TAX_RELIEF_CATEGORY_LABELS[d.category_key]}
                            </AppText>
                            <AppText color={palette.inkSoft} fontSize={14} lineHeight={20} layout={{ marginTop: 2 }}>
                              {`${formatRM(d.current_cap, { decimals: true, alwaysShow: true })} → ${formatRM(d.scraped_amount, { decimals: true, alwaysShow: true })}`}
                            </AppText>
                          </View>
                        </TapBox>
                        {divider()}
                      </View>
                    )
                  })}
                </View>
              ) : null}

              {unmatched.length > 0 ? (
                <View>
                  <AppText color={palette.ink} fontWeight="semibold" fontSize={14} lineHeight={20} layout={{ marginBottom: 8 }}>
                    Couldn&apos;t verify on LHDN&apos;s page
                  </AppText>
                  <View layout={{ gap: 6 }}>
                    {unmatched.map((key) => (
                      <AppText key={key} color={palette.inkSoft} fontSize={14} lineHeight={20}>
                        {`• ${TAX_RELIEF_CATEGORY_LABELS[key]}`}
                      </AppText>
                    ))}
                  </View>
                  <AppText color={palette.inkSoft} fontSize={12} lineHeight={16} layout={{ marginTop: 8 }}>
                    LHDN&apos;s page wording may have changed for these. Caps above weren&apos;t touched.
                  </AppText>
                </View>
              ) : null}
            </ScrollViewContent>
          </ScrollView>
        </Sheet>
      </SheetHost>

      <ErrorModal visible={isVisible} error={error} onClose={hideError} />
    </>
  )
}
