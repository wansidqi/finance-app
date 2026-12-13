import { useMemo, useRef } from 'react'
import { ScrollView, ScrollViewContent, TapGestureRecognizer, Text, View } from 'nitro-ui-renderer'
import { fontDisplay } from '../theme/fonts'
import { SilverIcon } from '../components/silver/silver-icon'
import { DESTINATIONS, type Destination } from '../constants/destinations'
import { haptic } from '../constants/motion'
import { palette } from '../constants/palette'
import { navigationRef, useDestinationNav } from '../hooks/use-destination-nav'

// More page behind the tab bar's fixed last tab (mobile parity:
// components/silver/more-screen.tsx): every destination from DESTINATIONS
// (label + hint + icon). Tapping a row calls useDestinationNav().open(id)
// -- pinned destinations switch to their tab twin, the rest push onto the
// root stack (hook semantics). Unlike mobile, pinned destinations are NOT
// filtered out here: the dock-driven Tab navigator remounts on slot change
// and open() already resolves pinned vs pushed. Icon: SilverIcon renders
// the destination's Ionicons-style glyph name where mapped (most names
// currently fall back to its placeholder circle; see silver-icon.tsx).
// Tap follows the ThemeScreen row pattern (TapGestureRecognizer + latest
// ref); presses fire the selection haptic like mobile's open().

function DestinationRow({ destination, onOpen }: { destination: Destination; onOpen: (id: string) => void }) {
  const latest = useRef(onOpen)
  latest.current = onOpen
  const tap = useMemo(() => {
    const recognizer = new TapGestureRecognizer()
    recognizer.onTap = () => {
      haptic.select()
      latest.current(destination.id)
    }
    return recognizer
  }, [destination.id])
  return (
    <View
      layout={{ flexDirection: 'row', alignItems: 'center', padding: 14, marginBottom: 8, gap: 12 }}
      style={{ background: palette.plate, borderColor: palette.hairlineSoft, cornerRadius: 12 }}
      gestureRecognizers={[tap]}
    >
      <View
        layout={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }}
        style={{ background: palette.ground, borderColor: palette.hairlineSoft, cornerRadius: 12 }}
      >
        <SilverIcon name={destination.icon} size={20} color={palette.verdigrisLt} />
      </View>
      <View layout={{ flex: 1 }}>
        <Text color={palette.inkBright} fontSize={15} fontWeight="semibold" numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
          {destination.label}
        </Text>
        <Text color={palette.inkSoft} fontSize={12} layout={{ marginTop: 2 }} numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
          {destination.hint}
        </Text>
      </View>
      <Text color={palette.inkSoft} fontSize={18} numberOfLines={1} iosRenderer="core-text">{'›'}</Text>
    </View>
  )
}

// "Customize tab bar" (mobile /dock-settings): pushes the DockSettings
// root-stack route. useDestinationNav exposes no generic push, so go
// through the module-level navigationRef directly (dispatch PUSH, the
// same structural shape use-destination-nav.ts pushRoute uses; navigate
// fallback mirrors it too).
function CustomizeTabBarRow() {
  const tap = useMemo(() => {
    const recognizer = new TapGestureRecognizer()
    recognizer.onTap = () => {
      haptic.select()
      const nav = navigationRef.current
      if (!nav || (typeof nav.isReady === 'function' && !nav.isReady())) return
      if (typeof nav.dispatch === 'function') {
        nav.dispatch({ type: 'PUSH', payload: { name: 'DockSettings' } })
      } else {
        nav.navigate('DockSettings')
      }
    }
    return recognizer
  }, [])
  return (
    <View
      layout={{ flexDirection: 'row', alignItems: 'center', padding: 14, marginBottom: 8, gap: 12 }}
      style={{ background: palette.plate, borderColor: palette.hairlineSoft, cornerRadius: 12 }}
      gestureRecognizers={[tap]}
    >
      <View
        layout={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }}
        style={{ background: palette.ground, borderColor: palette.hairlineSoft, cornerRadius: 12 }}
      >
        <SilverIcon name="options-outline" size={20} color={palette.verdigrisLt} />
      </View>
      <View layout={{ flex: 1 }}>
        <Text color={palette.inkBright} fontSize={15} fontWeight="semibold" numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
          Customize tab bar
        </Text>
        <Text color={palette.inkSoft} fontSize={12} layout={{ marginTop: 2 }} numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
          Choose and arrange the tab bar shortcuts
        </Text>
      </View>
      <Text color={palette.inkSoft} fontSize={18} numberOfLines={1} iosRenderer="core-text">{'›'}</Text>
    </View>
  )
}

export function MoreScreen() {
  const { open } = useDestinationNav()
  return (
    <View layout={{ flex: 1 }} style={{ background: palette.ground }}>
      <View layout={{ paddingHorizontal: 20, paddingTop: 16, paddingBottom: 8 }}>
        <Text color={palette.inkBright} font={fontDisplay} fontSize={26} numberOfLines={1} iosRenderer="core-text">More</Text>
      </View>
      <ScrollView layout={{ flex: 1 }}>
        <ScrollViewContent layout={{ padding: 20, paddingTop: 8 }}>
          {DESTINATIONS.map((d) => (
            <DestinationRow key={d.id} destination={d} onOpen={open} />
          ))}
          <CustomizeTabBarRow />
        </ScrollViewContent>
      </ScrollView>
    </View>
  )
}
