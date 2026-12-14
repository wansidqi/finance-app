import { useMemo, useRef, useState, type ReactNode } from 'react'
import { PanGestureRecognizer, ScrollView, View, type ViewRef } from 'nitro-ui-renderer'
import { GestureRecognizerState } from 'nitro-ui-renderer'
import { palette } from '../../constants/palette'
import { SilverIcon } from './silver-icon'

// Pull-to-refresh for ScrollView screens (Home, Goals), whose layout must
// stay mobile-exact: the renderer's native RefreshControl exists only on
// List, so this is a JS gesture layer instead — a vertical pan recognizer
// on the wrapper that only engages at the very top (tracked via onScroll)
// and only downwards. The layout is untouched; the indicator exists only
// while pulling. Transforms are imperative (ViewRef setTranslation, the
// StackedCard pattern) so the content subtree never re-renders mid-drag;
// React state changes only on threshold crossings and refresh start/end.
//
// Pull past ~102pt (56pt effective after the 0.55 resistance) and release
// to refresh; the badge then holds at the top until onRefresh settles.

const READY_EFF = 56
const HOLD_EFF = 48

export function PullRefreshScroll({
  onRefresh,
  contentInsetAdjustmentBehavior,
  children,
}: {
  onRefresh: () => Promise<unknown> | unknown
  contentInsetAdjustmentBehavior?: 'never' | 'automatic' | 'scrollableAxes' | 'always'
  children: ReactNode
}) {
  const indicatorRef = useRef<ViewRef>(null)
  const offsetRef = useRef(0)
  const pullRef = useRef(0)
  const readyRef = useRef(false)
  const refreshingRef = useRef(false)
  const onRefreshRef = useRef(onRefresh)
  onRefreshRef.current = onRefresh
  const [ready, setReady] = useState(false)
  const [refreshing, setRefreshing] = useState(false)

  const applyPull = (eff: number) => {
    const v = indicatorRef.current
    if (!v) return
    v.setTranslation(0, eff, 0)
    v.opacity = eff <= 0 ? 0 : 1
  }

  const pan = useMemo(() => {
    const r = new PanGestureRecognizer()
    r.gestureRecognizerShouldBegin = (rec, view) => {
      if (refreshingRef.current) return false
      const { x, y } = rec.translation(view)
      return offsetRef.current <= 0.5 && y > 6 && y > Math.abs(x)
    }
    r.onPan = (rec, view) => {
      if (refreshingRef.current) return
      if (rec.state === GestureRecognizerState.Began) {
        pullRef.current = 0
        return
      }
      if (rec.state === GestureRecognizerState.Changed) {
        const { y: tyRaw } = rec.translation(view)
        const dy = Number.isFinite(tyRaw) ? Math.max(tyRaw, 0) : 0
        const eff = Math.min(dy * 0.55, 76)
        pullRef.current = eff
        applyPull(eff)
        const isReady = eff >= READY_EFF
        if (isReady !== readyRef.current) {
          readyRef.current = isReady
          setReady(isReady)
        }
        return
      }
      // Ended / Cancelled
      const shouldRefresh = rec.state === GestureRecognizerState.Ended && pullRef.current >= READY_EFF
      pullRef.current = 0
      readyRef.current = false
      setReady(false)
      if (!shouldRefresh) {
        applyPull(0)
        return
      }
      refreshingRef.current = true
      setRefreshing(true)
      applyPull(HOLD_EFF)
      Promise.resolve()
        .then(() => onRefreshRef.current())
        .catch(() => {})
        .finally(() => {
          refreshingRef.current = false
          setRefreshing(false)
          applyPull(0)
        })
    }
    return r
  }, [])

  return (
    <View layout={{ flex: 1 }} gestureRecognizers={[pan]}>
      <ScrollView
        layout={{ flex: 1 }}
        showsVerticalScrollIndicator={false}
        contentInsetAdjustmentBehavior={contentInsetAdjustmentBehavior}
        onScroll={(e) => {
          offsetRef.current = e.contentOffset.y
        }}
      >
        {children}
      </ScrollView>
      <View
        ref={indicatorRef}
        isUserInteractionEnabled={false}
        layout={{ position: 'absolute', top: 0, left: 0, right: 0, alignItems: 'center' }}
        style={{ opacity: 0 }}
      >
        <View
          layout={{ width: 40, height: 40, marginTop: -48, alignItems: 'center', justifyContent: 'center', borderWidth: 1 }}
          style={{
            background: palette.verdigrisDeep,
            borderColor: palette.hairline,
            cornerRadius: 20,
            boxShadow: [{ offsetX: 0, offsetY: 4, blurRadius: 10, color: 'rgba(0,0,0,0.35)' }],
          }}
        >
          <SilverIcon name={refreshing ? 'refresh-outline' : ready ? 'arrow-up' : 'arrow-down'} size={20} color={palette.inkBright} />
        </View>
      </View>
    </View>
  )
}
