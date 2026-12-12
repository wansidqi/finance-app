import { useMemo, useRef } from 'react'
import { ScrollView, ScrollViewContent, TapGestureRecognizer, Text, View } from 'nitro-ui-renderer'
import { SilverIcon } from '../components/silver/silver-icon'
import { DESTINATIONS, type Destination } from '../constants/destinations'
import { haptic } from '../constants/motion'
import { palette } from '../constants/palette'
import { useDestinationNav } from '../hooks/use-destination-nav'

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

// TODO(parent): DockSettings screen ("Customize tab bar", mobile
// /dock-settings) does not exist in the NitroUI port yet, so this row is
// disabled (dimmed, no tap) until that screen + route land; wire it like
// the destination rows then.
function CustomizeTabBarRow() {
  return (
    <View
      layout={{ flexDirection: 'row', alignItems: 'center', padding: 14, marginBottom: 8, gap: 12 }}
      style={{ background: palette.plate, borderColor: palette.hairlineSoft, cornerRadius: 12, opacity: 0.5 }}
      isUserInteractionEnabled={false}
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
    </View>
  )
}

export function MoreScreen() {
  const { open } = useDestinationNav()
  return (
    <View layout={{ flex: 1 }} style={{ background: palette.ground }}>
      <View layout={{ paddingHorizontal: 20, paddingTop: 16, paddingBottom: 8 }}>
        <Text color={palette.inkBright} fontSize={26} fontWeight="bold" numberOfLines={1} iosRenderer="core-text">More</Text>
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
