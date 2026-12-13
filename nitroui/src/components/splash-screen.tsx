import { Text, View } from 'nitro-ui-renderer'
import { palette } from '../constants/palette'
import { fontDisplay } from '../theme/fonts'
import { Veins } from './silver/veins'

const BAR_W = 200
const BAR_H = 10

/**
 * Launch screen, drawn in code (mobile components/splash-screen.tsx port):
 * blackened ground, gold veins across the marbled ground, and the wordmark
 * over an engraved bar.
 *
 * Purely presentational: no timers, no mount animation — the parent controls
 * visibility/dismissal. (Mobile animated a fade-in plus a ~1.1s measure-out
 * of the bar; here the bar renders at full width.) The renderer has no
 * LinearGradient component, so the top lift and the bar use the renderer's
 * linear-gradient `background`, as in ScreenFrame/EngravedBar.
 */
export function SplashScreen() {
  return (
    <View layout={{ flex: 1, alignItems: 'center', justifyContent: 'center' }} style={{ background: palette.ground }}>
      <View
        isUserInteractionEnabled={false}
        layout={{ position: 'absolute', top: 0, left: 0, right: 0, height: '45%' }}
        style={{
          background: {
            type: 'linear-gradient',
            colors: [palette.groundHi, palette.ground],
            start: { x: 0, y: 0 },
            end: { x: 0, y: 1 },
          },
        }}
      />
      <Veins height={900} />
      <View layout={{ alignItems: 'center' }}>
        <Text font={fontDisplay} fontSize={24} lineHeight={32} color={palette.inkBright} numberOfLines={1} iosRenderer="core-text">
          Zakat Tracker
        </Text>
        <View
          layout={{ width: BAR_W, height: BAR_H, marginTop: 20, overflow: 'hidden' }}
          style={{
            cornerRadius: BAR_H / 2,
            background: {
              type: 'linear-gradient',
              colors: [palette.barOkFrom, palette.verdigrisLt, palette.gold],
              start: { x: 0, y: 0 },
              end: { x: 1, y: 0 },
            },
          }}
        />
        <Text color={palette.inkSoft} fontSize={14} lineHeight={20} layout={{ marginTop: 20 }} numberOfLines={1} iosRenderer="core-text">
          Opening your records…
        </Text>
      </View>
    </View>
  )
}
