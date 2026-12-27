import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  GestureRecognizerState,
  List,
  ListDataSource,
  PanGestureRecognizer,
  ScrollView,
  ScrollViewContent,
  TapGestureRecognizer,
  View,
  useRootContext,
  type ListRenderers,
  type StyleProps,
  type ViewProps,
  type ViewRef,
} from 'nitro-ui-renderer'
import { SvgXml } from 'nitro-ui-svg'
import { useMotionValue, useMotionValueEvent } from 'nitro-motion/react'
import { interpolate, clamp, type MotionValue } from 'nitro-motion'
import { AppText } from '../components/silver/app-text'
import { AssetSheet } from '../components/asset/asset-sheet'
import { AllocationSheet, MoveMoneySheet, canMoveMoney } from '../components/asset/allocation-sheet'
import { TransactionSheet } from '../components/transactions/transaction-sheet'
import { categoryLabel, TRANSACTION_TYPE_LABELS } from '../components/transactions/category'
import { AmountField } from '../components/silver/amount-field'
import { ErrorModal } from '../components/modal/error-modal'
import { useErrorModal } from '../components/modal/useErrorModal'
import { IconButton } from '../components/silver/icon-button'
import { PageAddButton } from '../components/silver/page-add'
import { Plate } from '../components/silver/plate'
import { PullRefreshScroll } from '../components/silver/pull-refresh'
import { ScreenFrame, DOCK_CLEARANCE } from '../components/silver/screen-frame'
import { Sheet } from '../components/silver/sheet'
import { SheetHost } from '../components/silver/sheet-host'
import { SilverButton } from '../components/silver/silver-button'
import { SilverIcon } from '../components/silver/silver-icon'
import { VerdictFigure } from '../components/silver/verdict-figure'
import { ErrorState, LoadingRows } from '../components/silver/screen-state'
import { SkeletonLine } from '../components/silver/skeleton'
import { categoryColor, CONTENT_INSET, palette } from '../constants/palette'
import { mix } from '../constants/color-utils'
import { duration, easeOut, haptic } from '../constants/motion'
import { navigateToAssetDetail, useDestinationNav } from '../hooks/use-destination-nav'
import { useFormatRM } from '../hooks/use-format-rm'
import type { AssetAllocation, AssetCategory, AssetInterface } from '../interface/asset'
import { INFLOW_TRANSACTION_TYPES, type TransactionInterface } from '../interface/transaction'
import type { LinkableAccount } from '../local/capture-account-service'
import {
  FREQUENCY_WORDS,
  formatDue,
  missedCount,
  type Repeat,
} from '../local/recurring-service'
import { round2 } from '../local/money'
import { useQueryClient } from '@tanstack/react-query'
import {
  useGetAllAllocations,
  useGetAssets,
  useReorderAssets,
  useSetAccountTotal,
} from '../services/asset'
import { useGetLiabilities } from '../services/liability'
import { useRecentTransactionsForAsset } from '../services/transaction'
import { useLinkableAccounts } from '../services/transaction-capture'
import { useDueRepeats, useRecordRepeat, useSkipRepeat } from '../services/recurring'

// Pixel-exact port of mobile/components/asset/index.tsx (+ account-carousel.tsx,
// account-list.tsx, account-activity.tsx, repeats.tsx DueRepeats, edit-amount.tsx,
// reorder-accounts-sheet.tsx, set-total-sheet.tsx) onto nitro primitives.
// Data layer is mobile's too: the ported react-query hooks (services/asset,
// services/liability, services/transaction, services/transaction-capture,
// services/recurring) replace the old one-shot Promise.allSettled load, so a
// sign-in's queryClient.resetQueries in App.tsx drops the signed-out empty
// mirror results and refetches — first paint is the loading state, not an
// empty Home. Each hook degrades to [] on failure like mobile's independent
// queries; only the assets read gates the error state.
// Committed nitro behaviours kept: net worth = zakatable-only leg minus ACTIVE
// liabilities (with the sum(asset.price) fallback if the allocations read
// fails), hide-amounts labels are sign-less RM**** masks precomputed here in
// the component (useFormatRM semantics) rather than in renderers.
// Renderer adaptations: no paging ScrollView/onLayout in nitro-ui-renderer,
// so mobile's scroll-driven carousel is rebuilt on nitro-motion: a shared
// page-offset MotionValue per pager, PanGestureRecognizer drag tracking
// (continuous, finger-following), and easeOut settle animations on release
// (mobile's momentum paging). StackedCard transforms mirror mobile's
// pos/depth/away math exactly, including the intro spread; brushed-metal
// grain lines are omitted (gradient + sheen + highlight retained). Hero/
// carousel dots get 44px tap targets (mobile hero dots are non-interactive
// — deliberate fix, see the dots below). Reduced-motion gating has no
// nitro-ui-renderer hook, so intro/settle animations always run (mobile
// gates them on useReducedMotion — known divergence).

const ON_METAL = '#FFFFFF'
const ON_METAL_SOFT = 'rgba(255,255,255,0.72)'
const CARD_H = 196
const STEP = 14
const SHADOW_PAD = 12
const EDIT_SIZE = 36
const EDIT_INSET = 18
const EDIT_CY = 86 // card-top to the amount figure's centre (16 pad + 44 header + 8 margin + 18 half figure)
const HERO_PAGES = ['Net worth', 'Total assets', 'Distribution'] as const
const HERO_BODY_H = 164 // tallest hero page (distribution), as mobile's skeleton measures
const CATEGORY_DIST_ORDER: AssetCategory[] = ['CASH', 'GOLD', 'CRYPTO', 'STOCK']
const CATEGORY_DIST_META: Record<AssetCategory, { label: string; color: string }> = {
  CASH: { label: 'Cash & Savings', color: categoryColor('CASH') },
  GOLD: { label: 'Gold', color: categoryColor('GOLD') },
  CRYPTO: { label: 'Crypto', color: categoryColor('CRYPTO') },
  STOCK: { label: 'Stocks', color: categoryColor('STOCK') },
}
const CATEGORY_SHORT_LABEL: Record<AssetCategory, string> = {
  CASH: 'Cash',
  GOLD: 'Gold',
  CRYPTO: 'Crypto',
  STOCK: 'Stocks',
}
const MASKED = 'RM****'

/** Root-view width in points (nitro-ui-renderer has no useWindowDimensions; sheet.tsx pattern). */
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
  /** Fire the selection haptic on tap (mobile rows/buttons do). */
  hapticSelect?: boolean
  children?: ReactNode
}

/** Mobile Pressable/TouchableOpacity row or button: a View carrying a tap recognizer. */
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
    <View
      isUserInteractionEnabled={!disabled}
      layout={layout}
      style={style}
      gestureRecognizers={[tap]}
    >
      {children}
    </View>
  )
}

/**
 * One card in the account stack, transform-driven by the shared page offset
 * exactly like mobile's StackedCard (account-carousel.tsx): pos = offset/pageW - i;
 * translateX = depth*STEP − away*pageW, scaleY shrinks with depth, opacity
 * fades past depth 2, scrim darkens 0.22/depth. On mount, cards behind the
 * front start spread down (intro 0→1, mobile's focal easeOut) and settle up.
 */
function StackedCard({
  i,
  pageW,
  cardW,
  scrollX,
  intro,
  interactive,
  frontOverlay,
  children,
}: {
  i: number
  pageW: number
  cardW: number
  scrollX: MotionValue<number>
  intro: MotionValue<number>
  interactive: boolean
  frontOverlay?: ReactNode
  children: ReactNode
}) {
  // Imperative native transforms (sheet-host drag pattern): MotionView
  // motionStyle bindings did not track the offset reliably during drags
  // (cards vanished mid-swipe), while direct setTranslation/setScale on
  // the view ref — updated from the offset MotionValue — follow the
  // finger exactly like mobile's Reanimated styles.
  const ref = useRef<ViewRef>(null)
  const scrimRef = useRef<ViewRef>(null)
  const update = () => {
    const v = ref.current
    if (!v) return
    const pos = scrollX.get() / pageW - i
    const depth = Math.max(-pos, 0)
    const away = clamp(pos, 0, 1)
    const idx = Math.round(scrollX.get() / pageW)
    const ty = (1 - intro.get()) * Math.max(i - idx, 0) * (CARD_H + 14) * 0.5
    v.setTranslation(depth * STEP - away * pageW, ty, 0)
    v.setScale(1, 1 - Math.min(depth, 3) * 0.08, 1)
    v.opacity = interpolate(depth, [0, 2, 3], [1, 1, 0], { extrapolate: 'clamp' })
    if (scrimRef.current) scrimRef.current.opacity = Math.min(depth, 3) * 0.22
  }
  useMotionValueEvent(scrollX, 'change', update)
  useMotionValueEvent(intro, 'change', update)
  useEffect(update, [i, pageW, cardW, scrollX, intro])
  return (
    <View
      ref={ref}
      isUserInteractionEnabled={interactive}
      layout={{ position: 'absolute', top: 0, left: 0, width: cardW, height: CARD_H }}
    >
      {children}
      <View
        ref={scrimRef}
        isUserInteractionEnabled={false}
        layout={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}
        style={{ background: '#000000', cornerRadius: 20, opacity: 0 }}
      />
      {frontOverlay}
    </View>
  )
}

const ACTIVITY_ROW_H = 62
const ACTIVITY_VIEWPORT_H = 310

type ActivityCells = { txn: ActivityRowDisplay & { isLast: boolean } }

/**
 * Mobile AccountActivity scroll box inside its plate (5 rows visible,
 * scroll inside the plate, up to 50 rows loaded), rebuilt on the native
 * List: nested ScrollViews collapse/dead-lock against Home's outer
 * ScrollView in this renderer, while List in an explicit-height container
 * is the renderer's primary scroller. Remounted per account (keyed by
 * assetId at the call site) like mobile.
 */
function ActivityScroll({ rows, onOpen }: { rows: ActivityRowDisplay[]; onOpen: (txn: TransactionInterface) => void }) {
  const onOpenRef = useRef(onOpen)
  onOpenRef.current = onOpen
  const [dataSource] = useState(
    () =>
      new ListDataSource<ActivityCells>({
        isContentEqualByType: {
          txn: (a, b) =>
            a.data.id === b.data.id &&
            a.data.label === b.data.label &&
            a.data.subtitle === b.data.subtitle &&
            a.data.amountLabel === b.data.amountLabel &&
            a.data.isLast === b.data.isLast,
        },
      }),
  )
  const renderers = useMemo<ListRenderers<ActivityCells>>(
    () => ({
      txn: ({ item }) => {
        const row = item.data
        return (
          <View>
            <TapBox
              onPress={() => onOpenRef.current(row.txn)}
              layout={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 10, minHeight: ACTIVITY_ROW_H }}
            >
              <View layout={{ flex: 1, paddingRight: 16 }}>
                <AppText fontWeight="semibold" fontSize={15} lineHeight={20} color={palette.ink} numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
                  {row.label}
                </AppText>
                <AppText fontSize={13} lineHeight={20} color={palette.inkSoft} layout={{ marginTop: 2 }} numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
                  {row.subtitle}
                </AppText>
              </View>
              <AppText
                fontWeight="semibold"
                fontSize={15}
                lineHeight={20}
                color={row.direction === 1 ? palette.verdigrisLt : palette.ink}
                numberOfLines={1}
                iosRenderer="core-text"
              >
                {row.amountLabel}
              </AppText>
            </TapBox>
            {!row.isLast ? <View layout={{ height: 1 }} style={{ background: palette.hairlineSoft }} /> : null}
          </View>
        )
      },
    }),
    [],
  )

  useEffect(() => {
    dataSource.replaceData(
      rows.map((row, i) => ({
        type: 'txn' as const,
        key: String(row.id),
        data: { ...row, isLast: i === rows.length - 1 },
        height: ACTIVITY_ROW_H,
      })),
    )
  }, [dataSource, rows])

  const contentH = rows.length * ACTIVITY_ROW_H
  const viewportH = Math.min(ACTIVITY_VIEWPORT_H, contentH)
  const thumbH = contentH > viewportH ? Math.max(24, (viewportH * viewportH) / contentH) : 0
  const thumbRef = useRef<ViewRef>(null)

  return (
    <View layout={{ height: viewportH }}>
      <List
        layout={{ flex: 1 }}
        dataSource={dataSource}
        renderers={renderers}
        estimatedItemSize={ACTIVITY_ROW_H}
        contentPadding={{ right: rows.length > 5 ? 14 : 0 }}
        showsVerticalScrollIndicator={false}
        onScroll={(e) => {
          const max = contentH - viewportH
          const y = max > 0 ? (clamp(e.contentOffset.y, 0, max) / max) * (viewportH - thumbH) : 0
          thumbRef.current?.setTranslation(0, y, 0)
        }}
      />
      {thumbH > 0 ? (
        <View
          ref={thumbRef}
          isUserInteractionEnabled={false}
          layout={{ position: 'absolute', top: 0, right: 4, width: 3, height: thumbH }}
          style={{ background: palette.inkFaint, cornerRadius: 2, opacity: 0.55 }}
        />
      ) : null}
    </View>
  )
}

/** Cards deeper than this stay hidden while they are still piled up (mobile AccountList). */
const PILE_DEPTH = 2

/** One list card piling into place: starts pulled up onto the first card's place, nudged right like the stack (mobile ListCard). */
function ListCard({ i, progress, children }: { i: number; progress: MotionValue<number>; children: ReactNode }) {
  const depth = Math.min(i, PILE_DEPTH + 1)
  const ref = useRef<ViewRef>(null)
  const update = () => {
    const v = ref.current
    if (!v) return
    const p = progress.get()
    v.setTranslation((1 - p) * depth * STEP, -(1 - p) * i * (CARD_H + GAP), 0)
    v.opacity = interpolate(p, [0, 1], [i <= PILE_DEPTH ? 1 : 0, 1], { extrapolate: 'clamp' })
  }
  useMotionValueEvent(progress, 'change', update)
  useEffect(update, [i, progress, depth])
  return (
    <View ref={ref} layout={{ height: CARD_H }}>
      {children}
    </View>
  )
}

const GAP = 14

/** Mobile AccountList: same full cards as the stack, piled up on entry and sliding down into place (focal easeOut). */
function AccountListView({
  cards,
  pageW,
  onOpen,
  onEditAmount,
}: {
  cards: CardDisplay[]
  pageW: number
  onOpen: (assetId: number) => void
  onEditAmount: (card: CardDisplay) => void
}) {
  const progress = useMotionValue(0)
  useEffect(() => {
    void progress.animateTo(1, { durationMs: duration.focal, easing: easeOut }).finished
  }, [progress])
  // column-reverse + descending DOM: visual order stays ascending while
  // paint order puts the first card on top during the pile-up (mobile zIndex).
  return (
    <View layout={{ flexDirection: 'column-reverse', gap: GAP }}>
      {[...cards].reverse().map((card, revIdx) => {
        const i = cards.length - 1 - revIdx
        return (
          <ListCard key={card.assetId} i={i} progress={progress}>
            <View layout={{ width: pageW, height: CARD_H }}>
              <TapBox onPress={() => onOpen(card.assetId)} layout={{ width: pageW, height: CARD_H }}>
                <AccountCardFace card={card} width={pageW} />
              </TapBox>
              {!card.empty ? (
                <TapBox
                  onPress={() => {
                    haptic.select()
                    onEditAmount(card)
                  }}
                  layout={{
                    position: 'absolute',
                    width: 44,
                    height: 44,
                    top: EDIT_CY - 22,
                    left: pageW - (EDIT_INSET - 4) - 44,
                  }}
                />
              ) : null}
            </View>
          </ListCard>
        )
      })}
    </View>
  )
}

/** Mobile's bold square+pencil glyph (components/asset/edit-icon.tsx), via SvgXml (SilverIcon pattern). */
const EDIT_GLYPH_XML =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none">' +
  '<path d="M4.5 9v7a3.5 3.5 0 0 0 3.5 3.5h8a3.5 3.5 0 0 0 3.5-3.5" stroke="#000000" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>' +
  '<path d="M18.2 3.3a1.6 1.6 0 0 1 2.3 0l.2.2a1.6 1.6 0 0 1 0 2.3L11 15.5 7 17l1.5-4z" stroke="#000000" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>' +
  '</svg>'

function EditGlyph({ size = 20 }: { size?: number }) {
  return <SvgXml xml={EDIT_GLYPH_XML} tintColor={ON_METAL} layout={{ width: size, height: size }} />
}

/** Deterministic pseudo-random in [0,1) so the grain is stable between renders (mobile brushed-metal.tsx). */
function rand01(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453
  return x - Math.floor(x)
}

// Grain SVG markup cached per width+height so every card with the same
// dimensions shares one string instead of rebuilding ~65 lines per card.
const grainXmlCache = new Map<string, string>()

function buildGrainXml(width: number, height: number): string {
  const key = `${width}x${height}`
  const cached = grainXmlCache.get(key)
  if (cached !== undefined) return cached
  const lines: string[] = []
  for (let i = 0; i < Math.ceil(height / 3); i++) {
    const light = rand01(i + 1) > 0.45
    const alpha = 0.03 + rand01(i + 91) * 0.07
    const stroke = light ? `rgba(255,255,255,${alpha})` : `rgba(0,0,0,${alpha})`
    lines.push(`<line x1="0" x2="${width}" y1="${i * 3}" y2="${i * 3}" stroke="${stroke}" stroke-width="1"/>`)
  }
  const xml = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none">${lines.join('')}</svg>`
  grainXmlCache.set(key, xml)
  return xml
}

/** Mobile BrushedMetal face: diagonal tonal gradient, fine horizontal grain, sheen, top highlight, soft shadow. */
function MetalFace({
  width,
  height,
  scrim = 0,
  children,
}: {
  width: number
  height: number
  scrim?: number
  children?: ReactNode
}) {
  // One SVG overlay of 1px grain lines every 3px (mobile renders ~65 Views;
  // a single SvgXml rasterises the same texture in one layer).
  const grainXml = useMemo(() => buildGrainXml(width, height), [width, height])
  return (
    <View
      layout={{ width, height, borderWidth: 1, overflow: 'hidden' }}
      style={{
        cornerRadius: 20,
        background: {
          type: 'linear-gradient',
          colors: [mix(palette.verdigrisDeep, palette.ground, 0.25), palette.verdigrisDeep, palette.plate],
          start: { x: 0, y: 0 },
          end: { x: 1, y: 1 },
        },
        borderColor: 'rgba(255,255,255,0.12)',
        boxShadow: [{ offsetX: 0, offsetY: 8, blurRadius: 16, color: 'rgba(0,0,0,0.4)' }],
      }}
    >
      <SvgXml xml={grainXml} isUserInteractionEnabled={false} layout={{ position: 'absolute', top: 0, left: 0, width, height }} />
      <View
        isUserInteractionEnabled={false}
        layout={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}
        style={{
          background: {
            type: 'linear-gradient',
            colors: ['rgba(255,255,255,0)', 'rgba(255,255,255,0.16)', 'rgba(255,255,255,0)'],
            start: { x: 0, y: 0.3 },
            end: { x: 1, y: 0.7 },
          },
        }}
      />
      <View
        isUserInteractionEnabled={false}
        layout={{ position: 'absolute', top: 0, left: 0, right: 0, height: 1 }}
        style={{ background: 'rgba(255,255,255,0.35)' }}
      />
      {children}
      {scrim > 0 ? (
        <View
          isUserInteractionEnabled={false}
          layout={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}
          style={{ background: '#000000', cornerRadius: 20, opacity: scrim }}
        />
      ) : null}
    </View>
  )
}

type CardDisplay = {
  assetId: number
  name: string
  initials: string
  caption: string
  totalLabel: string
  zakatableLabel: string
  rightLabel: string
  rightValueLabel: string
  empty: boolean
  categories: { label: string; color: string }[]
}

/** Per-glyph advances (em) of bundled PlusJakartaSans Regular (AppText's regular face), for precise row fitting (distribution legend). */
const REGULAR_ADVANCE_EM: Record<string, number> = {
  A: 0.652, B: 0.693, C: 0.781, D: 0.742, E: 0.612, F: 0.581, G: 0.821, H: 0.736, I: 0.256, J: 0.383, K: 0.654, L: 0.531, M: 0.836, N: 0.736, O: 0.878, P: 0.643, Q: 0.878, R: 0.641, S: 0.646, T: 0.512, U: 0.7, V: 0.652, W: 0.984, X: 0.597, Y: 0.623, Z: 0.584,
  a: 0.572, b: 0.667, c: 0.6, d: 0.667, e: 0.615, f: 0.393, g: 0.662, h: 0.573, i: 0.229, j: 0.229, k: 0.548, l: 0.229, m: 0.908, n: 0.573, o: 0.655, p: 0.667, q: 0.667, r: 0.338, s: 0.509, t: 0.388, u: 0.573, v: 0.517, w: 0.797, x: 0.487, y: 0.536, z: 0.449,
  '0': 0.732, '1': 0.371, '2': 0.6, '3': 0.609, '4': 0.63, '5': 0.616, '6': 0.597, '7': 0.543, '8': 0.628, '9': 0.597,
  ' ': 0.17, '&': 0.734, ',': 0.27, '(': 0.295, ')': 0.295, '.': 0.286, '*': 0.479, '-': 0.498, '+': 0.606, '%': 0.974,
}

function estimateRegularWidth(text: string, fontSize: number): number {
  let w = 0
  for (const c of text) w += (REGULAR_ADVANCE_EM[c] ?? 0.55) * fontSize
  return w
}

/** Shrink-to-fit estimate for card amounts: mobile's plain figure never
 * shrinks, so absurd test amounts (RM10,000,000,000.00) overflowed the
 * card and collided with the edit pencil. Estimate with per-char advance
 * factors and scale the font down to the available width (floor clamped). */
function fitFontSize(text: string, baseSize: number, availWidth: number, floor: number): number {
  let em = 0
  for (const c of text) {
    em += /\d/.test(c) ? 0.6 : c === ',' || c === '.' ? 0.34 : c === '-' ? 0.45 : c === '*' ? 0.55 : 0.65
  }
  const est = em * baseSize
  if (availWidth <= 0 || est <= availWidth) return baseSize
  return Math.max(baseSize * (availWidth / est), floor)
}

function AccountCardFace({ card, width }: { card: CardDisplay; width: number }) {
  return (
    <MetalFace width={width} height={CARD_H}>
      <View
        layout={{
          height: CARD_H,
          paddingHorizontal: EDIT_INSET,
          paddingTop: 16,
          paddingBottom: 14,
          justifyContent: 'space-between',
        }}
      >
        <View layout={{ flexDirection: 'row', alignItems: 'center' }}>
          <View
            layout={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }}
            style={{ background: 'rgba(255,255,255,0.94)', cornerRadius: 12 }}
          >
            <AppText fontWeight="semibold" fontSize={15} color="#1a1a1a" numberOfLines={1} iosRenderer="core-text">
              {card.initials}
            </AppText>
          </View>
          <View layout={{ flex: 1, marginLeft: 12, paddingRight: 12 }}>
            <AppText fontWeight="semibold" fontSize={17} lineHeight={24} color={ON_METAL} numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
              {card.name}
            </AppText>
            {card.caption !== '' ? (
              <AppText fontSize={13} lineHeight={20} color={ON_METAL_SOFT} numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
                {card.caption}
              </AppText>
            ) : null}
          </View>
        </View>

        <View layout={{ marginVertical: 8 }}>
          <VerdictFigure amount={card.totalLabel} size={fitFontSize(card.totalLabel, 32, width - EDIT_INSET * 2 - (card.empty ? 0 : 52), 16)} color={ON_METAL} unitColor={ON_METAL_SOFT} />
          <View layout={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 16, marginTop: 6 }}>
            {card.empty ? (
              <AppText fontSize={12} lineHeight={16} color={ON_METAL_SOFT} numberOfLines={1} iosRenderer="core-text">
                {'No allocations yet'}
              </AppText>
            ) : (
              card.categories.map((c) => (
                <View key={c.label} layout={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                  <View
                    layout={{ width: 10, height: 10, borderWidth: 1 }}
                    style={{ background: c.color, borderColor: 'rgba(255,255,255,0.6)', cornerRadius: 5 }}
                  />
                  <AppText fontSize={12} lineHeight={16} color={ON_METAL_SOFT} numberOfLines={1} iosRenderer="core-text">
                    {c.label}
                  </AppText>
                </View>
              ))
            )}
          </View>
        </View>

        <View layout={{ flexDirection: 'row', paddingTop: 12 }}>
          <View layout={{ flex: 1 }}>
            <AppText fontSize={12} lineHeight={16} color={ON_METAL_SOFT} numberOfLines={1} iosRenderer="core-text">
              Zakatable
            </AppText>
            <AppText fontWeight="semibold" fontSize={fitFontSize(card.zakatableLabel, 15, (width - EDIT_INSET * 2 - 16) / 2, 10)} lineHeight={20} color={ON_METAL} layout={{ marginTop: 2 }} numberOfLines={1} iosRenderer="core-text">
              {card.zakatableLabel}
            </AppText>
          </View>
          <View layout={{ width: 1, marginVertical: 2 }} style={{ background: 'rgba(255,255,255,0.28)' }} />
          <View layout={{ flex: 1, paddingLeft: 16 }}>
            <AppText fontSize={12} lineHeight={16} color={ON_METAL_SOFT} numberOfLines={1} iosRenderer="core-text">
              {card.rightLabel}
            </AppText>
            <AppText fontWeight="semibold" fontSize={fitFontSize(card.rightValueLabel, 15, (width - EDIT_INSET * 2 - 16) / 2, 10)} lineHeight={20} color={ON_METAL} layout={{ marginTop: 2 }} numberOfLines={1} iosRenderer="core-text">
              {card.rightValueLabel}
            </AppText>
          </View>
        </View>

      </View>
      {!card.empty ? (
        <View
          isUserInteractionEnabled={false}
          layout={{
            position: 'absolute',
            width: EDIT_SIZE,
            height: EDIT_SIZE,
            top: EDIT_CY - EDIT_SIZE / 2,
            right: EDIT_INSET,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <EditGlyph size={20} />
        </View>
      ) : null}
    </MetalFace>
  )
}

type RawData = {
  assets: AssetInterface[]
  /** Null only when the allocations read failed (fallback leg, see header note). */
  allocations: (AssetAllocation & { account_name: string; account_platform: string | null })[] | null
  liabilities: { total_balance?: number | null }[]
  linkable: LinkableAccount[]
  due: Repeat[]
}

type LoadState = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; data: RawData }

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const shortDateCache = new Map<string, string | null>()

function shortDate(iso: string): string | null {
  const cached = shortDateCache.get(iso)
  if (cached !== undefined || shortDateCache.has(iso)) return cached ?? null
  const d = new Date(iso)
  const result = Number.isNaN(d.getTime()) ? null : `${d.getDate()} ${MONTHS[d.getMonth()]}`
  if (shortDateCache.size >= 500) shortDateCache.clear()
  shortDateCache.set(iso, result)
  return result
}

export function HomeScreen() {
  const { formatRM, hideAmounts, setHideAmounts } = useFormatRM()
  const nav = useDestinationNav()
  const winW = useWindowWidth()
  const queryClient = useQueryClient()
  const [heroPage, setHeroPage] = useState(0)
  const [frontIndex, setFrontIndex] = useState(0)
  const [dragIndex, setDragIndex] = useState<number | null>(null)
  const [accountView, setAccountView] = useState<'card' | 'list'>('card')
  const [showAssetSheet, setShowAssetSheet] = useState(false)
  const [reorderVisible, setReorderVisible] = useState(false)
  const [amountTarget, setAmountTarget] = useState<{ id: number; name: string } | null>(null)
  const [editingTxn, setEditingTxn] = useState<TransactionInterface | null>(null)
  const [editTxnVisible, setEditTxnVisible] = useState(false)
  const [dueBusyId, setDueBusyId] = useState<number | null>(null)

  // Mobile parity (components/asset/index.tsx + account-activity.tsx +
  // repeats.tsx): every read is a react-query hook, so a sign-in
  // (queryClient.resetQueries in App.tsx) drops the signed-out empty results
  // and refetches. Assets/allocations gate the skeleton; the rest degrade to
  // [] exactly like mobile's independent queries.
  const assetsQuery = useGetAssets()
  const allocationsQuery = useGetAllAllocations()
  const liabilitiesQuery = useGetLiabilities()
  const linkableQuery = useLinkableAccounts()
  const dueQuery = useDueRepeats()
  const { mutateAsync: recordRepeat } = useRecordRepeat()
  const { mutateAsync: skipRepeat } = useSkipRepeat()

  const reload = () => {
    void queryClient.invalidateQueries()
  }
  const retry = () => {
    void queryClient.resetQueries()
  }
  // Pull-to-refresh: refetch every Home read (allSettled, like the initial load).
  const refreshHome = async () => {
    await Promise.allSettled([
      assetsQuery.refetch(),
      allocationsQuery.refetch(),
      liabilitiesQuery.refetch(),
      queryClient.refetchQueries({ queryKey: ['transactions', 'recent-asset'], type: 'active' }),
      linkableQuery.refetch(),
      dueQuery.refetch(),
    ])
  }

  const readyData = useMemo<RawData | null>(() => {
    if (!assetsQuery.data) return null
    return {
      assets: assetsQuery.data,
      allocations: allocationsQuery.data ?? null,
      liabilities: liabilitiesQuery.data ?? [],
      linkable: linkableQuery.data ?? [],
      due: dueQuery.data ?? [],
    }
  }, [
    assetsQuery.data,
    allocationsQuery.data,
    liabilitiesQuery.data,
    linkableQuery.data,
    dueQuery.data,
  ])

  const state: LoadState = assetsQuery.isError
    ? { status: 'error', message: assetsQuery.error instanceof Error ? assetsQuery.error.message : String(assetsQuery.error) }
    : assetsQuery.isPending || allocationsQuery.isPending || !readyData
      ? { status: 'loading' }
      : { status: 'ready', data: readyData }

  // All display derivation (mobile index.tsx sections/cards/totals), with every
  // amount preformatted here through useFormatRM so masking needs no refetch.
  const derived = useMemo(() => {
    if (!readyData) return null
    const { assets, allocations, liabilities } = readyData
    const rows = allocations ?? []

    type Section = { category: AssetCategory; total: number; zakatableTotal: number; notMineTotal: number; count: number }
    const byCategory = new Map<AssetCategory, Section>()
    for (const row of rows) {
      let section = byCategory.get(row.category)
      if (!section) {
        section = { category: row.category, total: 0, zakatableTotal: 0, notMineTotal: 0, count: 0 }
        byCategory.set(row.category, section)
      }
      if (row.is_mine) {
        section.total += row.amount
        if (row.is_zakatable) section.zakatableTotal += row.amount
        section.count += 1
      } else {
        section.notMineTotal += row.amount
      }
    }
    const sections = [...byCategory.values()].sort((a, b) => b.total - a.total)

    const byAccount = new Map<number, typeof rows>()
    for (const row of rows) {
      const list = byAccount.get(row.asset_id)
      if (list) list.push(row)
      else byAccount.set(row.asset_id, [row])
    }
    const orderedAssets = [...assets].sort(
      (a, b) =>
        (a.sort_order ?? Number.MAX_SAFE_INTEGER) - (b.sort_order ?? Number.MAX_SAFE_INTEGER) ||
        String(a.created_at).localeCompare(String(b.created_at)) ||
        a.id - b.id,
    )

    const cards: (CardDisplay & { allocationCount: number })[] = orderedAssets.map((account) => {
      const list = byAccount.get(account.id) ?? []
      const mine = list.filter((a) => a.is_mine)
      const tracked = mine.filter((a) => a.cost_basis !== null && a.cost_basis > 0)
      const cost = tracked.reduce((sum, a) => sum + (a.cost_basis ?? 0), 0)
      const value = tracked.reduce((sum, a) => sum + a.amount, 0)
      const total = allocations ? mine.reduce((sum, a) => sum + a.amount, 0) : account.price
      const zakatableTotal = allocations
        ? mine.reduce((sum, a) => sum + (a.is_zakatable ? a.amount : 0), 0)
        : account.price
      const notMineTotal = allocations
        ? list.reduce((sum, a) => sum + (a.is_mine ? 0 : a.amount), 0)
        : account.not_mine_total
      const profitPercent = allocations
        ? cost > 0
          ? ((value - cost) / cost) * 100
          : null
        : account.profit_percent
      const allocationCount = allocations ? list.length : account.allocation_count
      const categories = allocations
        ? [...new Set(mine.map((a) => a.category))]
        : account.categories
      const notZakatable = total - zakatableTotal
      const caption = [
        account.platform?.trim() || null,
        profitPercent !== null ? `${profitPercent >= 0 ? '+' : '−'}${Math.abs(profitPercent).toFixed(1)}%` : null,
      ]
        .filter(Boolean)
        .join(' · ')
      const initials =
        account.name
          .trim()
          .split(/\s+/)
          .slice(0, 2)
          .map((w) => w[0]?.toUpperCase() ?? '')
          .join('') || '?'
      const heldForOthers = notMineTotal > 0 && notZakatable <= 0
      return {
        assetId: account.id,
        name: account.name,
        initials,
        caption,
        totalLabel: formatRM(total + notMineTotal, { decimals: true }),
        zakatableLabel: formatRM(zakatableTotal, { decimals: true }),
        rightLabel: heldForOthers ? 'Held for others' : 'Not zakatable',
        rightValueLabel: formatRM(heldForOthers ? notMineTotal : notZakatable, { decimals: true }),
        empty: allocationCount === 0,
        allocationCount,
        categories: categories.map((c) => ({ label: CATEGORY_SHORT_LABEL[c] ?? c, color: categoryColor(c) })),
      }
    })

    const totalMine = sections.reduce((sum, s) => sum + s.total, 0)
    const totalZakatable = sections.reduce((sum, s) => sum + s.zakatableTotal, 0)
    const totalNotZakatable = totalMine - totalZakatable
    const totalNotMine = sections.reduce((sum, s) => sum + s.notMineTotal, 0)
    const totalLiabilities = liabilities.reduce((sum, l) => sum + (l.total_balance ?? 0), 0)
    // Committed fallback: without allocations, the asset-price leg stands in for zakatable.
    const zakatableLeg = allocations ? totalZakatable : orderedAssets.reduce((sum, a) => sum + a.price, 0)
    const netWorth = round2(zakatableLeg - totalLiabilities)

    const categoryTotals: Record<AssetCategory, number> = { CASH: 0, GOLD: 0, CRYPTO: 0, STOCK: 0 }
    const categoryCounts: Record<AssetCategory, number> = { CASH: 0, GOLD: 0, CRYPTO: 0, STOCK: 0 }
    for (const s of sections) {
      categoryTotals[s.category] = s.total
      categoryCounts[s.category] = s.count
    }
    const distPercent = (category: AssetCategory) => (totalMine > 0 ? (categoryTotals[category] / totalMine) * 100 : 0)
    const assetsExplainer =
      totalNotMine > 0 || totalNotZakatable > 0
        ? [
            totalNotZakatable > 0 ? `${formatRM(totalNotZakatable, { decimals: true })} is not zakatable` : null,
            totalNotMine > 0 ? `${formatRM(totalNotMine, { decimals: true })} held for others is not counted` : null,
          ]
            .filter(Boolean)
            .join(' · ') + '.'
        : 'Everything you hold is counted.'

    const allocationsByAsset = new Map<number, AssetAllocation[]>()
    for (const row of rows) {
      const list = allocationsByAsset.get(row.asset_id)
      if (list) list.push(row)
      else allocationsByAsset.set(row.asset_id, [row])
    }

    return {
      sections,
      cards,
      showHero: sections.length > 0,
      netWorthLabel: formatRM(netWorth, { decimals: true }),
      zakatableLabel: formatRM(zakatableLeg, { decimals: true }),
      liabilitiesLabel: formatRM(totalLiabilities, { decimals: true }),
      assetsExplainer,
      distribution: CATEGORY_DIST_ORDER.map((category) => ({
        category,
        label: CATEGORY_DIST_META[category].label,
        color: CATEGORY_DIST_META[category].color,
        count: categoryCounts[category],
        amountLabel: formatRM(categoryTotals[category], { decimals: true }),
        percent: distPercent(category),
      })),
      allocationsByAsset,
    }
    // formatRM identity follows hideAmounts; the label strings above are rebuilt with it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [readyData, hideAmounts])

  const frontIndexClamped = derived ? Math.min(frontIndex, Math.max(derived.cards.length - 1, 0)) : 0
  const displayIndex = dragIndex ?? frontIndexClamped
  const frontCard = derived && derived.cards.length > 0 ? derived.cards[frontIndexClamped] : null
  // Only the front account's recent transactions are fetched for the activity
  // plate - not the entire ledger like Activity/Reports.
  const activityQuery = useRecentTransactionsForAsset(frontCard?.assetId ?? null)

  // DueRepeats describe() (mobile repeats.tsx), labels precomputed.
  const dueDisplay = useMemo(() => {
    if (!readyData) return []
    const names = new Map(readyData.linkable.map((l) => [l.allocation_id, l.account_name]))
    const nameOf = (id: number | null) => (id != null ? (names.get(id) ?? 'No account') : 'No account')
    return readyData.due.map((r) => {
      const kind = r.category ? categoryLabel(r.type, r.category) : TRANSACTION_TYPE_LABELS[r.type]
      const where = r.type === 'transfer' ? `${nameOf(r.allocation_id)} → ${nameOf(r.to_allocation_id)}` : nameOf(r.allocation_id)
      const sign = r.type === 'transfer' ? '' : INFLOW_TRANSACTION_TYPES.includes(r.type) ? '+' : '−'
      return {
        id: r.id,
        title: r.description?.trim() ? r.description.trim() : TRANSACTION_TYPE_LABELS[r.type],
        detail: r.type === 'transfer' ? where : `${kind} · ${where}`,
        dueLabel: formatDue(r.next_due),
        amountLabel: hideAmounts ? MASKED : `${sign}${formatRM(r.amount, { decimals: true })}`,
        unit: FREQUENCY_WORDS[r.frequency].unit,
        waiting: missedCount(r),
      }
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [readyData, hideAmounts])

  const actDue = (id: number, run: () => Promise<unknown>) => {
    if (dueBusyId !== null) return
    setDueBusyId(id)
    ;(async () => {
      try {
        await run()
        haptic.success()
        reload()
      } catch {
        haptic.error()
      } finally {
        setDueBusyId(null)
      }
    })()
  }

  // AccountActivity rows for the front card (mobile account-activity.tsx logic).
  const frontActivity = useMemo(() => {
    if (!readyData || !frontCard) return { count: 0, visible: [] as ActivityRowDisplay[], rows: [] as ActivityRowDisplay[] }
    const line = new Map(readyData.linkable.map((l) => [l.allocation_id, l]))
    const assetId = frontCard.assetId
    const rows: ActivityRowDisplay[] = []
    for (const txn of activityQuery.data ?? []) {
      const from = txn.allocation_id != null ? line.get(txn.allocation_id) : undefined
      const to = txn.to_allocation_id != null ? line.get(txn.to_allocation_id) : undefined
      const fromHere = from?.asset_id === assetId
      const toHere = to?.asset_id === assetId
      if (!fromHere && !toHere) continue
      const date = shortDate(txn.occurred_at)
      let direction: 1 | -1 | 0
      let subtitle: string
      if (txn.type === 'transfer') {
        direction = fromHere && toHere ? 0 : toHere ? 1 : -1
        const other =
          direction === 0
            ? 'Between its lines'
            : direction === 1
              ? `From ${from?.account_name ?? 'another account'}`
              : `To ${to?.account_name ?? 'another account'}`
        subtitle = [other, date].filter(Boolean).join(' · ')
      } else {
        const kind = txn.category ? categoryLabel(txn.type, txn.category) : TRANSACTION_TYPE_LABELS[txn.type]
        direction = INFLOW_TRANSACTION_TYPES.includes(txn.type) ? 1 : -1
        subtitle = [kind, date, txn.capture_source ? 'Auto' : null].filter(Boolean).join(' · ')
      }
      const label = txn.description?.trim() ? txn.description.trim() : TRANSACTION_TYPE_LABELS[txn.type]
      // Committed nitro masking: sign-less RM**** while hidden (mobile keeps the sign).
      const amountLabel = hideAmounts
        ? MASKED
        : `${direction === 1 ? '+' : direction === -1 ? '−' : ''}${formatRM(txn.amount, { decimals: true })}`
      rows.push({ id: txn.id, label, subtitle, amountLabel, direction, txn })
    }
    // Mobile: up to MAX_ROWS (50) loaded into an inner scroll box showing
    // VISIBLE_ROWS (5) at once; older ones are in Activity.
    return { count: rows.length, visible: rows.slice(0, 5), rows: rows.slice(0, 50) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [readyData, frontCard, hideAmounts, activityQuery.data])

  const pageW = winW > 0 ? winW - CONTENT_INSET * 2 : 320
  const stackCardW = pageW - STEP * 2
  const heroW = Math.max(pageW - 36, 1) // hero Plate horizontal padding (18*2, plate.tsx)

  // Animated pagers (mobile scroll-linked carousels rebuilt on nitro-motion):
  // drags follow the finger through MotionValues; releases settle to the
  // nearest page with velocity projection + easeOut. Settled index state
  // (heroPage/frontIndex) updates only when the settle finishes, like
  // mobile's onMomentumScrollEnd.
  const heroScrollX = useMotionValue(0)
  const cardScrollX = useMotionValue(0)
  const intro = useMotionValue(0)
  useEffect(() => {
    // Mobile: the carousel remounts on return to card view, replaying its
    // intro spread AND resetting its scroll offset to the first page.
    // Mirror both: restart intro and resync the page offset to the settled
    // front index (the view toggle resets it to 0) — without the resync the
    // remounted stack's transforms stay evaluated at the stale offset and
    // the cards render off-position/invisible.
    if (accountView !== 'card') return
    cardScrollX.set(frontIndexClamped * pageW)
    intro.set(0)
    void intro.animateTo(1, { durationMs: duration.focal, easing: easeOut }).finished
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [intro, accountView])
  const heroRowRef = useRef<ViewRef>(null)
  useMotionValueEvent(heroScrollX, 'change', () => {
    heroRowRef.current?.setTranslation(-heroScrollX.get(), 0, 0)
  })
  const heroBaseRef = useRef(0)
  const cardBaseRef = useRef(0)
  const heroTokenRef = useRef(0)
  const cardTokenRef = useRef(0)
  const scrubBaseRef = useRef(0)
  const scrubIdxRef = useRef(0)
  const [scrubbing, setScrubbing] = useState(false)
  const [scrubIndex, setScrubIndex] = useState(0)
  // Visual width of the account indicator row (dots are 8pt, the active pill
  // 26pt, with 8pt gaps; mobile geometry). Used to map scrub drags so they
  // track the indicator instead of the full screen width.
  const cardsCountForIndicator = derived?.cards.length ?? 0
  const indicatorW =
    cardsCountForIndicator > 7 ? pageW : Math.max(16 * cardsCountForIndicator + 10, 1)
  const pagerRef = useRef({
    heroW,
    pageW,
    cardsCount: derived?.cards.length ?? 0,
    indicatorW,
    frontIndex: frontIndexClamped,
    settleHero: (_idx: number, _vx?: number) => {},
    settleCards: (_idx: number, _vx?: number) => {},
  })
  pagerRef.current = {
    heroW,
    pageW,
    cardsCount: derived?.cards.length ?? 0,
    indicatorW,
    frontIndex: frontIndexClamped,
    settleHero: (idx, _vx = 0) => {
      const w = pagerRef.current.heroW
      const target = Math.max(0, Math.min(idx, HERO_PAGES.length - 1))
      const to = target * w
      const from = heroScrollX.get()
      // Page/title switch at release (not at animation end): the settle is a
      // short easeOut glide from the release point, so index-at-release
      // matches what the user sees land, with no buffered lag.
      setHeroPage(target)
      if (Math.abs(to - from) < 0.5) return
      const token = ++heroTokenRef.current
      // Smooth spring settle with NO velocity inheritance (mobile paging
      // feel without fling overshoot); target already includes projection.
      void heroScrollX.animateSpringTo(to, { stiffness: 380, damping: 40, initialVelocity: 0 }).finished.then((finished) => {
        if (finished && heroTokenRef.current === token) setHeroPage(target)
      })
    },
    settleCards: (idx, _vx = 0) => {
      const { pageW: pw, cardsCount: n } = pagerRef.current
      if (n <= 0) return
      const target = Math.max(0, Math.min(idx, n - 1))
      const to = target * pw
      const from = cardScrollX.get()
      // Index (counter, dots, activity plate) switches at release, not when
      // the glide finishes — no buffered lag while the card settles.
      // dragIndex is NOT nulled here: the cardScrollX change listener below
      // keeps it at the rounded offset during the glide so the render
      // window (anchored to displayIndex) follows the moving stack; it is
      // cleared when the glide finishes (displayIndex falls back to front).
      setFrontIndex(target)
      if (Math.abs(to - from) < 0.5) {
        setDragIndex(null)
        return
      }
      const token = ++cardTokenRef.current
      void cardScrollX.animateSpringTo(to, { stiffness: 380, damping: 40, initialVelocity: 0 }).finished.then((finished) => {
        if (finished && cardTokenRef.current === token) {
          setFrontIndex(target)
          setDragIndex(null)
        }
      })
    },
  }

  // Track the rounded page offset into dragIndex whenever the offset moves
  // (drag, dots-scrub, or the settle glide): displayIndex then always
  // anchors the mounted-card window (below) to the page under the finger,
  // so a long hold-drag mounts each next card as it is approached instead
  // of popping in only at release. The functional set bails out when the
  // rounded page is unchanged, so this costs a render per page crossing.
  useMotionValueEvent(cardScrollX, 'change', () => {
    const { pageW: pw, cardsCount: n } = pagerRef.current
    if (n <= 0 || pw <= 0) return
    const rounded = Math.max(0, Math.min(Math.round(cardScrollX.get() / pw), n - 1))
    setDragIndex((prev) => (prev === rounded ? prev : rounded))
  })

  // Keep the card offset valid when the account list shrinks under it.
  const cardsCountForClamp = derived?.cards.length ?? 0
  useEffect(() => {
    const maxIdx = Math.max(cardsCountForClamp - 1, 0)
    const maxOff = maxIdx * pageW
    if (cardScrollX.get() > maxOff) {
      cardScrollX.set(maxOff)
      setFrontIndex(maxIdx)
    }
  }, [cardsCountForClamp, pageW, cardScrollX])

  const heroPan = useMemo(() => {
    const r = new PanGestureRecognizer()
    r.gestureRecognizerShouldBegin = (rec, view) => {
      const { x, y } = rec.translation(view)
      return Math.abs(x) > Math.abs(y) && Math.abs(x) > 4
    }
    r.onPan = (rec, view) => {
      const w = pagerRef.current.heroW
      if (rec.state === GestureRecognizerState.Began) {
        heroTokenRef.current++
        heroScrollX.stop()
        heroBaseRef.current = heroScrollX.get()
        return
      }
      if (rec.state === GestureRecognizerState.Changed) {
        const { x: txRaw } = rec.translation(view)
        const x = Number.isFinite(txRaw) ? txRaw : 0
        heroScrollX.set(clamp(heroBaseRef.current - x, 0, (HERO_PAGES.length - 1) * w))
        return
      }
      if (rec.state === GestureRecognizerState.Ended || rec.state === GestureRecognizerState.Cancelled) {
        const offset = heroScrollX.get()
        let target: number
        if (rec.state === GestureRecognizerState.Ended) {
          const { x: vxRaw } = rec.velocity(view)
          const vx = Number.isFinite(vxRaw) ? vxRaw : 0
          target = Math.round((offset - vx * 0.15) / w)
        } else {
          target = Math.round(offset / w)
        }
        pagerRef.current.settleHero(target, rec.state === GestureRecognizerState.Ended ? rec.velocity(view).x : 0)
      }
    }
    return r
  }, [heroScrollX])

  const cardPan = useMemo(() => {
    const r = new PanGestureRecognizer()
    r.gestureRecognizerShouldBegin = (rec, view) => {
      const { x, y } = rec.translation(view)
      return Math.abs(x) > Math.abs(y) && Math.abs(x) > 4
    }
    r.onPan = (rec, view) => {
      const { pageW: pw, cardsCount: n } = pagerRef.current
      if (n <= 0) return
      if (rec.state === GestureRecognizerState.Began) {
        cardTokenRef.current++
        cardScrollX.stop()
        cardBaseRef.current = cardScrollX.get()
        setDragIndex(pagerRef.current.frontIndex)
        return
      }
      if (rec.state === GestureRecognizerState.Changed) {
        const { x: txRaw } = rec.translation(view)
        const x = Number.isFinite(txRaw) ? txRaw : 0
        cardScrollX.set(clamp(cardBaseRef.current - x, 0, (n - 1) * pw))
        const rounded = Math.max(0, Math.min(Math.round(cardScrollX.get() / pw), n - 1))
        setDragIndex((prev) => (prev === rounded ? prev : rounded))
        return
      }
      if (rec.state === GestureRecognizerState.Ended || rec.state === GestureRecognizerState.Cancelled) {
        const offset = cardScrollX.get()
        let target: number
        if (rec.state === GestureRecognizerState.Ended) {
          const { x: vxRaw } = rec.velocity(view)
          const vx = Number.isFinite(vxRaw) ? vxRaw : 0
          target = Math.round((offset - vx * 0.15) / pw)
        } else {
          target = Math.round(offset / pw)
        }
        pagerRef.current.settleCards(target, rec.state === GestureRecognizerState.Ended ? rec.velocity(view).x : 0)
      }
    }
    return r
  }, [cardScrollX])

  const scrubPan = useMemo(() => {
    const r = new PanGestureRecognizer()
    // Drags only: plain taps on a dot must still reach its TapBox.
    r.gestureRecognizerShouldBegin = (rec, view) => {
      const { x, y } = rec.translation(view)
      return Math.abs(x) > Math.abs(y) && Math.abs(x) > 8
    }
    r.onPan = (rec, view) => {
      const { pageW: pw, cardsCount: n } = pagerRef.current
      if (n <= 1) return
      if (rec.state === GestureRecognizerState.Began) {
        cardTokenRef.current++
        cardScrollX.stop()
        scrubBaseRef.current = pagerRef.current.frontIndex
        scrubIdxRef.current = pagerRef.current.frontIndex
        setScrubIndex(pagerRef.current.frontIndex)
        setScrubbing(true)
        return
      }
      if (rec.state === GestureRecognizerState.Changed) {
        const { x: txRaw } = rec.translation(view)
        const x = Number.isFinite(txRaw) ? txRaw : 0
        const usable = Math.max(pagerRef.current.indicatorW - 24, 1)
        const frac = clamp(scrubBaseRef.current / (n - 1) + x / usable, 0, 1)
        const idxFloat = frac * (n - 1)
        cardScrollX.set(idxFloat * pw)
        const rounded = Math.round(idxFloat)
        if (rounded !== scrubIdxRef.current) {
          scrubIdxRef.current = rounded
          setScrubIndex(rounded)
          setDragIndex(rounded)
          haptic.select()
        }
        return
      }
      if (rec.state === GestureRecognizerState.Ended || rec.state === GestureRecognizerState.Cancelled) {
        setScrubbing(false)
        const { x: txRaw } = rec.translation(view)
        const x = Number.isFinite(txRaw) ? txRaw : 0
        if (rec.state === GestureRecognizerState.Ended && Math.abs(x) < 8) return // plain tap: dot's own handler settles
        const { x: vxRaw } = rec.velocity(view)
        const vx = Number.isFinite(vxRaw) ? vxRaw : 0
        pagerRef.current.settleCards(
          rec.state === GestureRecognizerState.Ended ? scrubIdxRef.current : Math.round(cardScrollX.get() / pw),
          rec.state === GestureRecognizerState.Ended ? vx : 0,
        )
      }
    }
    return r
  }, [cardScrollX])

  const openTransaction = (txn: TransactionInterface) => {
    setEditingTxn(txn)
    setEditTxnVisible(true)
  }

  const headerRight = (
    <>
      <IconButton
        icon={hideAmounts ? 'eye-off-outline' : 'eye-outline'}
        label={hideAmounts ? 'Show amounts' : 'Hide amounts'}
        onPress={() => setHideAmounts(!hideAmounts)}
      />
      <PageAddButton label="Add asset" onPress={() => setShowAssetSheet(true)} />
    </>
  )

  const openAddModal = () => setShowAssetSheet(true)

  return (
    <ScreenFrame title="Home" right={headerRight}>
      <PullRefreshScroll contentInsetAdjustmentBehavior="never" onRefresh={refreshHome}>
        {/* Bottom clearance is scrollable content padding (mobile parity),
            not ScreenFrame wrapper padding: wrapper padding shrinks the
            viewport itself and left the last content hidden below the
            visible area on device. */}
        <ScrollViewContent layout={{ paddingHorizontal: CONTENT_INSET, paddingTop: 8, paddingBottom: DOCK_CLEARANCE }}>
          {state.status === 'loading' ? (
            <LoadingRows />
          ) : state.status === 'error' ? (
            <ErrorState message={state.message} onRetry={retry} />
          ) : derived && derived.cards.length > 0 ? (
            <View>
              {derived.showHero ? (
                <Plate>
                  <View layout={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
                    <AppText fontWeight="medium" fontSize={14} lineHeight={20} color={palette.inkSoft} numberOfLines={1} iosRenderer="core-text">
                      {HERO_PAGES[heroPage]}
                    </AppText>
                    <View layout={{ flexDirection: 'row', alignItems: 'center' }}>
                      {HERO_PAGES.map((name, i) => (
                        <TapBox
                          key={name}
                          onPress={() => pagerRef.current.settleHero(i)}
                          hapticSelect
                          layout={{ width: 44, height: 44, marginHorizontal: -13, marginTop: -10, marginBottom: -10, alignItems: 'center', justifyContent: 'center' }}
                        >
                          <View
                            layout={{ height: 6, width: i === heroPage ? 18 : 6 }}
                            style={{ background: i === heroPage ? palette.gold : palette.hairline, cornerRadius: 3 }}
                          />
                        </TapBox>
                      ))}
                    </View>
                  </View>
                  <View layout={{ height: HERO_BODY_H, overflow: 'hidden' }} gestureRecognizers={[heroPan]}>
                    <View ref={heroRowRef} layout={{ flexDirection: 'row', height: HERO_BODY_H }}>
                      <View layout={{ width: heroW, height: HERO_BODY_H, justifyContent: 'center' }}>
                      <View>
                        <VerdictFigure amount={derived.netWorthLabel} size={32} />
                        <View layout={{ height: 1, marginTop: 16 }} style={{ background: palette.hairlineSoft }} />
                        <View layout={{ flexDirection: 'row' }}>
                          <View layout={{ flex: 1, paddingTop: 12 }}>
                            <AppText fontSize={12} lineHeight={16} color={palette.inkSoft} numberOfLines={1} iosRenderer="core-text">
                              Assets
                            </AppText>
                            <AppText fontWeight="semibold" fontSize={15} lineHeight={20} color={palette.ink} layout={{ marginTop: 2 }} numberOfLines={1} iosRenderer="core-text">
                              {derived.zakatableLabel}
                            </AppText>
                          </View>
                          <View layout={{ width: 1, marginVertical: 8 }} style={{ background: palette.hairlineSoft }} />
                          <View layout={{ flex: 1, paddingLeft: 16, paddingTop: 12 }}>
                            <AppText fontSize={12} lineHeight={16} color={palette.inkSoft} numberOfLines={1} iosRenderer="core-text">
                              Debt
                            </AppText>
                            <AppText fontWeight="semibold" fontSize={15} lineHeight={20} color={palette.ink} layout={{ marginTop: 2 }} numberOfLines={1} iosRenderer="core-text">
                              {derived.liabilitiesLabel}
                            </AppText>
                          </View>
                        </View>
                      </View>
                      </View>
                      <View layout={{ width: heroW, height: HERO_BODY_H, justifyContent: 'center' }}>
                      <View>
                        <VerdictFigure amount={derived.zakatableLabel} size={32} />
                        <AppText fontSize={12} lineHeight={16} color={palette.inkFaint} layout={{ marginTop: 12 }} numberOfLines={2}>
                          {derived.assetsExplainer}
                        </AppText>
                      </View>
                      </View>
                      <View layout={{ width: heroW, height: HERO_BODY_H, justifyContent: 'center' }}>
                        <DistributionBar
                          percents={derived.distribution.map((d) => ({ label: d.label, color: d.color, percent: d.percent }))}
                        />
                        <View layout={{ marginTop: 8 }}>
                          {derived.distribution.map((d, i) => {
                            // Absurd test amounts (e.g. RM10,003,648,066.00) overflow
                            // the row beside the label/percent: shrink the amount to
                            // its reserved width (dot 24 + label + gap 12 + percent 56
                            // fixed, mobile geometry) instead of ellipsizing the label
                            // into the digits or clipping the percent — the same
                            // shrink-to-fit precedent as the account-card amounts.
                            const labelText = `${d.label} (${d.count})`
                            const labelW = estimateRegularWidth(labelText, 14)
                            const amountW = estimateRegularWidth(d.amountLabel, 14)
                            const amountAvail = heroW - 24 - labelW - 12 - 56
                            const amountSize = amountW > amountAvail && amountAvail > 0 ? Math.max(14 * (amountAvail / amountW), 9) : 14
                            return (
                              <View key={d.category}>
                                <View layout={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 8 }}>
                                  <View
                                    layout={{ width: 12, height: 12, borderWidth: 1, marginRight: 12 }}
                                    style={{ background: d.color, borderColor: palette.hairline, cornerRadius: 6 }}
                                  />
                                  <AppText fontSize={14} lineHeight={20} color={palette.ink} layout={{ flex: 1 }} numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
                                    {labelText}
                                  </AppText>
                                  <AppText fontSize={amountSize} lineHeight={20} color={palette.ink} layout={{ marginLeft: 12 }} numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
                                    {d.amountLabel}
                                  </AppText>
                                  <AppText
                                    fontSize={12}
                                    lineHeight={16}
                                    color={palette.inkSoft}
                                    textAlign="end"
                                    layout={{ width: 56 }}
                                    numberOfLines={1}
                                    iosRenderer="core-text"
                                  >
                                    {`${d.percent.toFixed(1)}%`}
                                  </AppText>
                                </View>
                                {i < derived.distribution.length - 1 ? (
                                  <View layout={{ height: 1 }} style={{ background: palette.hairlineSoft }} />
                                ) : null}
                              </View>
                            )
                          })}
                        </View>
                      </View>
                    </View>
                  </View>
                </Plate>
              ) : null}

              {dueDisplay.length > 0 ? (
                <View layout={{ marginTop: 28 }}>
                  <View layout={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', marginBottom: 8 }}>
                    <AppText fontWeight="semibold" fontSize={17} lineHeight={24} color={palette.inkBright} numberOfLines={1} iosRenderer="core-text">
                      Due
                    </AppText>
                    <AppText fontSize={13} lineHeight={20} color={palette.inkSoft} numberOfLines={1} iosRenderer="core-text">
                      Repeats waiting for you
                    </AppText>
                  </View>
                  <Plate>
                    {dueDisplay.map((d, i) => (
                      <View key={`${d.id}-${i}`} layout={{ paddingVertical: 10 }}>
                        {i > 0 ? (
                          <View layout={{ height: 1, marginBottom: 10 }} style={{ background: palette.hairlineSoft }} />
                        ) : null}
                        <View layout={{ flexDirection: 'row', alignItems: 'flex-start' }}>
                          <View layout={{ flex: 1, paddingRight: 16 }}>
                            <AppText fontWeight="semibold" fontSize={15} lineHeight={20} color={palette.ink} numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
                              {d.title}
                            </AppText>
                            <AppText fontSize={13} lineHeight={20} color={palette.inkSoft} layout={{ marginTop: 2 }} numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
                              {`${d.detail} · due ${d.dueLabel}`}
                            </AppText>
                          </View>
                          <AppText fontWeight="semibold" fontSize={15} lineHeight={20} color={palette.ink} numberOfLines={1} iosRenderer="core-text">
                            {d.amountLabel}
                          </AppText>
                        </View>
                        <View layout={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8 }}>
                          {dueBusyId === d.id ? (
                            <View layout={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 8 }}>
                              <AppText fontSize={14} lineHeight={20} color={palette.verdigrisLt} numberOfLines={1} iosRenderer="core-text">
                                Working…
                              </AppText>
                            </View>
                          ) : (
                            <>
                              <TapBox
                                onPress={() => actDue(d.id, () => recordRepeat(d.id))}
                                hapticSelect
                                layout={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 16 }}
                                style={{ background: palette.verdigris, cornerRadius: 999 }}
                              >
                                <AppText fontWeight="semibold" fontSize={14} lineHeight={20} color={palette.inkBright} numberOfLines={1} iosRenderer="core-text">
                                  Record
                                </AppText>
                              </TapBox>
                              <TapBox
                                onPress={() => actDue(d.id, () => skipRepeat({ id: d.id }))}
                                layout={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 12 }}
                              >
                                <AppText fontSize={14} lineHeight={20} color={palette.inkSoft} numberOfLines={1} iosRenderer="core-text">
                                  {`Skip this ${d.unit}`}
                                </AppText>
                              </TapBox>
                              {d.waiting > 1 ? (
                                <TapBox
                                  onPress={() => actDue(d.id, () => skipRepeat({ id: d.id, all: true }))}
                                  layout={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 8 }}
                                >
                                  <AppText fontSize={14} lineHeight={20} color={palette.inkSoft} numberOfLines={1} iosRenderer="core-text">
                                    {`Skip all ${d.waiting}`}
                                  </AppText>
                                </TapBox>
                              ) : null}
                            </>
                          )}
                        </View>
                      </View>
                    ))}
                  </Plate>
                </View>
              ) : null}

              <View layout={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 28, marginBottom: 8 }}>
                <AppText fontWeight="semibold" fontSize={17} lineHeight={24} color={palette.inkBright} numberOfLines={1} iosRenderer="core-text">
                  Accounts
                </AppText>
                <View layout={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  {derived.cards.length > 1 ? (
                    <IconButton icon="swap-vertical-outline" label="Reorder accounts" onPress={() => setReorderVisible(true)} />
                  ) : null}
                  <View
                    layout={{ flexDirection: 'row', padding: 2, borderWidth: 1 }}
                    style={{ borderColor: palette.hairline, cornerRadius: 999 }}
                  >
                    {(['card', 'list'] as const).map((mode) => {
                      const active = accountView === mode
                      return (
                        <TapBox
                          key={mode}
                          onPress={() => {
                            setAccountView(mode)
                            setFrontIndex(0)
                          }}
                          hapticSelect
                          layout={{ alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12, paddingVertical: 4 }}
                          style={active ? { background: palette.gold, cornerRadius: 999 } : { cornerRadius: 999 }}
                        >
                          <SilverIcon name={mode === 'card' ? 'albums-outline' : 'list-outline'} size={16} color={active ? '#000000' : palette.ink} />
                        </TapBox>
                      )
                    })}
                  </View>
                </View>
              </View>

              {accountView === 'card' ? (
                <View>
                  {derived.cards.length > 0 ? (
                    <View layout={{ height: CARD_H + SHADOW_PAD * 2 }} gestureRecognizers={[cardPan]}>
                      <View layout={{ position: 'absolute', top: SHADOW_PAD, left: 0, width: pageW, height: CARD_H }}>
                        {derived.cards
                          .map((_, i) => i)
                          // Window anchored to displayIndex (the drag/scrub/glide-aware
                          // rounded offset), NOT the settled frontIndex: with 15 cards a
                          // long hold-drag crosses pages the settled window (front−1…+4)
                          // hasn't mounted yet, so the target card only appeared at release.
                          .filter((i) => i >= displayIndex - 1 && i <= displayIndex + 4)
                          .sort((a, b) => b - a)
                          .map((i) => {
                            const card = derived.cards[i]
                            const isFront = i === frontIndexClamped
                            return (
                              <StackedCard
                                key={card.assetId}
                                i={i}
                                pageW={pageW}
                                cardW={stackCardW}
                                scrollX={cardScrollX}
                                intro={intro}
                                interactive={isFront}
                                frontOverlay={
                                  isFront && !card.empty ? (
                                    <TapBox
                                      onPress={() => {
                                        haptic.select()
                                        setAmountTarget({ id: card.assetId, name: card.name })
                                      }}
                                      layout={{
                                        position: 'absolute',
                                        width: 44,
                                        height: 44,
                                        top: EDIT_CY - 22,
                                        left: stackCardW - (EDIT_INSET - 4) - 44,
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                      }}
                                    >
                                      <View layout={{ width: EDIT_SIZE, height: EDIT_SIZE }} />
                                    </TapBox>
                                  ) : undefined
                                }
                              >
                                {isFront ? (
                                  <TapBox onPress={() => navigateToAssetDetail(card.assetId)} layout={{ width: stackCardW, height: CARD_H }}>
                                    <AccountCardFace card={card} width={stackCardW} />
                                  </TapBox>
                                ) : (
                                  <AccountCardFace card={card} width={stackCardW} />
                                )}
                              </StackedCard>
                            )
                          })}
                      </View>
                    </View>
                  ) : null}

                  <View layout={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', minHeight: 44, marginTop: 4 }} gestureRecognizers={[scrubPan]}>
                    {/* Dots sit in tight adjacent tap slots (dot + 4pt half-gap
                        each side) so they keep the mobile 8pt rhythm and stay
                        inside the content width; 44pt boxes with an 8pt row
                        gap spread 7 dots across 356pt (overflowing 360dp
                        phones) and made the active pill read as a stray dash. */}
                    <View layout={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center' }} style={{ opacity: scrubbing ? 0 : 1 }}>
                      {derived.cards.length > 7 ? (
                        <AppText fontWeight="medium" fontSize={13} lineHeight={20} color={palette.inkSoft} numberOfLines={1} iosRenderer="core-text">
                          {`${displayIndex + 1} / ${derived.cards.length}`}
                        </AppText>
                      ) : (
                        derived.cards.map((card, i) => {
                          const active = i === displayIndex
                          const dotW = active ? 26 : 8
                          return (
                            <TapBox
                              key={card.assetId}
                              onPress={() => pagerRef.current.settleCards(i)}
                              hapticSelect
                              layout={{ width: dotW + 8, height: 44, alignItems: 'center', justifyContent: 'center' }}
                            >
                              <View
                                layout={{ height: 8, width: dotW }}
                                style={{ background: active ? palette.gold : palette.hairline, cornerRadius: 4 }}
                              />
                            </TapBox>
                          )
                        })
                      )}
                    </View>
                    {scrubbing ? (
                      <View isUserInteractionEnabled={false} layout={{ position: 'absolute', top: 4, left: 0, right: 0, alignItems: 'center' }}>
                        <View
                          layout={{ flexDirection: 'row', alignItems: 'center', height: 36, paddingHorizontal: 16 }}
                          style={{
                            background: palette.gold,
                            cornerRadius: 999,
                            boxShadow: [{ offsetX: 0, offsetY: 3, blurRadius: 8, color: 'rgba(0,0,0,0.35)' }],
                          }}
                        >
                          <AppText fontWeight="semibold" fontSize={14} lineHeight={20} color="#000000" numberOfLines={1} iosRenderer="core-text">
                            {derived.cards[scrubIndex]?.name ?? ''}
                          </AppText>
                          <AppText fontSize={12} lineHeight={16} color="rgba(0,0,0,0.6)" layout={{ marginLeft: 8 }} numberOfLines={1} iosRenderer="core-text">
                            {`${scrubIndex + 1}/${derived.cards.length}`}
                          </AppText>
                        </View>
                      </View>
                    ) : null}
                  </View>

                  {frontCard ? (
                    <View layout={{ marginTop: 20 }}>
                      <View layout={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                        <AppText fontWeight="semibold" fontSize={17} lineHeight={24} color={palette.inkBright} layout={{ flex: 1, marginRight: 12 }} numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
                          {frontCard.name}
                        </AppText>
                        <AppText fontSize={13} lineHeight={20} color={palette.inkSoft} numberOfLines={1} iosRenderer="core-text">
                          {frontActivity.count === 1 ? '1 transaction' : `${frontActivity.count} transactions`}
                        </AppText>
                      </View>
                      <Plate>
                        {activityQuery.isPending ? (
                          <View layout={{ paddingVertical: 8 }}>
                            <SkeletonLine width={150} lineHeight={20} barHeight={14} />
                            <SkeletonLine width={96} lineHeight={16} barHeight={10} layout={{ marginTop: 4 }} />
                          </View>
                        ) : frontActivity.rows.length === 0 ? (
                          <AppText fontSize={14} lineHeight={20} color={palette.inkSoft} numberOfLines={3}>
                            Nothing recorded in this account yet. Payments you add or capture with it appear here.
                          </AppText>
                        ) : (
                          <ActivityScroll key={frontCard.assetId} rows={frontActivity.rows} onOpen={openTransaction} />
                        )}
                        <View layout={{ height: 1, marginTop: 8 }} style={{ background: palette.hairlineSoft }} />
                        <TapBox
                          onPress={() => nav.open('activity')}
                          layout={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, minHeight: 44 }}
                        >
                          <AppText fontWeight="semibold" fontSize={14} lineHeight={20} color={palette.verdigrisLt} numberOfLines={1} iosRenderer="core-text">
                            View all transactions
                          </AppText>
                          <SilverIcon name="chevron-forward" size={16} color={palette.verdigrisLt} />
                        </TapBox>
                      </Plate>
                    </View>
                  ) : null}
                </View>
              ) : (
                <AccountListView
                  cards={derived.cards}
                  pageW={pageW}
                  onOpen={navigateToAssetDetail}
                  onEditAmount={(card) => setAmountTarget({ id: card.assetId, name: card.name })}
                />
              )}
            </View>
          ) : state.status === 'ready' ? (
            <Plate>
              <AppText fontSize={15} lineHeight={22} color={palette.inkSoft} numberOfLines={3}>
                Accounts you add for cash, gold, crypto and stock will appear here.
              </AppText>
              <View layout={{ marginTop: 12 }}>
                <SilverButton label="Add an account" variant="secondary" onPress={openAddModal} />
              </View>
            </Plate>
          ) : null}
        </ScrollViewContent>
      </PullRefreshScroll>

      <AssetSheet visible={showAssetSheet} onClose={() => setShowAssetSheet(false)} onSaved={reload} />

      <TransactionSheet
        visible={editTxnVisible}
        transaction={editingTxn}
        onClose={() => {
          setEditTxnVisible(false)
          setEditingTxn(null)
        }}
        onSaved={reload}
      />

      {derived ? (
        <EditAmountFlow
          visible={!!amountTarget}
          asset={amountTarget ?? { id: 0, name: '' }}
          allocations={amountTarget ? (derived.allocationsByAsset.get(amountTarget.id) ?? []) : []}
          onClose={() => setAmountTarget(null)}
          onSaved={reload}
        />
      ) : null}

      {derived ? (
        <ReorderAccountsSheet
          visible={reorderVisible}
          accounts={derived.cards.map((c) => ({ id: c.assetId, name: c.name }))}
          onClose={() => {
            setReorderVisible(false)
            // No front reset here (divergence from mobile, forced by nitro's
            // single-state pager): mobile's parent setFrontIndex(0) leaves the
            // carousel's own index/scroll untouched, but nitro's frontIndex
            // also anchors the mounted-card window while cardScrollX (the
            // MotionValue) owns the transforms — resetting the state alone
            // desyncs them (counter says 1, offset still at the old page,
            // stack blank until the next slide jumps pages). A no-change
            // close must keep the current card; the reset lives in onSaved.
          }}
          onSaved={() => {
            reload()
            // The stack starts again at its (new) first account: reset the
            // MotionValue offset together with the state (see onClose above).
            cardTokenRef.current++
            cardScrollX.stop()
            cardScrollX.set(0)
            setFrontIndex(0)
            setDragIndex(null)
          }}
        />
      ) : null}
    </ScreenFrame>
  )
}

type ActivityRowDisplay = {
  id: number
  label: string
  subtitle: string
  amountLabel: string
  direction: 1 | -1 | 0
  txn: TransactionInterface
}

/** Mobile DistributionBar: one pill split bar; segments grow 0→100% over duration.focal easeOut whenever the split changes (mobile DistributionSegment). */
function DistributionBar({ percents }: { percents: { label: string; color: string; percent: number }[] }) {
  const visible = percents.filter((p) => p.percent > 0)
  const progress = useMotionValue(0)
  const [grow, setGrow] = useState(0)
  useMotionValueEvent(progress, 'change', (v) => setGrow(v))
  const signature = percents.map((x) => x.percent.toFixed(1)).join('|')
  useEffect(() => {
    progress.set(0)
    setGrow(0)
    void progress.animateTo(1, { durationMs: duration.focal, easing: easeOut }).finished
  }, [signature, progress])
  return (
    <View
      layout={{ height: 12, overflow: 'hidden' }}
      style={{ background: palette.plateHi, cornerRadius: 6 }}
    >
      <View layout={{ flexDirection: 'row', height: 12 }}>
        {visible.map((p, i) => (
          <View
            key={p.label}
            layout={{ width: `${p.percent * grow}%`, height: 12, paddingRight: i < visible.length - 1 ? 2 : 0 }}
          >
            <View layout={{ flex: 1, height: 12 }} style={{ background: p.color }} />
          </View>
        ))}
      </View>
      <View
        isUserInteractionEnabled={false}
        layout={{ position: 'absolute', top: 0, left: 0, right: 0, height: 1 }}
        style={{ background: palette.highlight }}
      />
      <View
        isUserInteractionEnabled={false}
        layout={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderWidth: 1 }}
        style={{ borderColor: palette.hairline, cornerRadius: 6 }}
      />
    </View>
  )
}

/** Lines that can take the set-total difference (mobile canTakeDifference). */
const canTakeDifference = (a: AssetAllocation): boolean => !a.use_live_gold_price

type FlowStage = 'none' | 'pick' | 'edit' | 'total' | 'move'

/**
 * Mobile EditAmountFlow (components/asset/edit-amount.tsx): one allocation opens
 * its editor directly; several ask which one first. Nitro has no SetTotalSheet
 * component, so the total stage is the local sheet below (same fields/copy,
 * saving via setAccountTotal).
 */
function EditAmountFlow({
  visible,
  onClose,
  asset,
  allocations,
  onSaved,
}: {
  visible: boolean
  onClose: () => void
  asset: { id: number; name: string }
  allocations: AssetAllocation[]
  onSaved: () => void
}) {
  const { formatRM } = useFormatRM()
  const [stage, setStage] = useState<FlowStage>('none')
  const [editing, setEditing] = useState<AssetAllocation | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    if (!visible) {
      setStage('none')
      return
    }
    if (allocations.length === 1) {
      setEditing(allocations[0])
      setStage('edit')
    } else if (allocations.length > 1) {
      setStage('pick')
    } else {
      onClose()
    }
    // Decide the first step only when the flow opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible])

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current)
    },
    [],
  )

  const end = () => {
    setStage('none')
    onClose()
  }
  const goTo = (next: FlowStage, a?: AssetAllocation) => {
    haptic.select()
    setStage('none')
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      if (a) setEditing(a)
      setStage(next)
    }, 250)
  }
  const canSetTotal = allocations.some(canTakeDifference)
  const canMove = canMoveMoney(allocations)

  const pickTall = (allocations.length + (canSetTotal ? 1 : 0) + (canMove ? 1 : 0)) * 72 > 420
  const pickContent = (
    <>
              {canSetTotal ? (
                <TapBox
                  onPress={() => goTo('total')}
                  hapticSelect
                  layout={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingVertical: 8 }}
                >
                  <SilverIcon name="calculator-outline" size={20} color={palette.verdigrisLt} />
                  <View layout={{ flex: 1 }}>
                    <AppText fontWeight="semibold" fontSize={15} lineHeight={20} color={palette.verdigrisLt} numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
                      Set the account total
                    </AppText>
                    <AppText fontSize={12} lineHeight={16} color={palette.inkSoft} numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
                      Type the new total; the difference goes to one line
                    </AppText>
                  </View>
                  <SilverIcon name="chevron-forward" size={16} color={palette.verdigrisLt} />
                </TapBox>
              ) : null}
              {canMove ? (
                <View layout={{ flexDirection: 'column' }}>
                  {canSetTotal ? <View layout={{ height: 1 }} style={{ background: palette.hairlineSoft }} /> : null}
                  <TapBox
                    onPress={() => goTo('move')}
                    hapticSelect
                    layout={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingVertical: 8 }}
                  >
                    <SilverIcon name="swap-horizontal-outline" size={20} color={palette.verdigrisLt} />
                    <View layout={{ flex: 1 }}>
                      <AppText fontWeight="semibold" fontSize={15} lineHeight={20} color={palette.verdigrisLt} numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
                        Move money between lines
                      </AppText>
                      <AppText fontSize={12} lineHeight={16} color={palette.inkSoft} numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
                        The total stays the same; not counted as spending
                      </AppText>
                    </View>
                    <SilverIcon name="chevron-forward" size={16} color={palette.verdigrisLt} />
                  </TapBox>
                </View>
              ) : null}
              {allocations.map((a, i) => {
                const title = a.label?.trim() || asset.name
                return (
                  <View key={a.id}>
                    {i > 0 || canSetTotal || canMove ? (
                      <View layout={{ height: 1 }} style={{ background: palette.hairlineSoft }} />
                    ) : null}
                    <TapBox
                      onPress={() => goTo('edit', a)}
                      hapticSelect
                      layout={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingVertical: 8 }}
                    >
                      <View layout={{ flex: 1 }}>
                        <AppText fontWeight="semibold" fontSize={15} lineHeight={20} color={palette.ink} numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
                          {title}
                        </AppText>
                        <View layout={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 }}>
                          <View layout={{ width: 8, height: 8 }} style={{ background: categoryColor(a.category), cornerRadius: 4 }} />
                          <AppText fontSize={12} lineHeight={16} color={palette.inkSoft} numberOfLines={1} iosRenderer="core-text">
                            {`${CATEGORY_SHORT_LABEL[a.category] ?? a.category}${!a.is_mine ? '  ·  Not counted in total' : ''}`}
                          </AppText>
                        </View>
                      </View>
                      <AppText fontWeight="semibold" fontSize={15} lineHeight={20} color={a.is_mine ? palette.ink : palette.inkSoft} numberOfLines={1} iosRenderer="core-text">
                        {formatRM(a.amount, { decimals: true })}
                      </AppText>
                    </TapBox>
                  </View>
                )
              })}
    </>
  )

  return (
    <>
      <SheetHost visible={stage === 'pick'} onClose={end}>
        <Sheet fill={pickTall} title="Edit which amount?" subtitle={`In ${asset.name}`} onClose={end}>
          {pickTall ? (
            <ScrollView layout={{ flex: 1 }} showsVerticalScrollIndicator={false} contentInsetAdjustmentBehavior="never">
              <ScrollViewContent>{pickContent}</ScrollViewContent>
            </ScrollView>
          ) : (
            pickContent
          )}
        </Sheet>
      </SheetHost>

      <SetTotalSheetLocal visible={stage === 'total'} asset={asset} allocations={allocations} onClose={end} onSaved={onSaved} />
      <MoveMoneySheet
        visible={stage === 'move'}
        asset={asset}
        allocations={allocations}
        formatRM={(v) => formatRM(v)}
        onClose={end}
        onSaved={onSaved}
      />
      <AllocationSheet visible={stage === 'edit'} asset={asset} allocation={editing} onClose={end} onSaved={onSaved} />
    </>
  )
}

/** Mobile set-total-sheet.tsx as a local sheet (fields/copy identical; radio rows via TapBox). */
function SetTotalSheetLocal({
  visible,
  onClose,
  asset,
  allocations,
  onSaved,
}: {
  visible: boolean
  onClose: () => void
  asset: { id: number; name: string }
  allocations: AssetAllocation[]
  onSaved: () => void
}) {
  const { formatRM } = useFormatRM()
  const { error, isVisible, hideError, showError } = useErrorModal()
  const { mutateAsync: setAccountTotal } = useSetAccountTotal()
  const [value, setValue] = useState('')
  const [targetId, setTargetId] = useState<number | null>(null)
  const [saving, setSaving] = useState(false)

  const current = allocations.reduce((s, a) => s + a.amount, 0)
  const targets = allocations.filter(canTakeDifference)

  useEffect(() => {
    if (!visible) return
    setSaving(false)
    setValue(current.toFixed(2))
    setTargetId((targets.find((a) => a.is_default) ?? targets[0])?.id ?? null)
    // Seed only when the sheet opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible])

  const parsed = value.trim() === '' ? NaN : Number(value)
  const valid = Number.isFinite(parsed)
  const delta = valid ? round2(parsed - current) : 0
  const target = targets.find((a) => a.id === targetId)
  const targetName = target ? target.label?.trim() || asset.name : ''
  const disabled = saving || !valid || targetId === null || delta === 0
  const hint = !valid
    ? 'Type the total the account holds now.'
    : delta === 0
      ? 'Same as now. Nothing to change.'
      : `${targetName} ${delta > 0 ? 'goes up' : 'goes down'} by ${formatRM(Math.abs(delta), { decimals: true })}, to ${formatRM(round2((target?.amount ?? 0) + delta), { decimals: true })}.`

  const save = () => {
    if (targetId === null || saving) return
    setSaving(true)
    ;(async () => {
      try {
        await setAccountTotal({ assetId: asset.id, total: round2(parsed), allocationId: targetId })
        haptic.success()
        onSaved()
        onClose()
      } catch (err) {
        haptic.error()
        showError({ message: err instanceof Error ? err.message : 'Could not update the total' })
      } finally {
        setSaving(false)
      }
    })()
  }

  const tall = 150 + targets.length * 69 > 460
  const setTotalContent = (
    <>
              <View layout={{ marginBottom: 16 }}>
                <AmountField label="New total" value={value} onChangeText={setValue} editable={!saving} />
              </View>
              <AppText fontWeight="medium" fontSize={13} lineHeight={16} color={palette.inkSoft} layout={{ marginBottom: 6 }} numberOfLines={1} iosRenderer="core-text">
                The difference goes to
              </AppText>
              {targets.map((a, i) => {
                const selected = a.id === targetId
                const title = a.label?.trim() || asset.name
                return (
                  <View key={a.id}>
                    {i > 0 ? <View layout={{ height: 1 }} style={{ background: palette.hairlineSoft }} /> : null}
                    <TapBox
                      onPress={() => setTargetId(a.id)}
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
                {hint}
              </AppText>
    </>
  )

  return (
    <>
      <SheetHost visible={visible} onClose={onClose}>
        <Sheet
          fill={tall}
          title="Set account total"
          subtitle={`${asset.name} · now ${formatRM(current, { decimals: true })}`}
          onClose={onClose}
          footer={
            <SilverButton label={saving ? 'Saving…' : 'Save'} variant="primary" full loading={saving} disabled={disabled} onPress={save} />
          }
        >
          {tall ? (
            <ScrollView layout={{ flex: 1 }} showsVerticalScrollIndicator={false} contentInsetAdjustmentBehavior="never">
              <ScrollViewContent>{setTotalContent}</ScrollViewContent>
            </ScrollView>
          ) : (
            setTotalContent
          )}
        </Sheet>
      </SheetHost>
      <ErrorModal visible={isVisible} error={error} onClose={hideError} />
    </>
  )
}

/** Mobile reorder-accounts-sheet.tsx as a local sheet (up/down arrows, Save order). */
function ReorderAccountsSheet({
  visible,
  onClose,
  accounts,
  onSaved,
}: {
  visible: boolean
  onClose: () => void
  accounts: { id: number; name: string }[]
  onSaved: () => void
}) {
  const { error, isVisible, hideError, showError } = useErrorModal()
  const { mutateAsync: reorderAssets } = useReorderAssets()
  const [order, setOrder] = useState<number[]>([])
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!visible) return
    setSaving(false)
    setOrder(accounts.map((a) => a.id))
    // Seed only when the sheet opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible])

  const byId = new Map(accounts.map((a) => [a.id, a]))
  const move = (from: number, to: number) => {
    if (to < 0 || to >= order.length) return
    haptic.select()
    setOrder((prev) => {
      const next = [...prev]
      const [item] = next.splice(from, 1)
      next.splice(to, 0, item)
      return next
    })
  }

  const save = () => {
    if (saving) return
    setSaving(true)
    ;(async () => {
      try {
        await reorderAssets(order)
        haptic.success()
        onSaved()
        onClose()
      } catch (err) {
        haptic.error()
        showError({ message: err instanceof Error ? err.message : 'Could not save the order' })
      } finally {
        setSaving(false)
      }
    })()
  }

  const reorderTall = order.length * 56 + Math.max(order.length - 1, 0) > 420
  const reorderContent = (
    <>
              {order.map((id, i) => {
                const a = byId.get(id)
                if (!a) return null
                return (
                  <View key={id}>
                    {i > 0 ? <View layout={{ height: 1 }} style={{ background: palette.hairlineSoft }} /> : null}
                    <View layout={{ flexDirection: 'row', alignItems: 'center', minHeight: 56 }}>
                      <AppText fontSize={13} lineHeight={20} color={palette.inkSoft} layout={{ width: 28 }} numberOfLines={1} iosRenderer="core-text">
                        {String(i + 1)}
                      </AppText>
                      <AppText fontWeight="semibold" fontSize={15} lineHeight={20} color={palette.ink} layout={{ flex: 1 }} numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
                        {a.name}
                      </AppText>
                      <TapBox
                        onPress={() => move(i, i - 1)}
                        disabled={i === 0}
                        hapticSelect
                        layout={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}
                        style={{ opacity: i === 0 ? 0.3 : 1 }}
                      >
                        <SilverIcon name="arrow-up" size={20} color={palette.ink} />
                      </TapBox>
                      <TapBox
                        onPress={() => move(i, i + 1)}
                        disabled={i === order.length - 1}
                        hapticSelect
                        layout={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}
                        style={{ opacity: i === order.length - 1 ? 0.3 : 1 }}
                      >
                        <SilverIcon name="arrow-down" size={20} color={palette.ink} />
                      </TapBox>
                    </View>
                  </View>
                )
              })}
    </>
  )

  return (
    <>
      <SheetHost visible={visible} onClose={onClose}>
        <Sheet
          fill={reorderTall}
          title="Reorder accounts"
          subtitle="The first one shows in front on Home"
          onClose={onClose}
          footer={
            <SilverButton label={saving ? 'Saving…' : 'Save order'} variant="primary" full loading={saving} disabled={saving} onPress={save} />
          }
        >
          {reorderTall ? (
            <ScrollView layout={{ flex: 1 }} showsVerticalScrollIndicator={false} contentInsetAdjustmentBehavior="never">
              <ScrollViewContent>{reorderContent}</ScrollViewContent>
            </ScrollView>
          ) : (
            reorderContent
          )}
        </Sheet>
      </SheetHost>
      <ErrorModal visible={isVisible} error={error} onClose={hideError} />
    </>
  )
}
