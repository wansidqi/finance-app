import { useMemo, useRef, useState } from 'react'
import { ScrollView, ScrollViewContent, TapGestureRecognizer, TextInput, View } from 'nitro-ui-renderer'
import { useAtom, useSetAtom } from 'jotai'
import { AppText } from '../components/silver/app-text'
import { Plate } from '../components/silver/plate'
import { ScreenFrame } from '../components/silver/screen-frame'
import { SilverButton } from '../components/silver/silver-button'
import { errorText, fieldLabelText, hintText } from '../components/silver/field-styles'
import { CONTENT_INSET, palette } from '../constants/palette'
import { haptic } from '../constants/motion'
import {
  applyPalette,
  buildCustomColors,
  syncCssVariables,
  DEFAULT_CUSTOM,
  type CustomTheme,
} from '../constants/themes'
import { normalizeHex } from '../constants/color-utils'
import { goBack } from '../hooks/use-destination-nav'
import { transitionTheme } from '../constants/theme-transition'
import { pickColor } from '../platform/color-picker'
import { setThemeSettings } from '../local/ui-settings-service'
import { customThemeAtom, themeIdAtom, themeReopen } from '../state/theme.state'

// Pixel-exact port of mobile/app/theme-custom.tsx, with one renderer-forced
// adaptation: mobile's ColorPicker (draggable saturation square + hue strip
// + hex field, components/silver/color-picker.tsx) has no NitroUI equivalent
// — PanGestureRecognizer exposes only translation deltas, no touch location,
// so a drag surface cannot be built reliably. The hex field below keeps
// mobile's exact row geometry (44px swatch + min-height 44 field, ground
// fill, inkSoft border) and tapping the swatch opens the native colour
// picker (src/platform/color-picker.ts) seeded with the draft colour; the
// typed hex commits through normalizeHex exactly as mobile's field does
// (invalid intermediate text stays in the field only). Everything else —
// the hand-rolled preview (draft-derived colours c.*), field rows, apply
// order inside transitionTheme — is mobile verbatim, including the
// "Apply custom colours" label.

const FIELDS: { key: keyof CustomTheme; label: string; hint: string }[] = [
  { key: 'background', label: 'Background', hint: 'Screens and cards are tinted from this' },
  { key: 'accent', label: 'Accent', hint: 'Buttons, bars and highlights' },
  { key: 'vein', label: 'Line & icon', hint: 'Borders and icon colour' },
  { key: 'text', label: 'Text', hint: 'Main text; softer greys are derived' },
]

function ColorRow({
  fieldKey,
  label,
  hint,
  value,
  active,
  divider,
  onSelect,
  onPick,
}: {
  fieldKey: keyof CustomTheme
  label: string
  hint: string
  value: string
  active: boolean
  divider: boolean
  onSelect: (key: keyof CustomTheme) => void
  onPick: (key: keyof CustomTheme) => void
}) {
  const latest = useRef(onSelect)
  latest.current = onSelect
  const latestPick = useRef(onPick)
  latestPick.current = onPick
  const tap = useMemo(() => {
    const recognizer = new TapGestureRecognizer()
    recognizer.onTap = () => latest.current(fieldKey)
    return recognizer
  }, [fieldKey])
  const swatchTap = useMemo(() => {
    const recognizer = new TapGestureRecognizer()
    recognizer.onTap = () => latestPick.current(fieldKey)
    return recognizer
  }, [fieldKey])
  return (
    <>
      <View
        layout={{ minHeight: 56, flexDirection: 'row', alignItems: 'center', paddingVertical: 8, gap: 12 }}
        gestureRecognizers={[tap]}
      >
        <View
          layout={{ width: 36, height: 36, borderWidth: active ? 3 : 1 }}
          style={{ background: value, borderColor: active ? '#ffffff' : 'rgba(255,255,255,0.35)', cornerRadius: 12 }}
          gestureRecognizers={[swatchTap]}
        />
        <View layout={{ flex: 1 }}>
          <AppText color={palette.inkBright} fontSize={15} lineHeight={20} fontWeight="semibold" numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
            {label}
          </AppText>
          <AppText color={palette.inkSoft} fontSize={12} lineHeight={16} numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
            {hint}
          </AppText>
        </View>
        <AppText color={palette.inkSoft} fontSize={13} numberOfLines={1} iosRenderer="core-text">
          {value}
        </AppText>
      </View>
      {divider ? <View layout={{ height: 1 }} style={{ background: 'rgba(255,255,255,0.08)' }} /> : null}
    </>
  )
}

export function ThemeCustomScreen() {
  const [saved] = useAtom(customThemeAtom)
  const setCustomAtom = useSetAtom(customThemeAtom)
  const setThemeIdAtom = useSetAtom(themeIdAtom)
  const [draft, setDraft] = useState<CustomTheme>(saved)
  const [editing, setEditing] = useState<keyof CustomTheme>('background')
  const [hexError, setHexError] = useState(false)
  // Bumped on reset/pick so the uncontrolled hex input remounts with the draft.
  const [inputNonce, setInputNonce] = useState(0)
  const pickerBusy = useRef(false)

  // Preview uses the draft's own derived colours (mobile parity).
  const c = buildCustomColors(draft)
  const editingField = FIELDS.find((f) => f.key === editing) ?? FIELDS[0]

  const onHexChanged = (text: string) => {
    // Mobile's field commits only a normalizable hex; anything else stays
    // as typed. The error line is a NitroUI functional addition (mobile
    // gives no feedback) via the shared errorText style.
    const hex = normalizeHex(text)
    if (hex) {
      setHexError(false)
      setDraft((d) => ({ ...d, [editing]: hex }))
    } else {
      setHexError(true)
    }
  }

  // Opens the native picker seeded with the field's current draft colour.
  const openPicker = async (key: keyof CustomTheme) => {
    if (pickerBusy.current) return
    pickerBusy.current = true
    setEditing(key)
    setHexError(false)
    try {
      const picked = await pickColor(draft[key])
      if (picked !== null) {
        setDraft((d) => ({ ...d, [key]: picked }))
        setInputNonce((n) => n + 1)
      }
    } catch (err) {
      console.warn('Failed to pick colour', err)
    } finally {
      pickerBusy.current = false
    }
  }

  const reset = () => {
    setDraft(DEFAULT_CUSTOM)
    setHexError(false)
    setInputNonce((n) => n + 1)
  }

  const apply = () => {
    haptic.success()
    transitionTheme(c.ground, () => {
      try {
        setThemeSettings('custom', draft).catch((err) => console.warn('Failed to persist theme', err))
      } catch (err) {
        console.warn('Failed to persist theme', err)
      }
      applyPalette('custom', draft)
      syncCssVariables()
      themeReopen.pending = true
      setCustomAtom(draft)
      setThemeIdAtom('custom')
    })
  }

  return (
    <ScreenFrame title="Custom colours" onBack={() => goBack()} dock={false}>
      <ScrollView layout={{ flex: 1 }}>
        <ScrollViewContent layout={{ paddingHorizontal: CONTENT_INSET, paddingTop: 8, paddingBottom: 40 }}>
          {/* Live preview of the draft, hand-rolled styles exactly as mobile. */}
          <View
            layout={{ borderWidth: 1, padding: 14 }}
            style={{ background: c.ground, borderColor: c.goldDeep, cornerRadius: 16 }}
          >
            <View layout={{ padding: 12, gap: 6 }} style={{ background: c.plate, cornerRadius: 12 }}>
              <AppText color={c.inkBright} fontSize={16} fontWeight="semibold" numberOfLines={1} iosRenderer="core-text">
                Preview
              </AppText>
              <AppText color={c.inkSoft} fontSize={13} numberOfLines={1}>
                This is how cards and text will look.
              </AppText>
              <View layout={{ height: 8, overflow: 'hidden' }} style={{ background: c.plateHi, cornerRadius: 4 }}>
                <View layout={{ width: '62%', height: 8 }} style={{ background: c.verdigris }} />
              </View>
              <View layout={{ flexDirection: 'row', gap: 8, marginTop: 4 }}>
                <View layout={{ paddingHorizontal: 14, paddingVertical: 8 }} style={{ background: c.verdigris, cornerRadius: 10 }}>
                  <AppText color={c.ground} fontWeight="semibold" numberOfLines={1}>
                    Button
                  </AppText>
                </View>
                <View
                  layout={{ borderWidth: 1, paddingHorizontal: 14, paddingVertical: 8 }}
                  style={{ borderColor: c.gold, cornerRadius: 10 }}
                >
                  <AppText color={c.verdigrisLt} fontWeight="semibold" numberOfLines={1}>
                    Outline
                  </AppText>
                </View>
              </View>
            </View>
          </View>

          <View layout={{ marginTop: 24 }}>
            <Plate>
              {FIELDS.map((f, i) => (
                <ColorRow
                  key={f.key}
                  fieldKey={f.key}
                  label={f.label}
                  hint={f.hint}
                  value={draft[f.key]}
                  active={editing === f.key}
                  divider={i < FIELDS.length - 1}
                  onSelect={(key) => {
                    setEditing(key)
                    setHexError(false)
                  }}
                  onPick={(key) => {
                    void openPicker(key)
                  }}
                />
              ))}
            </Plate>
          </View>

          {/* Hex entry for the selected row, in mobile ColorPicker's hex-row
              geometry (44px colour swatch + min-height 44 ground field).
              Uncontrolled; keyed by field+nonce so switching rows, picking
              or resetting remounts it with the draft value. */}
          <View layout={{ marginTop: 16 }}>
            <Plate>
              <AppText {...fieldLabelText()}>{editingField.label} hex</AppText>
              <View layout={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <View
                  layout={{ width: 44, height: 44, borderWidth: 1 }}
                  style={{ background: draft[editing], borderColor: palette.hairline, cornerRadius: 12 }}
                />
                <View
                  layout={{ flex: 1, minHeight: 44, borderWidth: 1, paddingHorizontal: 12, justifyContent: 'center' }}
                  style={{ background: palette.ground, borderColor: palette.inkSoft, cornerRadius: 12 }}
                >
                  <TextInput
                    key={`${editing}-${inputNonce}`}
                    defaultValue={draft[editing]}
                    placeholder="#rrggbb"
                    layout={{ flex: 1 }}
                    onTextChanged={(change) => onHexChanged(change.text)}
                  />
                </View>
              </View>
              {hexError ? (
                <AppText {...errorText()}>Use a #RRGGBB colour, e.g. #2a9aa0</AppText>
              ) : (
                <AppText {...hintText()}>Tap the swatch to pick a colour, or type a hex code.</AppText>
              )}
            </Plate>
          </View>

          <View layout={{ marginTop: 24, gap: 12 }}>
            <SilverButton label="Apply custom colours" variant="primary" full onPress={apply} />
            <SilverButton label="Reset to default" variant="secondary" full onPress={reset} />
          </View>
        </ScrollViewContent>
      </ScrollView>
    </ScreenFrame>
  )
}
