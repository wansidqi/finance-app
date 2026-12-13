import { useMemo, useRef, useState } from 'react'
import { ScrollView, ScrollViewContent, TapGestureRecognizer, Text, TextInput, View } from 'nitro-ui-renderer'
import { useAtom, useSetAtom } from 'jotai'
import { Plate } from '../components/silver/plate'
import { ScreenFrame } from '../components/silver/screen-frame'
import { SilverButton } from '../components/silver/silver-button'
import { fieldBoxLayout, fieldBoxStyle, fieldLabelText, hintText } from '../components/silver/field-styles'
import { CONTENT_INSET, palette } from '../constants/palette'
import { haptic } from '../constants/motion'
import {
  applyPalette,
  buildCustomColors,
  syncCssVariables,
  DEFAULT_CUSTOM,
  type CustomTheme,
} from '../constants/themes'
import { goBack } from '../hooks/use-destination-nav'
import { transitionTheme } from '../constants/theme-transition'
import { pickColor } from '../platform/color-picker'
import { setThemeSettings } from '../local/ui-settings-service'
import { customThemeAtom, themeIdAtom, themeReopen } from '../state/theme.state'

// Custom colours editor (mobile app/theme-custom.tsx port). Four draft colours
// (background / accent / vein / text) feed a live preview; nothing is applied
// to the app palette or persisted until "Use these colors" is tapped.
// Tapping a row's swatch opens the native colour picker (src/platform/
// color-picker.ts) seeded with that field's draft value; the hex TextInput
// below remains as a typed fallback for the selected row.
// Apply is wrapped in transitionTheme (mobile parity): veil in at the
// draft's ground colour, persist/palette/atom swap while opaque, veil out.

const FIELDS: { key: keyof CustomTheme; label: string; hint: string }[] = [
  { key: 'background', label: 'Background', hint: 'Screens and cards are tinted from this' },
  { key: 'accent', label: 'Accent', hint: 'Buttons, bars and highlights' },
  { key: 'vein', label: 'Line & icon', hint: 'Borders and icon colour' },
  { key: 'text', label: 'Text', hint: 'Main text; softer greys are derived' },
]

const HEX_RE = /^#[0-9a-fA-F]{6}$/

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
      {divider ? <View layout={{ height: 1, marginHorizontal: 2 }} style={{ background: palette.hairlineSoft }} /> : null}
      <View
        layout={{ minHeight: 56, flexDirection: 'row', alignItems: 'center', paddingVertical: 10, gap: 12 }}
        gestureRecognizers={[tap]}
      >
        <View
          layout={{ width: 36, height: 36, borderWidth: active ? 3 : 1 }}
          style={{ background: value, borderColor: active ? '#ffffff' : 'rgba(255,255,255,0.35)', cornerRadius: 12 }}
          gestureRecognizers={[swatchTap]}
        />
        <View layout={{ flex: 1 }}>
          <Text color={palette.inkBright} fontSize={15} fontWeight="semibold" numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
            {label}
          </Text>
          <Text color={palette.inkSoft} fontSize={12} layout={{ marginTop: 2 }} numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
            {hint}
          </Text>
        </View>
        <Text color={palette.inkSoft} fontSize={13} numberOfLines={1} iosRenderer="core-text">
          {value}
        </Text>
      </View>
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
  // Bumped on reset so the uncontrolled hex input remounts with DEFAULT_CUSTOM.
  const [inputNonce, setInputNonce] = useState(0)
  const pickerBusy = useRef(false)

  // Preview shades are derived from the draft (mobile parity) — the live app
  // palette is only mutated on apply, so invalid/in-flight edits can't break
  // the rest of the app.
  const c = buildCustomColors(draft)
  const editingField = FIELDS.find((f) => f.key === editing) ?? FIELDS[0]

  const onHexChanged = (text: string) => {
    const trimmed = text.trim()
    if (HEX_RE.test(trimmed)) {
      setHexError(false)
      const normalized = trimmed.toLowerCase()
      setDraft((d) => ({ ...d, [editing]: normalized }))
    } else {
      // Invalid intermediate text stays in the field only; draft/preview keep
      // the last valid colour.
      setHexError(true)
    }
  }

  // Opens the native picker seeded with the field's current draft colour.
  // On a pick, updates the draft and bumps the nonce so the uncontrolled
  // hex input remounts showing the new value (same sync reset() uses).
  // A cancel (null) leaves draft and hex text untouched.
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
      // The app-root remount on theme change resets navigation; the root
      // reopens this screen (same flow as ThemeScreen / mobile).
      themeReopen.pending = true
      setCustomAtom(draft)
      setThemeIdAtom('custom')
    })
  }

  return (
    <ScreenFrame title="Custom colours" onBack={() => goBack()} dock={false}>
      <ScrollView layout={{ flex: 1 }}>
        <ScrollViewContent layout={{ paddingHorizontal: CONTENT_INSET, paddingTop: 8, paddingBottom: 40 }}>
          {/* Live preview of the draft, coloured from `draft` inline styles
              (derived shades via buildCustomColors) — never the live palette. */}
          <View
            layout={{ borderWidth: 1, padding: 14 }}
            style={{ background: draft.background, borderColor: draft.vein, cornerRadius: 16 }}
          >
            <View layout={{ padding: 12, gap: 6 }} style={{ background: c.plate, cornerRadius: 12 }}>
              <Text color={draft.text} fontSize={16} fontWeight="semibold" numberOfLines={1} iosRenderer="core-text">
                Preview
              </Text>
              <Text color={c.inkSoft} fontSize={13} numberOfLines={1}>
                This is how cards and text will look.
              </Text>
              <View layout={{ height: 2, marginTop: 2 }} style={{ background: draft.vein }} />
              <View layout={{ height: 8, marginTop: 6, overflow: 'hidden' }} style={{ background: c.plateHi, cornerRadius: 4 }}>
                <View layout={{ width: '62%', height: 8 }} style={{ background: draft.accent }} />
              </View>
              <View layout={{ flexDirection: 'row', gap: 8, marginTop: 4 }}>
                <View layout={{ paddingHorizontal: 14, paddingVertical: 8 }} style={{ background: draft.accent, cornerRadius: 10 }}>
                  <Text color={draft.background} fontSize={14} fontWeight="semibold" numberOfLines={1}>
                    Button
                  </Text>
                </View>
                <View
                  layout={{ borderWidth: 1, paddingHorizontal: 14, paddingVertical: 8 }}
                  style={{ borderColor: draft.vein, cornerRadius: 10 }}
                >
                  <Text color={c.verdigrisLt} fontSize={14} fontWeight="semibold" numberOfLines={1}>
                    Outline
                  </Text>
                </View>
              </View>
            </View>
          </View>

          <View layout={{ marginTop: 24 }}>
            <Plate padded={false} layout={{ paddingHorizontal: 16, paddingVertical: 4 }}>
              {FIELDS.map((f, i) => (
                <ColorRow
                  key={f.key}
                  fieldKey={f.key}
                  label={f.label}
                  hint={f.hint}
                  value={draft[f.key]}
                  active={editing === f.key}
                  divider={i > 0}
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

          {/* Hex entry for the selected row. Uncontrolled (defaultValue +
              onTextChanged); keyed by field+nonce so switching rows or
              resetting remounts it with the draft value. */}
          <View layout={{ marginTop: 16 }}>
            <Plate padded={false} layout={{ paddingHorizontal: 16, paddingVertical: 14 }}>
              <Text {...fieldLabelText()}>{editingField.label} hex</Text>
              <View layout={fieldBoxLayout()} style={fieldBoxStyle()}>
                <TextInput
                  key={`${editing}-${inputNonce}`}
                  defaultValue={draft[editing]}
                  placeholder="#2a9aa0"
                  layout={{ flex: 1 }}
                  onTextChanged={(change) => onHexChanged(change.text)}
                />
              </View>
              {hexError ? (
                <Text color={palette.ember} fontSize={12} lineHeight={16} layout={{ marginTop: 6 }}>
                  Use a #RRGGBB colour, e.g. #2a9aa0
                </Text>
              ) : (
                <Text {...hintText()}>Tap the swatch to pick a colour, or type six hex digits after #.</Text>
              )}
            </Plate>
          </View>

          <View layout={{ marginTop: 24, gap: 12 }}>
            <SilverButton label="Use these colors" variant="primary" full onPress={apply} />
            <SilverButton label="Reset to default" variant="secondary" full onPress={reset} />
          </View>
        </ScrollViewContent>
      </ScrollView>
    </ScreenFrame>
  )
}
