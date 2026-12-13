import { useMemo, useRef, useState } from "react";
import { TapGestureRecognizer, View } from "nitro-ui-renderer";
import { haptic } from "../../constants/motion";
import { palette } from "../../constants/palette";
import { isValidIsoDate, pickDate } from "../../platform/date-picker";
import { AppText } from "../silver/app-text";
import { fieldBoxLayout, fieldBoxStyle } from "../silver/field-styles";
import { SilverIcon } from "../silver/silver-icon";

// The expiry block of mobile's add/edit document sheets: a label row with an
// On/None pill switch at the right (min-h-[44px] touch zone around the pill),
// and — only while on — mobile DateField's bare field box (calendar icon in
// verdigrisLt, 15/20 date text, chevron-down). The shared silver DateField
// always renders its own label, so the bare field is replicated here over
// platform pickDate to keep mobile's geometry (no double label, no extra
// label line). Values are ISO YYYY-MM-DD strings ("" = unset).

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;

/** Today's local calendar day as YYYY-MM-DD (mobile seeds the picker with it when the toggle flips on). */
export function todayIsoLocal(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** "2026-01-05" -> "05 Jan 2026" (mobile DateField's en-GB 2-digit display); "" -> "Select date". */
function formatDisplay(iso: string): string {
  if (!iso.trim()) return "Select date";
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  if (!match) return iso;
  const month = MONTHS[Number(match[2]) - 1];
  return month ? `${match[3]} ${month} ${match[1]}` : iso;
}

export function ExpiryToggleRow({
  hasExpiry,
  onToggle,
  disabled = false,
}: {
  hasExpiry: boolean;
  onToggle: () => void;
  disabled?: boolean;
}) {
  const latest = useRef({ onToggle, disabled });
  latest.current = { onToggle, disabled };
  const tap = useMemo(() => {
    const recognizer = new TapGestureRecognizer();
    recognizer.onTap = () => {
      if (latest.current.disabled) return;
      latest.current.onToggle();
    };
    return recognizer;
  }, []);

  return (
    <View layout={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 4 }}>
      <AppText color={palette.inkSoft} fontWeight="semibold" fontSize={12} lineHeight={16} numberOfLines={1}>
        Expiry Date
      </AppText>
      <View
        layout={{ minHeight: 44, justifyContent: "center" }}
        style={{ opacity: disabled ? 0.5 : 1 }}
        gestureRecognizers={[tap]}
      >
        <View
          layout={{ borderWidth: 1, paddingHorizontal: 16, paddingVertical: 4 }}
          style={{
            background: hasExpiry ? palette.verdigrisDeep : "transparent",
            borderColor: hasExpiry ? palette.gold : palette.verdigrisDeep,
            cornerRadius: 999,
          }}
        >
          <AppText
            color={hasExpiry ? palette.inkBright : palette.ink}
            fontWeight="semibold"
            fontSize={14}
            lineHeight={20}
            numberOfLines={1}
          >
            {hasExpiry ? "On" : "None"}
          </AppText>
        </View>
      </View>
    </View>
  );
}

export function ExpiryDateField({
  value,
  onChange,
  disabled = false,
}: {
  value: string;
  onChange: (iso: string) => void;
  disabled?: boolean;
}) {
  const [picking, setPicking] = useState(false);
  const pickingRef = useRef(false);
  const latest = useRef({ value, onChange, disabled });
  latest.current = { value, onChange, disabled };

  const tap = useMemo(() => {
    const recognizer = new TapGestureRecognizer();
    recognizer.onTap = () => {
      const { value: current, onChange: emit, disabled: isDisabled } = latest.current;
      if (isDisabled || pickingRef.current) return;
      haptic.select();
      pickingRef.current = true;
      setPicking(true);
      pickDate(isValidIsoDate(current) ? current : undefined)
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
  const hasValue = value.trim().length > 0;

  return (
    <View
      layout={{ ...fieldBoxLayout(), justifyContent: "space-between" }}
      style={{ ...fieldBoxStyle(), opacity: inactive ? 0.5 : 1 }}
      gestureRecognizers={[tap]}
    >
      <View layout={{ flexDirection: "row", alignItems: "center", flex: 1 }}>
        <SilverIcon name="calendar-outline" size={17} color={palette.verdigrisLt} />
        <AppText
          color={hasValue ? palette.ink : palette.inkSoft}
          fontSize={15}
          lineHeight={20}
          numberOfLines={1}
          layout={{ flex: 1, marginLeft: 10 }}
        >
          {formatDisplay(value)}
        </AppText>
      </View>
      <SilverIcon name="chevron-down" size={15} color={palette.inkSoft} />
    </View>
  );
}
