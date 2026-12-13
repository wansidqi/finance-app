import { useMemo, useRef } from 'react'
import { ScrollView, ScrollViewContent, TapGestureRecognizer, Text, View } from 'nitro-ui-renderer'
import { fontSansSemiBold } from '../theme/fonts'
import { useAtom } from 'jotai'
import { Plate } from '../components/silver/plate'
import { ScreenFrame } from '../components/silver/screen-frame'
import { SilverIcon } from '../components/silver/silver-icon'
import { CONTENT_INSET, palette } from '../constants/palette'
import { haptic } from '../constants/motion'
import { applyPalette, getTheme, syncCssVariables, THEMES, type Theme } from '../constants/themes'
import { setThemeSettings } from '../local/ui-settings-service'
import { transitionTheme } from '../constants/theme-transition'
import { customThemeAtom, themeIdAtom, themeReopen } from '../state/theme.state'
import { navigationRef } from '../hooks/use-destination-nav'

// Real Theme screen: pick a preset theme from THEMES. Tap applies it to the
// live (mutable) `palette` via applyPalette, records the choice in
// themeIdAtom, and persists it through ui-settings-service (local DB +
// best-effort server sync inside the service; failures here are swallowed).
// NOTE: screens read the mutable `palette` object at render time, so the
// recolour only appears everywhere once the app root remounts the tree on
// themeIdAtom change (parent/App.tsx phase, mirroring mobile's
// themeReopen flow) — this screen only applies + persists correctly.
// The Custom row pushes ThemeCustomScreen (imperative dispatch via
// navigationRef, same pattern as MoreScreen's DockSettings row).
// Apply is wrapped in transitionTheme (mobile parity): the veil fades in
// over the incoming theme's ground colour, the palette/persist/atom swap
// runs while it is opaque, then it fades out as the remount settles.

function ThemeRow({ theme, selected, divider, onSelect }: { theme: Theme; selected: boolean; divider: boolean; onSelect: () => void }) {
  const latest = useRef(onSelect)
  latest.current = onSelect
  const tap = useMemo(() => {
    const recognizer = new TapGestureRecognizer()
    recognizer.onTap = () => latest.current()
    return recognizer
  }, [])
  const swatches = [theme.colors.ground, theme.colors.verdigris, theme.colors.gold]
  return (
    <>
      {divider ? <View layout={{ height: 1, marginHorizontal: 2 }} style={{ background: palette.hairlineSoft }} /> : null}
      <View
        layout={{ minHeight: 56, flexDirection: 'row', alignItems: 'center', paddingVertical: 10, gap: 12 }}
        gestureRecognizers={[tap]}
      >
        <View layout={{ flexDirection: 'row', width: 64, height: 36, borderWidth: 1, overflow: 'hidden' }} style={{ borderColor: palette.hairlineSoft, cornerRadius: 10 }}>
          {swatches.map((c, i) => (
            <View key={`${theme.id}-swatch-${i}`} layout={{ flex: 1 }} style={{ background: c }} />
          ))}
        </View>
        <View layout={{ flex: 1 }}>
          <Text color={palette.inkBright} fontSize={15} fontWeight="semibold" numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
            {theme.name}
          </Text>
          <Text color={palette.inkSoft} fontSize={12} layout={{ marginTop: 2 }} numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
            {theme.hint}
          </Text>
        </View>
        {selected ? <SilverIcon name="checkmark" size={20} color={palette.verdigrisLt} /> : null}
      </View>
    </>
  )
}

export function ThemeScreen() {
  const [themeId, setThemeId] = useAtom(themeIdAtom)
  const [custom] = useAtom(customThemeAtom)

  const choose = (id: string) => {
    if (id === themeId) return
    haptic.select()
    transitionTheme(getTheme(id, custom).colors.ground, () => {
      try {
        setThemeSettings(id).catch((err) => console.warn('Failed to persist theme', err))
      } catch (err) {
        console.warn('Failed to persist theme', err)
      }
      applyPalette(id, custom)
      syncCssVariables()
      // The app-root remount resets navigation; the root reopens this screen.
      themeReopen.pending = true
      setThemeId(id)
    })
  }

  const customTheme = getTheme('custom', custom)
  const customSwatches = [customTheme.colors.ground, customTheme.colors.verdigris, customTheme.colors.gold]
  const customTap = useMemo(() => {
    const recognizer = new TapGestureRecognizer()
    recognizer.onTap = () => {
      haptic.select()
      const nav = navigationRef.current as unknown as {
        isReady?: () => boolean
        dispatch?: (action: unknown) => void
        navigate?: (name: string) => void
      } | null
      if (!nav) return
      const push = { type: 'PUSH', payload: { name: 'ThemeCustom' } }
      if (nav.isReady && !nav.isReady()) return
      if (nav.dispatch) nav.dispatch(push)
      else nav.navigate?.('ThemeCustom')
    }
    return recognizer
  }, [])

  return (
    <ScreenFrame title="Theme" dock={false}>
      <ScrollView layout={{ flex: 1 }}>
        <ScrollViewContent layout={{ paddingHorizontal: CONTENT_INSET, paddingTop: 8, paddingBottom: 40 }}>
          <Text color={palette.inkSoft} fontSize={14} layout={{ marginBottom: 12 }} numberOfLines={2}>
            Pick the colours used across the app. Your choice is saved on this device.
          </Text>

          <Plate padded={false} layout={{ paddingHorizontal: 16, paddingVertical: 4 }}>
            {THEMES.map((t, i) => (
              <ThemeRow key={t.id} theme={t} selected={t.id === themeId} divider={i > 0} onSelect={() => choose(t.id)} />
            ))}
          </Plate>

          <Text color={palette.inkBright} font={fontSansSemiBold} fontSize={17} layout={{ marginTop: 24, marginBottom: 12 }} numberOfLines={1} iosRenderer="core-text">
            Customize
          </Text>
          <View gestureRecognizers={[customTap]}>
            <Plate padded={false} layout={{ paddingHorizontal: 16, paddingVertical: 14 }}>
              <View layout={{ minHeight: 36, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <View layout={{ flexDirection: 'row', width: 64, height: 36, borderWidth: 1, overflow: 'hidden' }} style={{ borderColor: palette.hairlineSoft, cornerRadius: 10 }}>
                  {customSwatches.map((c, i) => (
                    <View key={`custom-swatch-${i}`} layout={{ flex: 1 }} style={{ background: c }} />
                  ))}
                </View>
                <View layout={{ flex: 1 }}>
                  <Text color={palette.inkBright} fontSize={15} fontWeight="semibold" numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
                    {themeId === 'custom' ? 'Custom colours (active)' : 'Custom colours'}
                  </Text>
                  <Text color={palette.inkSoft} fontSize={12} layout={{ marginTop: 2 }} numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
                    Pick your own palette
                  </Text>
                </View>
                {themeId === 'custom' ? <SilverIcon name="checkmark" size={20} color={palette.verdigrisLt} /> : null}
              </View>
            </Plate>
          </View>
        </ScrollViewContent>
      </ScrollView>
    </ScreenFrame>
  )
}
