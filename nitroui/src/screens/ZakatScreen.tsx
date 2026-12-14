import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  GestureRecognizerState,
  PanGestureRecognizer,
  ScrollView,
  ScrollViewContent,
  TapGestureRecognizer,
  View,
  type StyleProps,
  type ViewProps,
} from 'nitro-ui-renderer'
import { AppText } from '../components/silver/app-text'
import { HeroCard } from '../components/silver/hero-card'
import { IconButton } from '../components/silver/icon-button'
import { Plate } from '../components/silver/plate'
import { ScreenFrame } from '../components/silver/screen-frame'
import { Seal } from '../components/silver/seal'
import { SilverButton } from '../components/silver/silver-button'
import { SilverIcon } from '../components/silver/silver-icon'
import { VerdictFigure } from '../components/silver/verdict-figure'
import { EmptyState, ErrorState, LoadingRows } from '../components/silver/screen-state'
import { EditPaidDateModal } from '../components/zakat/edit-paid-date-modal'
import { MeasureRow } from '../components/zakat/measure-row'
import { NisabSourceBanner } from '../components/zakat/nisab-source-banner'
import { PayZakatSheet, todayIsoDate } from '../components/zakat/pay-zakat-sheet'
import { StateNisabListModal } from '../components/zakat/state-nisab-list-modal'
import { ErrorModal } from '../components/modal/error-modal'
import { useErrorModal } from '../components/modal/useErrorModal'
import { haptic } from '../constants/motion'
import { CONTENT_INSET, palette } from '../constants/palette'
import { formatFriendlyDate } from '../constants/format'
import { useDestinationNav } from '../hooks/use-destination-nav'
import { useFormatRM } from '../hooks/use-format-rm'
import type { DetectedLocation, StateNisabRate } from '../interface/nisab-state'
import type { ZakatTrackerDto } from '../interface/zakat'
import { getAllStateNisabRates } from '../local/nisab-state-sync-service'
import { detectAndStoreLocation, getStoredLocation } from '../local/state-location-service'
import { useGetZakatCategories, useSetHaulStart } from '../services/zakat'

// Pixel-exact port of mobile/components/zakat/index.tsx (+ nisab-source-
// banner, state-nisab-list-modal, edit-paid-date-modal): ScreenFrame with
// the eye toggle, HeroCard + VerdictFigure + due Seal, the nisab/haul
// pager plate (expandable rows, platform breakdown), total-zakatable
// plate, nisab-source banner, then the per-due-category pay buttons.
// Bars are the shared zakat MeasureRow (mobile silver/measure).
//
// Deliberate divergences from mobile (see also the haul-nisab-section
// component, which this screen does not use for the same reasons):
// - Hero total gates on ALL categories having a known nisab, not mobile's
//   ANY: mobile shows a computed total when only some nisab are known,
//   which silently undercounts. Partial knowledge reads "RM—".
// - A reached-but-not-due nisab bar uses tone "ok", not mobile's gold:
//   gold-for-reached conflates "at nisab" with "due"; the Seal is the
//   only due/overdue hallmark. Gold split only on due/overdue rows.
// - Pager dots are tappable 44px targets (mobile dots are inert) and
//   pages switch by tap/swipe instead of a paging horizontal ScrollView
//   (the renderer has no horizontal pager); resting geometry is mobile's.
// - "Pay zakat now" opens the confirm sheet instead of mobile's immediate
//   mutate on tap.
// - Errors get ErrorState with retry; mobile has no screen-level error
//   state beyond inline text.

const CATEGORY_LABELS: Record<string, string> = {
  CASH: 'Cash & Savings',
  GOLD: 'Gold',
  CRYPTO: 'Crypto',
  STOCK: 'Stock',
}

const HAUL_DAYS = 354

const PAGES = [
  {
    mode: 'nisab' as const,
    title: 'Against nisab',
    note: 'Teal is up to nisab; gold is the amount beyond it. The figure beside each bar is the distance from nisab.',
  },
  {
    mode: 'haul' as const,
    title: 'Haul progress',
    note: "Each bar is the days elapsed in that category's haul year, once nisab is reached.",
  },
]

const isDueCat = (c: ZakatTrackerDto) => c.haul_status === 'DUE' || c.haul_status === 'OVERDUE'

const haulDays = (c: ZakatTrackerDto): number | null => {
  if (!c.haul_start_date) return null
  const ms = Date.now() - new Date(c.haul_start_date).getTime()
  return Math.max(0, Math.floor(ms / 86400000))
}

const formatDay = (iso: string | null): string | null => (iso ? formatFriendlyDate(iso) : null)

/** Mobile Pressable row: a View carrying a tap recognizer (HomeScreen TapBox pattern). */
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
      haptic.select()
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

/** Horizontal swipe pager (HomeScreen PanBox pattern): left swipe = next page. */
function PanBox({
  onNext,
  onPrev,
  layout,
  children,
}: {
  onNext: () => void
  onPrev: () => void
  layout?: ViewProps['layout']
  children?: ReactNode
}) {
  const latest = useRef({ onNext, onPrev })
  latest.current = { onNext, onPrev }
  const pan = useMemo(() => {
    const recognizer = new PanGestureRecognizer()
    recognizer.gestureRecognizerShouldBegin = (r, view) => {
      const { x, y } = r.translation(view)
      return Math.abs(x) > Math.abs(y) && Math.abs(x) > 8
    }
    recognizer.onPan = (r, view) => {
      if (r.state !== GestureRecognizerState.Ended) return
      const { x } = r.translation(view)
      if (x < -40) latest.current.onNext()
      else if (x > 40) latest.current.onPrev()
    }
    return recognizer
  }, [])
  return (
    <View layout={layout} gestureRecognizers={[pan]}>
      {children}
    </View>
  )
}

function DetailRow({
  label,
  value,
  strong,
  onEdit,
}: {
  label: string
  value: string
  strong?: boolean
  onEdit?: () => void
}) {
  return (
    <View layout={{ flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, paddingVertical: 6 }}>
      <AppText color={palette.inkSoft} fontSize={14} lineHeight={20}>
        {label}
      </AppText>
      <View layout={{ flex: 1, flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'flex-end', gap: 8 }}>
        <AppText color={palette.ink} fontWeight={strong ? 'bold' : 'semibold'} fontSize={14} lineHeight={20} textAlign="end" layout={{ flex: 1 }}>
          {value}
        </AppText>
        {onEdit ? (
          <TapBox
            onPress={onEdit}
            layout={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', marginTop: -12, marginBottom: -12, marginRight: -12 }}
          >
            <SilverIcon name="pencil" size={16} color={palette.gold} />
          </TapBox>
        ) : null}
      </View>
    </View>
  )
}

export function ZakatScreen() {
  const nav = useDestinationNav()
  const { formatRM, hideAmounts, setHideAmounts } = useFormatRM()
  const categoriesQuery = useGetZakatCategories()
  const { mutateAsync: setHaulStart } = useSetHaulStart()
  // Location/nisab rates stay direct loads (with their soft-failure
  // catches), combined with the categories query below for the
  // loading/error gate.
  const [detectedLocation, setDetectedLocation] = useState<DetectedLocation | null>(null)
  const [nisabRates, setNisabRates] = useState<StateNisabRate[]>([])
  const [auxLoading, setAuxLoading] = useState(true)
  const [auxReloadKey, setAuxReloadKey] = useState(0)
  const [page, setPage] = useState(0)
  const [expandedCategory, setExpandedCategory] = useState<string | null>(null)
  const [editingHaul, setEditingHaul] = useState<ZakatTrackerDto | null>(null)
  const [haulSaving, setHaulSaving] = useState(false)
  const [payingCategory, setPayingCategory] = useState<ZakatTrackerDto | null>(null)
  const [paidNote, setPaidNote] = useState<string | null>(null)
  const [showStateList, setShowStateList] = useState(false)
  const [detecting, setDetecting] = useState(false)
  const { error: errorModalError, isVisible: errorModalVisible, hideError, showError } = useErrorModal()

  const reload = () => {
    void categoriesQuery.refetch()
    setAuxReloadKey((k) => k + 1)
  }

  const handleDetect = async () => {
    if (detecting) return
    setDetecting(true)
    try {
      const location = await detectAndStoreLocation()
      setDetectedLocation(location)
      reload()
    } catch {
      // detectAndStoreLocation records its own failure in the stored
      // location; the banner re-renders from it after reload.
      reload()
    } finally {
      setDetecting(false)
    }
  }

  const handleSaveHaulStart = async (isoDate: string) => {
    if (!editingHaul || haulSaving) return
    setHaulSaving(true)
    try {
      await setHaulStart({ category: editingHaul.category, isoDate })
      haptic.success()
      setEditingHaul(null)
    } catch (err) {
      haptic.error()
      showError({ message: err instanceof Error ? err.message : String(err) })
    } finally {
      setHaulSaving(false)
    }
  }

  const handlePaid = () => {
    if (payingCategory) {
      const label = CATEGORY_LABELS[payingCategory.category] ?? payingCategory.category
      setPaidNote(`${label} zakat marked as paid on ${formatFriendlyDate(todayIsoDate())}.`)
    }
    reload()
  }

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const [location, rates] = await Promise.all([
        getStoredLocation().catch((): DetectedLocation | null => null),
        getAllStateNisabRates().catch((): StateNisabRate[] => []),
      ])
      if (cancelled) return
      setDetectedLocation(location)
      setNisabRates(rates)
      setAuxLoading(false)
    })()
    return () => {
      cancelled = true
    }
  }, [auxReloadKey])

  const categories = categoriesQuery.data ?? []
  const loadError = categoriesQuery.isError
    ? categoriesQuery.error instanceof Error
      ? categoriesQuery.error.message
      : String(categoriesQuery.error)
    : null
  const loading = !loadError && (categoriesQuery.isLoading || auxLoading)
  const ordered = useMemo(
    () => [...categories].sort((a, b) => Number(isDueCat(b)) - Number(isDueCat(a))),
    [categories],
  )
  const dueCats = categories.filter(isDueCat)
  const totalDue = dueCats.reduce((sum, c) => sum + c.zakat_due, 0)
  const totalZakatable = categories.reduce((sum, c) => (c.nisab_reached ? sum + c.zakat_due : sum), 0)
  // Correct gating (mobile defect: ANY known nisab shows a computed
  // total): the hero figure only computes when every category's nisab
  // is known; otherwise it reads "RM—".
  const allNisabKnown = categories.length > 0 && categories.every((c) => c.nisab != null && c.nisab > 0)
  const sealDate = formatDay(
    dueCats
      .map((c) => c.next_due_date)
      .filter((d): d is string => !!d)
      .sort()[0] ?? null,
  )
  const sealLabel = dueCats.some((c) => c.haul_status === 'OVERDUE') ? 'Overdue' : `Due${sealDate ? ` ${sealDate}` : ''}`
  const nisabMax = Math.max(...categories.map((c) => Math.max(c.value, c.nisab ?? 0)), 1) * 1.15

  const nisabStatusOf = (c: ZakatTrackerDto) => {
    if (c.nisab == null || c.nisab <= 0 || c.nisab_reached === null) return 'Nisab unavailable'
    return c.nisab_reached ? 'Nisab reached' : 'Nisab not reached'
  }
  const nisabDistanceOf = (c: ZakatTrackerDto) => {
    if (c.nisab == null || c.nisab <= 0) return null
    // Sign-less while hidden (mobile prefixes the mask: "+RM****").
    if (hideAmounts) return formatRM(0, { decimals: true })
    const diff = c.value - c.nisab
    return `${diff >= 0 ? '+' : '-'}${formatRM(Math.abs(diff), { decimals: true })}`
  }
  const haulStatusOf = (c: ZakatTrackerDto) => {
    if (isDueCat(c)) return c.haul_status === 'OVERDUE' ? 'Overdue' : 'Haul complete'
    return c.haul_start_date ? 'In progress' : 'Not started'
  }
  const distanceOf = (c: ZakatTrackerDto, days: number | null) => {
    if (isDueCat(c)) {
      const d = formatDay(c.next_due_date)
      return d ? `Due ${d}` : null
    }
    return days != null ? `Day ${Math.min(days, HAUL_DAYS)} of ${HAUL_DAYS}` : null
  }
  const formatNisab = (nisab: number | null) => (nisab != null ? formatRM(nisab, { alwaysShow: true }) : '—')

  const renderRow = (c: ZakatTrackerDto, i: number) => {
    const expanded = expandedCategory === c.category
    const label = CATEGORY_LABELS[c.category] ?? c.category
    const breakdown = c.platform_breakdown ?? []
    const platformMax = Math.max(...breakdown.map((p) => p.value), 1)
    const days = haulDays(c)
    const mode = PAGES[page].mode
    return (
      <View key={c.category}>
        <TapBox onPress={() => setExpandedCategory(expanded ? null : c.category)}>
          {mode === 'nisab' ? (
            <MeasureRow
              label={label}
              status={nisabStatusOf(c)}
              value={c.value}
              amount={formatRM(c.value, { decimals: true })}
              distance={nisabDistanceOf(c)}
              tone={c.nisab_reached ? (isDueCat(c) ? 'gold' : 'ok') : 'plain'}
              index={i}
              max={nisabMax}
              nisab={c.nisab != null && c.nisab > 0 ? c.nisab : null}
            />
          ) : (
            <MeasureRow
              label={label}
              status={c.nisab_reached === null ? 'Nisab unavailable' : c.nisab_reached ? haulStatusOf(c) : 'Nisab not reached'}
              value={c.nisab_reached ? (isDueCat(c) ? HAUL_DAYS : (days ?? 0)) : 0}
              amount={formatRM(c.value, { decimals: true })}
              distance={c.nisab_reached ? distanceOf(c, days) : null}
              tone="ok"
              index={i}
              max={HAUL_DAYS}
            />
          )}
        </TapBox>
        {expanded ? (
          <View
            layout={{ marginBottom: 12, marginTop: 4, paddingHorizontal: 14, paddingVertical: 12 }}
            style={{ background: 'rgba(6,26,30,0.5)', cornerRadius: 16 }}
          >
            <DetailRow label="Zakat payable" value={formatRM(c.zakat_due)} strong />
            <DetailRow label="Nisab" value={formatNisab(c.nisab)} />
            <DetailRow label="Nisab reached" value={c.nisab_reached === null ? 'Unknown' : c.nisab_reached ? 'Yes' : 'No'} />
            <DetailRow
              label="Haul start"
              value={c.haul_start_date ? (formatDay(c.haul_start_date) ?? '—') : 'Not started'}
              onEdit={c.nisab_reached ? () => setEditingHaul(c) : undefined}
            />
            <DetailRow label="Due date" value={c.next_due_date ? (formatDay(c.next_due_date) ?? '—') : 'Awaiting nisab'} />
            <DetailRow label="Due date (Hijri)" value={c.next_due_date_hijri ?? '—'} />
            {breakdown.length > 0 ? (
              <View layout={{ marginTop: 8, paddingTop: 8 }}>
                <View layout={{ height: 1, width: '100%', marginBottom: 8 }} style={{ background: palette.hairlineSoft }} />
                <AppText color={palette.inkSoft} fontWeight="medium" fontSize={12} lineHeight={16} layout={{ marginBottom: 4 }}>
                  By platform
                </AppText>
                {breakdown.map((p) => (
                  <View key={p.platform} layout={{ paddingVertical: 6 }}>
                    <View layout={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' }}>
                      <AppText color={palette.inkSoft} fontSize={12} lineHeight={16} numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text" layout={{ flex: 1, flexShrink: 1, minWidth: 0 }}>
                        {p.platform}
                      </AppText>
                      <AppText color={palette.ink} fontWeight="medium" fontSize={12} lineHeight={16} numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text" layout={{ flexShrink: 1 }}>
                        {formatRM(p.value)}
                      </AppText>
                    </View>
                    <View layout={{ marginTop: 4, height: 4, width: '100%' }} style={{ background: palette.hairlineSoft, cornerRadius: 2 }}>
                      <View
                        layout={{ height: 4, width: `${Math.round(Math.max(2, Math.min(100, (p.value / platformMax) * 100)) * 100) / 100}%` }}
                        style={{ background: palette.verdigris, cornerRadius: 2 }}
                      />
                    </View>
                  </View>
                ))}
              </View>
            ) : null}
          </View>
        ) : null}
        {i < ordered.length - 1 ? <View layout={{ height: 1, width: '100%' }} style={{ background: palette.hairlineSoft }} /> : null}
      </View>
    )
  }

  return (
    <>
      <ScreenFrame
        title="Zakat Tracker"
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
            {loading ? (
              <LoadingRows count={4} />
            ) : loadError ? (
              <ErrorState message={`Couldn't load your zakat categories. ${loadError}`} onRetry={reload} />
            ) : categories.length === 0 ? (
              <EmptyState
                title="No zakatable assets yet"
                body="Categories with zakatable holdings will appear here once you add accounts."
                actionLabel="Nisab by state"
                onAction={() => setShowStateList(true)}
              />
            ) : (
              <>
                <HeroCard>
                  <AppText color={palette.ink} fontWeight="medium" fontSize={14} lineHeight={20}>
                    Total zakat due
                  </AppText>
                  {/* Stretch + clip so VerdictFigure always gets the full HeroCard content box its shrink estimate assumes. */}
                  <View layout={{ marginTop: 4, alignSelf: 'stretch', overflow: 'hidden' }}>
                    <VerdictFigure amount={allNisabKnown ? formatRM(totalDue, { decimals: true }) : 'RM—'} />
                  </View>
                  <View layout={{ marginTop: 12, gap: 12 }}>
                    {dueCats.length > 0 ? <Seal label={sealLabel} /> : null}
                    <AppText color={palette.ink} fontSize={14} lineHeight={20} numberOfLines={2}>
                      {allNisabKnown ? 'Calculated at 2.5% of eligible assets' : 'Nisab is unavailable for your state right now.'}
                    </AppText>
                  </View>
                </HeroCard>

                {paidNote ? (
                  <AppText color={palette.verdigrisLt} fontSize={14} lineHeight={20} layout={{ marginTop: 16 }}>
                    {paidNote}
                  </AppText>
                ) : null}

                <AppText color={palette.inkBright} fontWeight="semibold" fontSize={17} lineHeight={24} layout={{ marginBottom: 12, marginTop: 28 }}>
                  Nisab and haul
                </AppText>
                <Plate>
                  <View layout={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
                    <AppText color={palette.inkBright} fontWeight="semibold" fontSize={15} lineHeight={20} numberOfLines={1} iosRenderer="core-text">
                      {PAGES[page].title}
                    </AppText>
                    <View layout={{ flexDirection: 'row', alignItems: 'center' }}>
                      {PAGES.map((pg, k) => (
                        <TapBox key={pg.title} onPress={() => setPage(k)} layout={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
                          <View
                            layout={{ height: 6, width: k === page ? 18 : 6 }}
                            style={{ background: k === page ? palette.gold : palette.hairline, cornerRadius: 3 }}
                          />
                        </TapBox>
                      ))}
                    </View>
                  </View>
                  <PanBox onNext={() => setPage((p) => Math.min(p + 1, PAGES.length - 1))} onPrev={() => setPage((p) => Math.max(p - 1, 0))}>
                    {ordered.map((c, i) => renderRow(c, i))}
                  </PanBox>
                  <AppText color={palette.inkFaint} fontSize={12} lineHeight={16} layout={{ marginTop: 8 }}>
                    {PAGES[page].note}
                  </AppText>
                </Plate>

                <Plate layout={{ marginTop: 12 }}>
                  <View layout={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                    <View layout={{ flex: 1 }}>
                      <AppText color={palette.inkBright} fontWeight="semibold" fontSize={16} lineHeight={24}>
                        Total zakatable
                      </AppText>
                      <AppText color={palette.inkSoft} fontSize={12} lineHeight={16} layout={{ marginTop: 2 }}>
                        Categories at nisab, even before their haul year is complete
                      </AppText>
                    </View>
                    <AppText color={palette.inkBright} fontWeight="semibold" fontSize={16} lineHeight={24} numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text" layout={{ flexShrink: 1 }}>
                      {formatRM(totalZakatable, { decimals: true })}
                    </AppText>
                  </View>
                </Plate>

                <View layout={{ marginTop: 16 }}>
                  <NisabSourceBanner
                    source={categories[0]?.nisab_source}
                    detectedLocation={detectedLocation}
                    onDetect={handleDetect}
                    isDetecting={detecting}
                    onShowStateList={() => setShowStateList(true)}
                  />
                </View>

                {dueCats.length > 0 ? (
                  <View layout={{ marginTop: 16, gap: 12 }}>
                    {dueCats.map((c, i) => (
                      <SilverButton
                        key={`pay-${c.category}`}
                        label={dueCats.length > 1 ? `Pay ${CATEGORY_LABELS[c.category] ?? c.category} zakat now` : 'Pay zakat now'}
                        variant={i === 0 ? 'primary' : 'secondary'}
                        full
                        onPress={() => setPayingCategory(c)}
                      />
                    ))}
                  </View>
                ) : null}
              </>
            )}
          </ScrollViewContent>
        </ScrollView>
      </ScreenFrame>

      <PayZakatSheet
        visible={payingCategory != null}
        category={payingCategory}
        categoryLabel={payingCategory ? (CATEGORY_LABELS[payingCategory.category] ?? payingCategory.category) : ''}
        onClose={() => setPayingCategory(null)}
        onPaid={handlePaid}
      />

      <StateNisabListModal
        visible={showStateList}
        onClose={() => setShowStateList(false)}
        rates={nisabRates}
        isLoading={auxLoading}
      />

      <EditPaidDateModal
        visible={editingHaul != null}
        category={editingHaul ? (CATEGORY_LABELS[editingHaul.category] ?? editingHaul.category) : ''}
        initialDate={editingHaul?.haul_start_date ?? null}
        titleSuffix="haul start"
        subtitle="When did you first hold nisab? The haul year and due date are counted from this date. Paying zakat starts a new haul from the payment date."
        onCancel={() => setEditingHaul(null)}
        onConfirm={handleSaveHaulStart}
        isLoading={haulSaving}
      />

      <ErrorModal visible={errorModalVisible} error={errorModalError} onClose={hideError} />
    </>
  )
}
