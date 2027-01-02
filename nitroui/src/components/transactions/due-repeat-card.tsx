import { useMemo, useRef, useState } from 'react'
import { TapGestureRecognizer, View } from 'nitro-ui-renderer'
import { AppText } from '../silver/app-text'
import { SilverIcon } from '../silver/silver-icon'
import { MoneyInput } from '../silver/money-input'
import { palette } from '../../constants/palette'
import { haptic } from '../../constants/motion'
import { round2 } from '../../local/money'
import { useUpdateRepeat } from '../../services/recurring'

export type DueRepeatCardProps = {
  id: number
  title: string
  detailLine: string
  /** Preformatted signed label for view mode, e.g. "+RM0.81" (ignored while editing). */
  amountLabel: string
  /** Raw positive magnitude used to seed the editor. */
  amount: number
  /** '+' | '−' | '' prefix shown inside the editor. */
  sign: string
  masked: boolean
  maskedLabel: string
  /** 'day' | 'week' | 'month' */
  unit: string
  waiting: number
  busy: boolean
  /** Home passes 'Working…'; DueSheet passes '…'. */
  busyText?: string
  onRecord: (id: number) => void
  onSkip: (id: number, all?: boolean) => void
}

/** TapGestureRecognizer bound to a ref holding the latest callback (monthly-checklist pattern). */
function useTap(onTap: () => void) {
  const latest = useRef(onTap)
  latest.current = onTap
  return useMemo(() => {
    const recognizer = new TapGestureRecognizer()
    recognizer.onTap = () => latest.current()
    return recognizer
  }, [])
}

/** Plain decimal seed for the uncontrolled MoneyInput ("0.81", "1500"). */
function seedDraft(amount: number): string {
  return Number.isFinite(amount) ? String(amount) : ''
}

/**
 * The inner content of a Due repeat row: title/detail + an amount that can be
 * corrected inline (daily earnings vary, so the stored repeat amount is only a
 * default), followed by the Record / Skip actions. Both the Home Due card and
 * the Transactions "Due repeats" sheet render this so the behaviour stays in
 * one place. Parents keep their own outer wrapper, padding and divider.
 *
 * Save errors render INLINE (not via ErrorModal): this card sits inside a
 * clipped Plate / Sheet scroll view, where an absolute-fill modal would be
 * constrained to that subtree. An inline note keeps the editor open and the
 * failure visible exactly where the user is editing.
 */
export function DueRepeatCard({
  id,
  title,
  detailLine,
  amountLabel,
  amount,
  sign,
  masked,
  maskedLabel,
  unit,
  waiting,
  busy,
  busyText = 'Working…',
  onRecord,
  onSkip,
}: DueRepeatCardProps) {
  const { mutateAsync: updateRepeat } = useUpdateRepeat()

  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(() => seedDraft(amount))
  const [saving, setSaving] = useState(false)
  const [invalid, setInvalid] = useState(false)
  const [errorText, setErrorText] = useState<string | null>(null)
  // Synchronous guard: state updates from a rapid second tap have not flushed yet.
  const savingRef = useRef(false)

  const beginEdit = () => {
    if (busy || savingRef.current) return
    haptic.select()
    setDraft(seedDraft(amount))
    setInvalid(false)
    setErrorText(null)
    setEditing(true)
  }

  const cancelEdit = () => {
    if (savingRef.current) return
    setEditing(false)
    setDraft(seedDraft(amount))
    setInvalid(false)
    setErrorText(null)
  }

  /**
   * Persists the draft when it changed. Returns true when the caller may proceed
   * (saved, or no-op because the value matched); false when the input was invalid
   * or the PATCH failed (editor stays open).
   */
  const commitAmount = async (): Promise<boolean> => {
    if (savingRef.current) return false
    const value = Number(draft)
    if (!Number.isFinite(value) || value <= 0) {
      haptic.error()
      setInvalid(true)
      return false
    }
    setInvalid(false)
    setErrorText(null)
    if (round2(value) === round2(amount)) {
      setEditing(false)
      return true
    }
    savingRef.current = true
    setSaving(true)
    try {
      await updateRepeat({ id, patch: { amount: round2(value) } })
      haptic.success()
      setEditing(false)
      return true
    } catch {
      haptic.error()
      setErrorText("Couldn't save the amount. Check the connection and try again.")
      return false
    } finally {
      savingRef.current = false
      setSaving(false)
    }
  }

  const handleRecord = async () => {
    if (busy || savingRef.current) return
    if (editing) {
      const ok = await commitAmount()
      if (!ok) return
    }
    onRecord(id)
  }

  const handleSkip = (all?: boolean) => {
    if (busy || savingRef.current) return
    // Skip discards any uncommitted edit, then runs the parent's skip action.
    if (editing) {
      setEditing(false)
      setDraft(seedDraft(amount))
      setInvalid(false)
      setErrorText(null)
    }
    onSkip(id, all)
  }

  const editTap = useTap(() => beginEdit())
  const confirmTap = useTap(() => {
    void commitAmount()
  })
  const cancelTap = useTap(() => cancelEdit())
  const recordTap = useTap(() => {
    void handleRecord()
  })
  const skipTap = useTap(() => handleSkip(false))
  const skipAllTap = useTap(() => handleSkip(true))

  return (
    <>
      <View layout={{ flexDirection: 'row', alignItems: 'flex-start' }}>
        <View layout={{ flex: 1, paddingRight: 16 }}>
          <AppText
            fontWeight="semibold"
            fontSize={15}
            lineHeight={20}
            color={palette.ink}
            numberOfLines={1}
            ellipsizeMode="tail"
            iosRenderer="core-text"
          >
            {title}
          </AppText>
          <AppText
            fontSize={13}
            lineHeight={20}
            color={palette.inkSoft}
            layout={{ marginTop: 2 }}
            numberOfLines={1}
            ellipsizeMode="tail"
            iosRenderer="core-text"
          >
            {detailLine}
          </AppText>
        </View>

        {masked ? (
          <AppText
            fontWeight="semibold"
            fontSize={15}
            lineHeight={20}
            color={palette.ink}
            numberOfLines={1}
            iosRenderer="core-text"
          >
            {maskedLabel}
          </AppText>
        ) : editing ? (
          <View layout={{ flexDirection: 'row', alignItems: 'center' }}>
            {sign ? (
              <AppText
                fontWeight="semibold"
                fontSize={15}
                lineHeight={20}
                color={palette.ink}
                layout={{ marginRight: 4 }}
                numberOfLines={1}
                iosRenderer="core-text"
              >
                {sign}
              </AppText>
            ) : null}
            <View
              layout={{
                height: 40,
                minWidth: 96,
                paddingHorizontal: 10,
                flexDirection: 'row',
                alignItems: 'center',
                borderWidth: 1,
              }}
              style={{
                background: palette.ground,
                borderColor: invalid ? palette.ember : palette.inkSoft,
                cornerRadius: 10,
              }}
            >
              <MoneyInput
                value={draft}
                onChangeText={(text) => {
                  setDraft(text)
                  if (invalid) setInvalid(false)
                  if (errorText) setErrorText(null)
                }}
                editable={!saving}
                placeholder="0.00"
                layout={{ flex: 1, minWidth: 64 }}
              />
            </View>
            <View
              layout={{ width: 40, height: 44, alignItems: 'center', justifyContent: 'center' }}
              isUserInteractionEnabled={!saving}
              gestureRecognizers={[confirmTap]}
            >
              <SilverIcon name="checkmark" size={20} color={saving ? palette.inkFaint : palette.verdigrisLt} />
            </View>
            <View
              layout={{ width: 40, height: 44, alignItems: 'center', justifyContent: 'center' }}
              isUserInteractionEnabled={!saving}
              gestureRecognizers={[cancelTap]}
            >
              <SilverIcon name="close" size={18} color={palette.inkSoft} />
            </View>
          </View>
        ) : (
          // 44pt-tall hit target via negative vertical margins: the margin box
          // stays 20pt (the text line), so the amount keeps its exact top alignment.
          <View
            layout={{
              flexDirection: 'row',
              alignItems: 'center',
              minHeight: 44,
              marginTop: -12,
              marginBottom: -12,
            }}
            gestureRecognizers={[editTap]}
          >
            <AppText
              fontWeight="semibold"
              fontSize={15}
              lineHeight={20}
              color={palette.ink}
              numberOfLines={1}
              iosRenderer="core-text"
            >
              {amountLabel}
            </AppText>
            <View layout={{ marginLeft: 5 }}>
              <SilverIcon name="pencil" size={12} color={palette.inkFaint} />
            </View>
          </View>
        )}
      </View>

      <View layout={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8 }}>
        {busy ? (
          <View layout={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 8 }}>
            <AppText
              fontWeight="semibold"
              fontSize={14}
              lineHeight={20}
              color={palette.verdigrisLt}
              numberOfLines={1}
              iosRenderer="core-text"
            >
              {busyText}
            </AppText>
          </View>
        ) : (
          <>
            <View
              layout={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 16 }}
              style={{ background: palette.verdigris, cornerRadius: 999, opacity: saving ? 0.7 : 1 }}
              isUserInteractionEnabled={!saving}
              gestureRecognizers={[recordTap]}
            >
              <AppText
                fontWeight="semibold"
                fontSize={14}
                lineHeight={20}
                color={palette.inkBright}
                numberOfLines={1}
                iosRenderer="core-text"
              >
                {saving ? 'Saving…' : 'Record'}
              </AppText>
            </View>
            <View
              layout={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 12 }}
              isUserInteractionEnabled={!saving}
              gestureRecognizers={[skipTap]}
            >
              <AppText
                fontSize={14}
                lineHeight={20}
                color={palette.inkSoft}
                numberOfLines={1}
                iosRenderer="core-text"
              >
                {`Skip this ${unit}`}
              </AppText>
            </View>
            {waiting > 1 ? (
              <View
                layout={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 8 }}
                isUserInteractionEnabled={!saving}
                gestureRecognizers={[skipAllTap]}
              >
                <AppText
                  fontSize={14}
                  lineHeight={20}
                  color={palette.inkSoft}
                  numberOfLines={1}
                  iosRenderer="core-text"
                >
                  {`Skip all ${waiting}`}
                </AppText>
              </View>
            ) : null}
          </>
        )}
      </View>

      {errorText ? (
        <View
          layout={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 6,
            marginTop: 6,
            paddingHorizontal: 2,
          }}
        >
          <SilverIcon name="alert-circle-outline" size={14} color={palette.ember} />
          <AppText
            fontSize={12}
            lineHeight={16}
            color={palette.ember}
            layout={{ flex: 1, minWidth: 0 }}
            numberOfLines={3}
          >
            {errorText}
          </AppText>
        </View>
      ) : null}
    </>
  )
}
