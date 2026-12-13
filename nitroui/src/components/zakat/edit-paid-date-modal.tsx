import { useEffect, useMemo, useRef, useState } from "react";
import { TapGestureRecognizer, View } from "nitro-ui-renderer";
import { haptic } from "../../constants/motion";
import { palette } from "../../constants/palette";
import { isValidIsoDate, pickDate } from "../../platform/date-picker";
import { AppText } from "../silver/app-text";
import { fieldBoxLayout, fieldBoxStyle } from "../silver/field-styles";
import { Sheet } from "../silver/sheet";
import { SheetHost } from "../silver/sheet-host";
import { SilverButton } from "../silver/silver-button";
import { SilverIcon } from "../silver/silver-icon";
import { todayIsoDate } from "./pay-zakat-sheet";

// Port of mobile/components/zakat/edit-paid-date-modal.tsx, used twice in
// mobile: for the last-paid date (default wording) and for the haul start
// (titleSuffix "haul start", pencil on the expanded row's Haul start line).
// Mobile wraps Sheet in a slide Modal; nitro uses SheetHost + Sheet, the
// sheet pattern (hardware Back closes via SheetHost's interceptor, mobile's
// onRequestClose).
//
// The date field is hand-rolled bare (no label) to match mobile's modal
// exactly: mobile's DateField renders only the box, while nitro's silver
// DateField always renders a label line. Geometry below is mobile's
// DateField (calendar icon 17 in the passed accent, 15/20 text, chevron
// 15 inkSoft) on the shared field box. Two renderer limits vs mobile:
// - maximumDate=today() cannot be enforced: platform/date-picker's
//   pickDate has no min/max (same gap as silver DateField).
// - Mobile emits a full UTC-midnight ISO timestamp (calendarDateToIso);
//   kept here so onConfirm matches mobile's contract exactly. The server
//   parses both forms (scriptc zakat.service toMs), and mobile ships this.

interface EditPaidDateModalProps {
  visible: boolean;
  category: string;
  initialDate: string | null;
  onCancel: () => void;
  onConfirm: (isoDate: string) => void;
  isLoading?: boolean;
  /** Sheet title after the category name. Defaults to the last-paid wording. */
  titleSuffix?: string;
  subtitle?: string;
}

/** ISO timestamp -> its YYYY-MM-DD day, or today when absent/unrecognised. */
function toDay(iso: string | null): string {
  const day = iso ? iso.slice(0, 10) : "";
  return isValidIsoDate(day) ? day : todayIsoDate();
}

/** "2026-12-13" -> "13 Dec 2026" (mobile DateField's en-GB 2-digit display). */
function formatDisplay(day: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!m) return "Select date";
  const date = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  if (date.getUTCFullYear() !== Number(m[1]) || date.getUTCMonth() !== Number(m[2]) - 1 || date.getUTCDate() !== Number(m[3])) {
    return "Select date";
  }
  return date.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });
}

/** Mobile's calendarDateToIso: the picked day as a UTC-midnight ISO timestamp. */
function dayToIso(day: string): string {
  return `${isValidIsoDate(day) ? day : todayIsoDate()}T00:00:00.000Z`;
}

/** Bare tappable date box (mobile DateField without a label). */
function BareDateField({ value, onChange, disabled }: { value: string; onChange: (iso: string) => void; disabled?: boolean }) {
  const [picking, setPicking] = useState(false);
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

  const inactive = !!disabled || picking;

  return (
    <View
      layout={{ ...fieldBoxLayout(), justifyContent: "space-between" }}
      style={{ ...fieldBoxStyle(), opacity: inactive ? 0.5 : 1 }}
      gestureRecognizers={[tap]}
    >
      <View layout={{ flexDirection: "row", alignItems: "center", flex: 1 }}>
        <SilverIcon name="calendar-outline" size={17} color={palette.verdigrisLt} />
        <AppText color={palette.ink} fontSize={15} lineHeight={20} numberOfLines={1} iosRenderer="core-text" layout={{ flex: 1, marginLeft: 10 }}>
          {formatDisplay(value)}
        </AppText>
      </View>
      <SilverIcon name="chevron-down" size={15} color={palette.inkSoft} />
    </View>
  );
}

export function EditPaidDateModal({
  visible,
  category,
  initialDate,
  onCancel,
  onConfirm,
  isLoading = false,
  titleSuffix = "last paid date",
  subtitle = "Record when zakat was actually paid, even if it was a while ago. This resets the haul cycle from this date.",
}: EditPaidDateModalProps) {
  const [date, setDate] = useState(todayIsoDate());

  useEffect(() => {
    if (!visible) return;
    setDate(toDay(initialDate));
  }, [visible, initialDate]);

  const handleConfirm = () => {
    onConfirm(dayToIso(date));
  };

  return (
    <SheetHost visible={visible} onClose={onCancel}>
      <Sheet title={`${category} — ${titleSuffix}`} subtitle={subtitle} onClose={onCancel}>
        <BareDateField value={date} onChange={setDate} disabled={isLoading} />

        <View layout={{ marginTop: 24, gap: 12 }}>
          <SilverButton label={isLoading ? "Saving…" : "Save"} variant="primary" full disabled={isLoading} onPress={handleConfirm} />
          <SilverButton label="Cancel" variant="secondary" full disabled={isLoading} onPress={onCancel} />
        </View>
      </Sheet>
    </SheetHost>
  );
}
