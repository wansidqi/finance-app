import { useMemo, useRef, useState } from "react";
import { TapGestureRecognizer, View } from "nitro-ui-renderer";
import { haptic } from "../../constants/motion";
import { palette } from "../../constants/palette";
import { AppText } from "../silver/app-text";
import { chipStyle, chipText, fieldBoxLayout, fieldBoxStyle } from "../silver/field-styles";
import { Sheet } from "../silver/sheet";
import { SheetHost } from "../silver/sheet-host";
import { SilverButton } from "../silver/silver-button";
import { SilverIcon } from "../silver/silver-icon";

// Pixel port of mobile/components/reminders/days-before-due-picker.tsx:
// preset offset chips in a wrapping row (mobile chipClass minus its flex-1,
// so chips size to their label), the due day (0) locked on, and a compact
// field that opens the picker in a bottom sheet titled "Notify before due"
// with a full-width Done pinned under the chips (marginTop 24).
//
// Nitro adaptations:
// - TouchableOpacity becomes a TapGestureRecognizer View per chip (the
//   IconTile precedent in goal-sheet.tsx); mobile's a11y props have no
//   renderer equivalents and are dropped.
// - RN Modal (a root portal) becomes SheetHost + Sheet rendered in tree, so
//   the sheet anchors to its nearest ancestor rather than the screen — it
//   needs a full-height ancestor to present like mobile's modal.
// - `disabled` is an optional addition (mobile has none); omitted by
//   existing callers, it dims the field and blocks opening/toggling.

const PRESET_OFFSETS = [30, 14, 7, 5, 3, 2, 1, 0];

/** Due day (0) is a fixed anchor for every reminder schedule — always included, never toggleable off. */
export function withDueDayIncluded(offsets: number[]): number[] {
  return offsets.includes(0) ? offsets : [...offsets, 0];
}

function describeDaysBeforeDue(offsets: number[]): string {
  return withDueDayIncluded(offsets)
    .slice()
    .sort((a, b) => b - a)
    .map((d) => (d === 0 ? "Due day" : `${d}d before`))
    .join(", ");
}

type PickerProps = {
  value: number[];
  onChange: (offsets: number[]) => void;
  /** Blocks toggling (and, on the field, opening) — e.g. while a save is in flight. */
  disabled?: boolean;
};

export function DaysBeforeDuePicker({ value, onChange, disabled }: PickerProps) {
  const toggle = (day: number) => {
    if (day === 0 || disabled) return;
    haptic.select();
    const next = value.includes(day) ? value.filter((d) => d !== day) : [...value, day];
    onChange(next.sort((a, b) => b - a));
  };

  return (
    <View layout={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
      {PRESET_OFFSETS.map((day) => {
        const selected = day === 0 || value.includes(day);
        return (
          <DayChip
            key={day}
            label={day === 0 ? "Due day" : `${day}d`}
            selected={selected}
            disabled={disabled}
            onSelect={() => toggle(day)}
          />
        );
      })}
    </View>
  );
}

function DayChip({
  label,
  selected,
  disabled,
  onSelect,
}: {
  label: string;
  selected: boolean;
  disabled?: boolean;
  onSelect: () => void;
}) {
  const latest = useRef({ onSelect, disabled });
  latest.current = { onSelect, disabled };
  const tap = useMemo(() => {
    const recognizer = new TapGestureRecognizer();
    recognizer.onTap = () => {
      // The due day is locked on (mobile's disabled chip): the picker's
      // toggle guards day 0, so this tap is a no-op there.
      if (latest.current.disabled) return;
      latest.current.onSelect();
    };
    return recognizer;
  }, []);

  return (
    <View
      layout={{ minHeight: 44, alignItems: "center", justifyContent: "center", borderWidth: 1, paddingHorizontal: 16 }}
      style={{ ...chipStyle(selected), opacity: disabled ? 0.5 : 1 }}
      gestureRecognizers={[tap]}
    >
      <AppText {...chipText(selected)}>{label}</AppText>
    </View>
  );
}

/**
 * Compact field that opens a sheet containing {@link DaysBeforeDuePicker} —
 * used by both the global Notification Timing card and the per-reminder
 * Add/Edit modal so neither form has to spend a full row of chips inline.
 */
export function DaysBeforeDueField({ value, onChange, disabled }: PickerProps) {
  const [modalVisible, setModalVisible] = useState(false);

  const latest = useRef({ disabled });
  latest.current = { disabled };
  const tap = useMemo(() => {
    const recognizer = new TapGestureRecognizer();
    recognizer.onTap = () => {
      if (latest.current.disabled) return;
      setModalVisible(true);
    };
    return recognizer;
  }, []);

  return (
    <>
      <View
        layout={{ ...fieldBoxLayout(), justifyContent: "space-between" }}
        style={{ ...fieldBoxStyle(), opacity: disabled ? 0.5 : 1 }}
        gestureRecognizers={[tap]}
      >
        <AppText fontSize={15} lineHeight={22} color={palette.ink} numberOfLines={1} layout={{ flex: 1, marginRight: 8 }}>
          {describeDaysBeforeDue(value)}
        </AppText>
        <SilverIcon name="chevron-down" size={16} color={palette.gold} />
      </View>

      <SheetHost visible={modalVisible} onClose={() => setModalVisible(false)}>
        <Sheet title="Notify before due" onClose={() => setModalVisible(false)}>
          <DaysBeforeDuePicker value={value} onChange={onChange} disabled={disabled} />

          <View layout={{ marginTop: 24 }}>
            <SilverButton label="Done" onPress={() => setModalVisible(false)} full />
          </View>
        </Sheet>
      </SheetHost>
    </>
  );
}
