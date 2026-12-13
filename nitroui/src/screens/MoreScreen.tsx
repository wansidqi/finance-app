import { useMemo, useRef } from 'react'
import { ScrollView, ScrollViewContent, TapGestureRecognizer, View } from 'nitro-ui-renderer'
import { atom, useAtom, useAtomValue } from 'jotai'
import { AppText } from '../components/silver/app-text'
import { IconButton } from '../components/silver/icon-button'
import { Plate } from '../components/silver/plate'
import { DOCK_CLEARANCE, ScreenFrame } from '../components/silver/screen-frame'
import { SilverIcon } from '../components/silver/silver-icon'
import { DESTINATIONS, type Destination } from '../constants/destinations'
import { haptic } from '../constants/motion'
import { CONTENT_INSET, palette } from '../constants/palette'
import { dockSlotsAtom } from '../state/dock.state'
import { navigationRef, useDestinationNav } from '../hooks/use-destination-nav'

// Pixel-exact port of mobile/components/silver/more-screen.tsx: list and
// grid modes exactly as shipped, in mobile's two hand-rolled row systems
// (list rows inside a Plate; grid tiles floating on the ground with their
// own 60px plate shadow — deliberately not unified into a shared row).
// A destination pinned to the bar drops out of its group, as mobile.

// Kept outside the component so the choice survives switching tabs.
const moreViewAtom = atom<'list' | 'grid'>('list')

type Row = { key: string; label: string; hint: string; icon: string; id: string }

/** Destination ids per group, in display order (mobile GROUPS verbatim). */
const GROUPS: { title: string; ids: string[] }[] = [
  { title: 'Zakat and tax', ids: ['zakat', 'tax', 'reminders'] },
  { title: 'Money', ids: ['home', 'activity', 'commitment', 'reports', 'goals'] },
  { title: 'Private and settings', ids: ['vault', 'backup', 'theme'] },
]

const CUSTOMIZE: Row = {
  key: 'customize',
  id: 'customize',
  label: 'Customize tab bar',
  hint: 'Choose and arrange the tab bar shortcuts',
  icon: 'options-outline',
}

const toRow = (d: Destination): Row => ({ key: d.id, id: d.id, label: d.label, hint: d.hint, icon: d.icon })

function pushDockSettings() {
  const nav = navigationRef.current
  if (!nav || (typeof nav.isReady === 'function' && !nav.isReady())) return
  if (typeof nav.dispatch === 'function') {
    nav.dispatch({ type: 'PUSH', payload: { name: 'DockSettings' } })
  } else {
    nav.navigate('DockSettings')
  }
}

export function MoreScreen() {
  const { open } = useDestinationNav()
  const slots = useAtomValue(dockSlotsAtom)
  const [view, setView] = useAtom(moreViewAtom)
  const grid = view === 'grid'

  const openRow = (row: Row) => {
    haptic.select()
    if (row.id === 'customize') pushDockSettings()
    else open(row.id)
  }

  const groups = GROUPS.map((g) => ({
    title: g.title,
    rows: g.ids
      .filter((id) => !slots.includes(id))
      .map((id) => DESTINATIONS.find((d) => d.id === id))
      .filter((d): d is Destination => !!d)
      .map(toRow),
  })).filter((g) => g.rows.length > 0)

  // Quick access: icons float straight on the ground, no enclosing box.
  const COLS = 3
  const renderTile = (row: Row | null, i: number) => {
    if (!row) return <View key={`pad-${i}`} layout={{ width: '33.333%' }} />
    return (
      <GridTile key={row.key} row={row} onOpen={openRow} />
    )
  }

  const renderGrid = (rows: Row[]) => {
    // Pad the last row so a short row keeps the same column alignment.
    const cells: (Row | null)[] = [...rows, ...Array((COLS - (rows.length % COLS)) % COLS).fill(null)]
    return <View layout={{ flexDirection: 'row', flexWrap: 'wrap' }}>{cells.map(renderTile)}</View>
  }

  const renderGroup = (rows: Row[]) =>
    grid ? renderGrid(rows) : (
      <Plate>
        {rows.map((r, n) => (
          <ListRow key={r.key} row={r} last={n === rows.length - 1} onOpen={openRow} />
        ))}
      </Plate>
    )

  return (
    <ScreenFrame
      title="More"
      right={
        <IconButton
          icon={grid ? 'list-outline' : 'grid-outline'}
          label={grid ? 'Switch to list view' : 'Switch to quick access grid'}
          onPress={() => setView(grid ? 'list' : 'grid')}
        />
      }
    >
      <ScrollView layout={{ flex: 1 }}>
        <ScrollViewContent layout={{ paddingHorizontal: CONTENT_INSET, paddingTop: 8, paddingBottom: DOCK_CLEARANCE }}>
          {grid ? (
            // Quick access: one flat grid, no categories.
            renderGroup([...groups.flatMap((g) => g.rows), CUSTOMIZE])
          ) : (
            <>
              {groups.map((g, i) => (
                <View key={g.title}>
                  <AppText
                    color={palette.inkBright}
                    fontWeight="semibold"
                    fontSize={17}
                    lineHeight={24}
                    layout={{ marginBottom: 12, marginTop: i === 0 ? 0 : 28 }}
                    numberOfLines={1}
                    iosRenderer="core-text"
                  >
                    {g.title}
                  </AppText>
                  {renderGroup(g.rows)}
                </View>
              ))}

              <AppText
                color={palette.inkBright}
                fontWeight="semibold"
                fontSize={17}
                lineHeight={24}
                layout={{ marginBottom: 12, marginTop: 28 }}
                numberOfLines={1}
                iosRenderer="core-text"
              >
                Tab bar
              </AppText>
              {renderGroup([CUSTOMIZE])}
            </>
          )}
        </ScrollViewContent>
      </ScrollView>
    </ScreenFrame>
  )
}

/** Mobile's grid tile: 60x60 plate with its own shadow floating on the ground. */
function GridTile({ row, onOpen }: { row: Row; onOpen: (row: Row) => void }) {
  const latest = useRef(onOpen)
  latest.current = onOpen
  const tap = useMemo(() => {
    const recognizer = new TapGestureRecognizer()
    recognizer.onTap = () => latest.current(row)
    return recognizer
  }, [row])
  return (
    <View
      layout={{ width: '33.333%', alignItems: 'center', gap: 10, paddingVertical: 14, paddingHorizontal: 4 }}
      gestureRecognizers={[tap]}
    >
      <View
        layout={{ width: 60, height: 60, alignItems: 'center', justifyContent: 'center', borderWidth: 1 }}
        style={{
          background: palette.plate,
          borderColor: palette.hairlineSoft,
          cornerRadius: 20,
          boxShadow: [{ offsetX: 0, offsetY: 6, blurRadius: 10, color: 'rgba(0,0,0,0.35)' }],
        }}
      >
        <SilverIcon name={row.icon} size={28} color={palette.verdigrisLt} />
      </View>
      <AppText
        color={palette.inkBright}
        fontWeight="medium"
        fontSize={13}
        lineHeight={17}
        textAlign="center"
        numberOfLines={2}
      >
        {row.label}
      </AppText>
    </View>
  )
}

/** Mobile's list row: ground icon chip, label + hint, chevron; hairline between rows. */
function ListRow({ row, last, onOpen }: { row: Row; last: boolean; onOpen: (row: Row) => void }) {
  const latest = useRef(onOpen)
  latest.current = onOpen
  const tap = useMemo(() => {
    const recognizer = new TapGestureRecognizer()
    recognizer.onTap = () => latest.current(row)
    return recognizer
  }, [row])
  return (
    <View>
      <View
        layout={{ minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 10 }}
        gestureRecognizers={[tap]}
      >
        <View
          layout={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }}
          style={{ background: palette.ground, cornerRadius: 12 }}
        >
          <SilverIcon name={row.icon} size={20} color={palette.verdigrisLt} />
        </View>
        <View layout={{ flex: 1 }}>
          <AppText color={palette.inkBright} fontWeight="semibold" fontSize={15} lineHeight={20} numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
            {row.label}
          </AppText>
          <AppText color={palette.inkSoft} fontSize={12} lineHeight={16} numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
            {row.hint}
          </AppText>
        </View>
        <SilverIcon name="chevron-forward" size={18} color={palette.inkSoft} />
      </View>
      {last ? null : <View layout={{ height: 1 }} style={{ background: palette.hairlineSoft }} />}
    </View>
  )
}
