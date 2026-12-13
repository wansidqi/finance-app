import { useMemo, useRef } from 'react'
import { ScrollView, ScrollViewContent, TapGestureRecognizer, View } from 'nitro-ui-renderer'
import { useAtom } from 'jotai'
import { AppText } from '../components/silver/app-text'
import { Plate } from '../components/silver/plate'
import { ScreenFrame } from '../components/silver/screen-frame'
import { SilverIcon } from '../components/silver/silver-icon'
import { CONTENT_INSET, palette } from '../constants/palette'
import { haptic } from '../constants/motion'
import { applyPalette, getTheme, syncCssVariables, THEMES, type Theme } from '../constants/themes'
import { setThemeSettings } from '../local/ui-settings-service'
import { transitionTheme } from '../constants/theme-transition'
import { customThemeAtom, themeIdAtom, themeReopen } from '../state/theme.state'
import { goBack, navigationRef } from '../hooks/use-destination-nav'

// Pixel-exact port of mobile/app/theme.tsx (ThemeScreen): intro line, one
// Plate of preset rows (64x36 five-colour swatch strip, name/hint, radio
// treatment), then "Customize" heading + Plate with the custom-colours row
// (four-colour strip from the draft custom theme, chevron). Mobile wraps
// this screen in PushedScreen for the pushed route and TabScreen for the
// tab twin (see App.tsx); ScreenFrame here carries mobile's explicit
// onBack + dock={false} props, suppressed in tab mode by ScreenFrame's
// mode logic, exactly as mobile. Apply runs inside transitionTheme
// (mobile order: persist, applyPalette, syncCssVariables, themeReopen,
// set atom) under App's ThemeVeil.

function ThemeRow({ theme, selected, divider, onSelect }: { theme: Theme; selected: boolean; divider: boolean; onSelect: () => void }) {
  const latest = useRef(onSelect)
  latest.current = onSelect
  const tap = useMemo(() => {
    const recognizer = new TapGestureRecognizer()
    recognizer.onTap = () => latest.current()
    return recognizer
  }, [])
  const swatches = [theme.colors.ground, theme.colors.plateHi, theme.colors.verdigris, theme.colors.verdigrisLt, theme.colors.gold]
  return (
    <>
      <View
        layout={{ minHeight: 56, flexDirection: 'row', alignItems: 'center', paddingVertical: 12, gap: 12 }}
        gestureRecognizers={[tap]}
      >
        <View layout={{ flexDirection: 'row', width: 64, height: 36, borderWidth: 1, overflow: 'hidden' }} style={{ borderColor: palette.hairlineSoft, cornerRadius: 12 }}>
          {swatches.map((c, i) => (
            <View key={`${theme.id}-swatch-${i}`} layout={{ flex: 1 }} style={{ background: c }} />
          ))}
        </View>
        <View layout={{ flex: 1 }}>
          <AppText color={palette.inkBright} fontSize={15} lineHeight={20} fontWeight="semibold" numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
            {theme.name}
          </AppText>
          <AppText color={palette.inkSoft} fontSize={12} lineHeight={16} numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
            {theme.hint}
          </AppText>
        </View>
        <SilverIcon name={selected ? 'radio-button-on' : 'radio-button-off'} size={22} color={selected ? palette.verdigrisLt : palette.inkSoft} />
      </View>
      {divider ? <View layout={{ height: 1 }} style={{ background: palette.hairlineSoft }} /> : null}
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
    <ScreenFrame title="Theme" onBack={() => goBack()} dock={false}>
      <ScrollView layout={{ flex: 1 }}>
        <ScrollViewContent layout={{ paddingHorizontal: CONTENT_INSET, paddingTop: 8, paddingBottom: 40 }}>
          <AppText color={palette.inkSoft} fontSize={14} lineHeight={20} layout={{ marginBottom: 12 }} numberOfLines={2}>
            Pick the colours used across the app. Your choice is saved on this device.
          </AppText>

          <Plate>
            {THEMES.map((t, i) => (
              <ThemeRow key={t.id} theme={t} selected={t.id === themeId} divider={i < THEMES.length - 1} onSelect={() => choose(t.id)} />
            ))}
          </Plate>

          <AppText color={palette.inkBright} fontWeight="semibold" fontSize={17} lineHeight={24} layout={{ marginTop: 28, marginBottom: 12 }} numberOfLines={1} iosRenderer="core-text">
            Customize
          </AppText>
          <Plate>
            <View layout={{ minHeight: 56, flexDirection: 'row', alignItems: 'center', paddingVertical: 12, gap: 12 }} gestureRecognizers={[customTap]}>
              <View layout={{ flexDirection: 'row', width: 64, height: 36, borderWidth: 1, overflow: 'hidden' }} style={{ borderColor: palette.hairlineSoft, cornerRadius: 12 }}>
                {[custom.background, custom.accent, custom.vein, custom.text].map((c, i) => (
                  <View key={`custom-swatch-${i}`} layout={{ flex: 1 }} style={{ background: c }} />
                ))}
              </View>
              <View layout={{ flex: 1 }}>
                <AppText color={palette.inkBright} fontSize={15} lineHeight={20} fontWeight="semibold" numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
                  {themeId === 'custom' ? 'Custom colours (active)' : 'Custom colours'}
                </AppText>
                <AppText color={palette.inkSoft} fontSize={12} lineHeight={16} numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
                  Pick your own palette
                </AppText>
              </View>
              <SilverIcon name="chevron-forward" size={18} color={palette.inkSoft} />
            </View>
          </Plate>
        </ScrollViewContent>
      </ScrollView>
    </ScreenFrame>
  )
}
