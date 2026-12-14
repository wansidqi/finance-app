import { useMemo, useRef, useState } from "react";
import { TapGestureRecognizer, Text, View } from "nitro-ui-renderer";
import { haptic } from "../../constants/motion";
import { palette } from "../../constants/palette";
import { pickDate } from "../../platform/date-picker";
import { fontSansRegular } from "../../theme/fonts";
import { fieldBoxLayout, fieldBoxStyle, fieldLabelText, hintText } from "./field-styles";
import { SilverIcon } from "./silver-icon";

type Props = {
  /** Optional: mobile's DateField has no label (the liability detail reminder edit uses the bare field). */
  label?: string;
  /** Current date as YYYY-MM-DD ("" when unset). */
  value: string;
  onChange: (iso: string) => void;
  /** Shown when no valid date is set. */
  placeholder?: string;
  hint?: string;
  disabled?: boolean;
};

/** "2026-12-12" -> "12 Dec 2026" (mobile DateField's en-GB display), or null when not a real day. */
function formatDisplay(iso: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  if (!m) return null;
  const date = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  if (
    date.getUTCFullYear() !== Number(m[1]) ||
    date.getUTCMonth() !== Number(m[2]) - 1 ||
    date.getUTCDate() !== Number(m[3])
  ) {
    return null;
  }
  return date.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });
}

/**
 * Tappable date row in the shared AmountField/Dropdown field look:
 * opens the platform's native picker (see platform/date-picker.ts)
 * and reports the picked day back as YYYY-MM-DD. Cancelling leaves
 * the value untouched. Port of mobile's DateField, minus its
 * min/max/accent props (no call site needs them yet).
 */
export function DateField({ label, value, onChange, placeholder = "Select date", hint, disabled = false }: Props) {
  const [picking, setPicking] = useState(false);
  const display = formatDisplay(value);

  const latest = useRef({ value, onChange, disabled });
  latest.current = { value, onChange, disabled };
  const pickingRef = useRef(false);

  const tap = useMemo(() => {
    const recognizer = new TapGestureRecognizer();
    recognizer.onTap = () => {
      const { value: current, onChange: emit, disabled: isDisabled } = latest.current;
      if (isDisabled || pickingRef.current) return;
      haptic.select();
      pickingRef.current = true;
      setPicking(true);
      pickDate(formatDisplay(current) ? current : undefined)
        .then((picked) => {
          if (picked) emit(picked);
        })
        .catch(() => {
          // No screen / already open: leave the field as it was.
        })
        .finally(() => {
          pickingRef.current = false;
          setPicking(false);
        });
    };
    return recognizer;
  }, []);

  const inactive = disabled || picking;

  return (
    <View>
      {label ? <Text {...fieldLabelText()}>{label}</Text> : null}
      <View
        layout={{ ...fieldBoxLayout(), justifyContent: "space-between" }}
        style={{ ...fieldBoxStyle(), opacity: inactive ? 0.5 : 1 }}
        gestureRecognizers={[tap]}
      >
        <View layout={{ flexDirection: "row", alignItems: "center", flex: 1 }}>
          <SilverIcon name="calendar-outline" size={18} color={palette.gold} />
          <Text
            font={fontSansRegular}
            fontSize={16}
            lineHeight={22}
            color={display ? palette.ink : palette.inkFaint}
            numberOfLines={1}
            layout={{ flex: 1, marginLeft: 10 }}
          >
            {display ?? (value.trim() ? value : placeholder)}
          </Text>
        </View>
        <SilverIcon name="chevron-down" size={18} color={palette.inkFaint} />
      </View>
      {hint ? <Text {...hintText()}>{hint}</Text> : null}
    </View>
  );
}
