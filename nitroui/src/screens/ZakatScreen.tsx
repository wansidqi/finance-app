import { useEffect, useState } from 'react'
import { ScrollView, ScrollViewContent, Text, View } from 'nitro-ui-renderer'
import { fontDisplay, fontSansSemiBold } from '../theme/fonts'
import { categoryColor, palette } from '../constants/palette'
import { MALAYSIA_STATE_LABELS, MALAYSIA_STATES, type NisabSource, type StateNisabRate } from '../interface/nisab-state'
import type { ZakatTrackerDto } from '../interface/zakat'
import { round2 } from '../local/money'
import { resolveNisab } from '../local/nisab-resolver'
import { getAllStateNisabRates } from '../local/nisab-state-sync-service'
import { getAllCategories, setHaulStart } from '../local/zakat-service'
import { haptic } from '../constants/motion'
import { ErrorModal } from '../components/modal/error-modal'
import { useErrorModal } from '../components/modal/useErrorModal'
import { Sheet } from '../components/silver/sheet'
import { SheetHost } from '../components/silver/sheet-host'
import { SilverButton } from '../components/silver/silver-button'
import { PayZakatSheet, todayIsoDate } from '../components/zakat/pay-zakat-sheet'

// Real Zakat screen (pilot): per-category due amounts + nisab banner.
// Rendering uses ScrollView + ScrollViewContent (not List) because this is
// a short page of fixed sections — at most four asset categories — which
// is exactly the ScrollView case in docs/components/scroll-view.md; List
// (recycled cells) is for long feeds such as Home's accounts.
// No navigation here: the parent (App.tsx) wires routes.
// The full per-state nisab list (mobile StateNisabListModal) renders as a
// section at the foot of the page from getAllStateNisabRates() — backend
// rates with the static snapshot filling any gaps; figures are public
// reference rates, so they stay visible regardless of hide-amounts.
// TODO: location detection; custom fonts also TODO (system font for now).

const CATEGORY_LABELS: Record<string, string> = {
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
function isoDatePart(iso: string | null): string | null {
  if (!iso) return null
  const part = iso.slice(0, 10)
  return /^\d{4}-\d{2}-\d{2}$/.test(part) ? part : iso
}

function isDue(c: ZakatTrackerDto): boolean {
  return c.haul_status === 'DUE' || c.haul_status === 'OVERDUE'
}

function statusLabel(c: ZakatTrackerDto): string {
  if (c.haul_status === 'OVERDUE') return 'Overdue'
  if (c.haul_status === 'DUE') return 'Due'
  if (c.nisab_reached === null || c.nisab == null) return 'Nisab unavailable'
  if (!c.nisab_reached) return 'Below nisab'
  return c.haul_start_date ? 'Haul in progress' : 'Haul not started'
}

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** "13 Dec 2026" from an ISO timestamp, falling back to the raw date part. */
function formatAsOf(asOf: string): string {
  const d = new Date(asOf)
  if (Number.isNaN(d.getTime())) return asOf.slice(0, 10)
  return `${d.getDate()} ${MONTHS_SHORT[d.getMonth()]} ${d.getFullYear()}`
}

/** Mobile StateNisabListModal rows, as a section of this screen's ScrollView. */
function nisabListSection(rates: StateNisabRate[]) {
  const rateByState = new Map(rates.map((r) => [r.state, r]))
  return (
    <View layout={{ marginTop: 16 }}>
      <Text color={palette.inkBright} font={fontSansSemiBold} fontSize={17} layout={{ marginBottom: 4 }} numberOfLines={1} iosRenderer="core-text">
        Nisab by state
      </Text>
      <Text color={palette.inkSoft} fontSize={12} layout={{ marginBottom: 12 }} numberOfLines={3}>
        Live rates scraped from each state&apos;s zakat authority, with a Gemini-estimated fallback where scraping isn&apos;t available
      </Text>
      {MALAYSIA_STATES.map((stateKey) => {
        const rate = rateByState.get(stateKey)
        return (
          <View
            key={stateKey}
            layout={{ padding: 12, marginBottom: 8 }}
            style={{ background: palette.plate, borderColor: palette.hairlineSoft, cornerRadius: 12 }}
          >
            <View layout={{ flexDirection: 'row', alignItems: 'flex-start' }}>
              <View layout={{ flex: 1 }}>
                <Text color={palette.inkBright} fontSize={15} fontWeight="semibold" numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
                  {MALAYSIA_STATE_LABELS[stateKey]}
                </Text>
                {rate?.zakatAgency ? (
                  <Text color={palette.inkSoft} fontSize={12} layout={{ marginTop: 2 }} numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
                    {rate.zakatAgency}
                  </Text>
                ) : null}
              </View>
              {rate ? (
                <View layout={{ alignItems: 'flex-end', marginLeft: 12 }}>
                  <Text color={palette.inkBright} fontSize={15} fontWeight="semibold" numberOfLines={1} iosRenderer="core-text">
                    {`RM${rate.nisabRM.toLocaleString('en-US')}`}
                  </Text>
                  <Text color={palette.inkSoft} fontSize={12} layout={{ marginTop: 2 }} numberOfLines={1} iosRenderer="core-text">
                    {rate.isScraped ? `Checked ${formatAsOf(rate.asOf)}` : `AI estimate · ${formatAsOf(rate.asOf)}`}
                  </Text>
                </View>
              ) : (
                <Text color={palette.inkSoft} fontSize={14} layout={{ marginLeft: 12 }} numberOfLines={1} iosRenderer="core-text">
                  Unavailable
                </Text>
              )}
            </View>
            {rate?.goldUrufWornGrams != null ? (
              <Text color={palette.inkSoft} fontSize={12} layout={{ marginTop: 8 }} numberOfLines={1} iosRenderer="core-text">
                {`Worn-jewelry (uruf) exemption: ${rate.goldUrufWornGrams}g`}
              </Text>
            ) : null}
            {!rate ? (
              <Text color={palette.inkSoft} fontSize={12} layout={{ marginTop: 8 }} numberOfLines={2}>
                Not available yet — falling back to PPZ-MAIWP&apos;s rate
              </Text>
            ) : !rate.isScraped ? (
              <Text color={palette.inkSoft} fontSize={12} layout={{ marginTop: 8 }} numberOfLines={3}>
                No live scrape for this state — figure is Google Gemini&apos;s web-search-grounded estimate, refreshed monthly
              </Text>
            ) : null}
          </View>
        )
      })}
    </View>
  )
}

function nisabSourceLabel(source: NisabSource | null): string {
  if (!source) return 'Nisab source unavailable'
  switch (source.kind) {
    case 'state':
      return `Nisab (${MALAYSIA_STATE_LABELS[source.state] ?? source.state})`
    case 'ai_fallback':
      return `Nisab (${MALAYSIA_STATE_LABELS[source.state] ?? source.state}, estimated)`
    case 'ppz_fallback':
      return 'Nisab (PPZ-MAIWP fallback)'
    case 'unavailable':
      return 'Nisab unavailable'
  }
}

type LoadState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | {
      status: 'ready'
      categories: ZakatTrackerDto[]
      totalDueLabel: string
      totalZakatableLabel: string
      anyNisabKnown: boolean
      nisabBannerLabel: string
      nisabRates: StateNisabRate[]
    }

export function ZakatScreen() {
  const [state, setState] = useState<LoadState>({ status: 'loading' })
  const [reloadKey, setReloadKey] = useState(0)
  const [payingCategory, setPayingCategory] = useState<ZakatTrackerDto | null>(null)
  const [haulConfirmCategory, setHaulConfirmCategory] = useState<ZakatTrackerDto | null>(null)
  const [haulBusy, setHaulBusy] = useState(false)
  const { error: errorModalError, isVisible: errorModalVisible, hideError, showError } = useErrorModal()

  const reload = () => setReloadKey((k) => k + 1)

  const handleStartHaul = async () => {
    if (!haulConfirmCategory) return
    setHaulBusy(true)
    try {
      // setHaulStart(category, isoDate) — service uppercases the category.
      await setHaulStart(haulConfirmCategory.category, todayIsoDate())
      haptic.success()
      setHaulConfirmCategory(null)
      reload()
    } catch (err) {
      setHaulConfirmCategory(null)
      showError({ message: err instanceof Error ? err.message : String(err) })
    } finally {
      setHaulBusy(false)
    }
  }

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        // getAllCategories() aggregates zakatable is_mine allocations per
        // category (value, zakat_due at 2.5% when nisab is reached, haul
        // status, next due date, per-category nisab + source). resolveNisab
        // supplies the banner figure without a network round-trip.
        const [categories, resolved, nisabRates] = await Promise.all([
          getAllCategories(),
          resolveNisab({ allowNetwork: false }),
          // All-states list for the section below; a failure there must not
          // blank the categories, so it degrades to an empty list.
          getAllStateNisabRates().catch((): StateNisabRate[] => []),
        ])
        if (cancelled) return
        // Due categories first (mirrors mobile), keeping service order otherwise.
        const ordered = [...categories].sort((a, b) => Number(isDue(b)) - Number(isDue(a)))
        // Header total counts only haul-complete categories (mobile
        // totalZakatDue); the zakatable-at-nisab total is shown as context.
        const totalDue = round2(ordered.filter(isDue).reduce((sum, c) => sum + c.zakat_due, 0))
        const totalZakatable = round2(
          ordered.filter((c) => c.nisab_reached === true).reduce((sum, c) => sum + c.zakat_due, 0),
        )
        const anyNisabKnown = ordered.some((c) => c.nisab != null && c.nisab > 0)
        const bannerNisab = resolved.nisabRM ?? ordered[0]?.nisab ?? null
        const bannerSource = resolved.source.kind !== 'unavailable' ? resolved.source : (ordered[0]?.nisab_source ?? resolved.source)
        const nisabBannerLabel =
          bannerNisab != null && bannerNisab > 0
            ? `${nisabSourceLabel(bannerSource)}: ${formatRM(bannerNisab)}`
            : nisabSourceLabel(bannerSource)
        setState({
          status: 'ready',
          categories: ordered,
          totalDueLabel: formatRM(totalDue),
          totalZakatableLabel: formatRM(totalZakatable),
          anyNisabKnown,
          nisabBannerLabel,
          nisabRates,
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
    // Re-runs after a payment/haul save; the previous ready state stays on
    // screen until the fresh fetch lands (no loading flash).
  }, [reloadKey])

  return (
    <View layout={{ flex: 1 }} style={{ background: palette.ground }}>
      <View layout={{ paddingHorizontal: 20, paddingTop: 16, paddingBottom: 8 }}>
        <Text color={palette.inkBright} font={fontDisplay} fontSize={26} numberOfLines={1} iosRenderer="core-text">
          Zakat
        </Text>
      </View>

      {state.status === 'loading' ? (
        <View layout={{ flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 24 }}>
          <Text color={palette.inkSoft} numberOfLines={1} iosRenderer="core-text">Loading zakat…</Text>
        </View>
      ) : state.status === 'error' ? (
        <View layout={{ flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 24 }}>
          <Text color={palette.ember} fontWeight="semibold" numberOfLines={1} iosRenderer="core-text">Couldn’t load zakat</Text>
          <Text color={palette.inkSoft} layout={{ marginTop: 8 }} numberOfLines={4}>{state.message}</Text>
        </View>
      ) : state.categories.length === 0 ? (
        <ScrollView layout={{ flex: 1 }}>
          <ScrollViewContent layout={{ padding: 20, paddingTop: 8 }}>
            <View
              layout={{ padding: 16, marginBottom: 8 }}
              style={{ background: palette.plate, borderColor: palette.hairlineSoft, cornerRadius: 12 }}
            >
              <Text color={palette.ink} fontWeight="semibold" numberOfLines={1} iosRenderer="core-text">No zakatable assets yet</Text>
              <Text color={palette.inkSoft} layout={{ marginTop: 8 }} numberOfLines={2}>Categories with zakatable holdings will appear here once you add accounts.</Text>
            </View>
            {nisabListSection(state.nisabRates)}
          </ScrollViewContent>
        </ScrollView>
      ) : (
        <ScrollView layout={{ flex: 1 }}>
          <ScrollViewContent layout={{ padding: 20, paddingTop: 8 }}>
            <View
              layout={{ padding: 16, marginBottom: 16 }}
              style={{ background: palette.plate, borderColor: palette.hairline, cornerRadius: 12 }}
            >
              <Text color={palette.inkSoft} fontSize={13} numberOfLines={1} iosRenderer="core-text">
                {'Total zakat due'}
              </Text>
              <Text color={palette.gold} font={fontDisplay} fontSize={28} layout={{ marginTop: 4 }} numberOfLines={1} iosRenderer="core-text">
                {state.totalDueLabel}
              </Text>
              <Text color={palette.inkSoft} fontSize={12} layout={{ marginTop: 6 }} numberOfLines={2}>
                {state.anyNisabKnown
                  ? `Calculated at 2.5% of eligible assets · ${state.totalZakatableLabel} zakatable at nisab`
                  : 'Nisab is unavailable right now.'}
              </Text>
              <Text color={palette.inkFaint} fontSize={12} layout={{ marginTop: 4 }} numberOfLines={2}>
                {state.nisabBannerLabel}
              </Text>
            </View>

            {state.categories.map((c) => {
              const label = CATEGORY_LABELS[c.category] ?? c.category
              const due = round2(c.zakat_due)
              const dueDate = isoDatePart(c.next_due_date)
              const subtitleParts = [statusLabel(c)]
              if (dueDate) subtitleParts.push(`Next due ${dueDate}`)
              const lastPaid = isoDatePart(c.last_paid_date)
              if (lastPaid) subtitleParts.push(`Last paid ${lastPaid}`)
              // Start-haul only makes sense before a haul exists: once
              // haul_start_date is set (PENDING, in progress), resetting it
              // to today would restart the year, so gate on it being unset.
              const canStartHaul = c.haul_status === 'PENDING' && !c.haul_start_date
              return (
                <View
                  key={c.category}
                  layout={{ padding: 12, marginBottom: 8 }}
                  style={{ background: palette.plate, borderColor: palette.hairlineSoft, cornerRadius: 12 }}
                >
                  <View layout={{ flexDirection: 'row', alignItems: 'center' }}>
                    <View layout={{ flex: 1 }}>
                      <Text color={palette.inkBright} fontSize={15} fontWeight="semibold" numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
                        {label}
                      </Text>
                      <Text color={categoryColor(c.category)} fontSize={12} layout={{ marginTop: 2 }} numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
                        {subtitleParts.join(' · ')}
                      </Text>
                    </View>
                    <View layout={{ alignItems: 'flex-end', marginLeft: 12 }}>
                      <Text
                        color={isDue(c) && due > 0 ? palette.gold : palette.inkBright}
                        fontSize={15}
                        fontWeight="semibold"
                        numberOfLines={1}
                        iosRenderer="core-text"
                      >
                        {due > 0 ? formatRM(due) : '—'}
                      </Text>
                      <Text color={palette.inkFaint} fontSize={11} layout={{ marginTop: 2 }} numberOfLines={1} iosRenderer="core-text">
                        {`Held ${formatRM(c.value)}`}
                      </Text>
                    </View>
                  </View>
                  {due > 0 || canStartHaul ? (
                    <View layout={{ marginTop: 10, gap: 8 }}>
                      {due > 0 ? (
                        <SilverButton label="Pay zakat" variant="primary" full onPress={() => setPayingCategory(c)} />
                      ) : null}
                      {canStartHaul ? (
                        <SilverButton label="Start haul" variant="secondary" full onPress={() => setHaulConfirmCategory(c)} />
                      ) : null}
                    </View>
                  ) : null}
                </View>
              )
            })}

            {nisabListSection(state.nisabRates)}
          </ScrollViewContent>
        </ScrollView>
      )}

      <PayZakatSheet
        visible={payingCategory != null}
        category={payingCategory}
        categoryLabel={payingCategory ? (CATEGORY_LABELS[payingCategory.category] ?? payingCategory.category) : ''}
        onClose={() => setPayingCategory(null)}
        onPaid={reload}
      />

      <SheetHost visible={haulConfirmCategory != null} onClose={() => setHaulConfirmCategory(null)}>
        <Sheet
          title="Start haul?"
          subtitle={
            haulConfirmCategory
              ? `Start the haul year for ${CATEGORY_LABELS[haulConfirmCategory.category] ?? haulConfirmCategory.category} today (${todayIsoDate()})? Zakat will be due one hijri year from this date.`
              : undefined
          }
          onClose={() => setHaulConfirmCategory(null)}
          footer={
            <View layout={{ gap: 12 }}>
              <SilverButton
                label={haulBusy ? 'Starting…' : 'Start haul'}
                variant="primary"
                full
                loading={haulBusy}
                disabled={haulBusy}
                onPress={handleStartHaul}
              />
              <SilverButton
                label="Cancel"
                variant="secondary"
                full
                disabled={haulBusy}
                onPress={() => setHaulConfirmCategory(null)}
              />
            </View>
          }
        >
          <Text color={palette.inkSoft} fontSize={14} lineHeight={20} numberOfLines={4}>
            The haul counts one full hijri year from when you first held nisab. You can correct the paid date later by recording a payment.
          </Text>
        </Sheet>
      </SheetHost>

      <ErrorModal visible={errorModalVisible} error={errorModalError} onClose={hideError} />
    </View>
  )
}
