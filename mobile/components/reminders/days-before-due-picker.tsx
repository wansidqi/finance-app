import { Sheet } from "@/components/silver/sheet";
import { boxClass, chipClass, chipTextClass } from "@/components/silver/field-styles";
import { SilverButton } from "@/components/silver/silver-button";
import { haptic, PRESSED_OPACITY } from "@/constants/motion";
import { palette } from "@/constants/palette";
import { Ionicons } from "@expo/vector-icons";
import { useState } from "react";
import { Modal, Text, TouchableOpacity, View } from "react-native";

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
};

function DaysBeforeDuePicker({ value, onChange }: PickerProps) {
  const toggle = (day: number) => {
    if (day === 0) return;
    haptic.select();
    const next = value.includes(day) ? value.filter((d) => d !== day) : [...value, day];
    onChange(next.sort((a, b) => b - a));
  };

  return (
    <View className="flex-row flex-wrap gap-2">
      {PRESET_OFFSETS.map((day) => {
        const selected = day === 0 || value.includes(day);
        const locked = day === 0;
        return (
          <TouchableOpacity
            key={day}
            onPress={() => toggle(day)}
            disabled={locked}
            accessibilityRole="button"
            accessibilityLabel={day === 0 ? "Notify on the due day" : `Notify ${day} days before due`}
            accessibilityState={{ selected, disabled: locked }}
            activeOpacity={PRESSED_OPACITY}
            className={chipClass(selected).replace("flex-1 ", "")}
          >
            <Text maxFontSizeMultiplier={1.3}
              className={chipTextClass(selected)}
            >
              {day === 0 ? "Due day" : `${day}d`}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

/**
 * Compact field that opens a modal containing {@link DaysBeforeDuePicker} —
 * used by both the global Notification Timing card and the per-reminder
 * Add/Edit modal so neither form has to spend a full row of chips inline.
 */
export function DaysBeforeDueField({ value, onChange }: PickerProps) {
  const [modalVisible, setModalVisible] = useState(false);

  return (
    <>
      <TouchableOpacity
        onPress={() => setModalVisible(true)}
        accessibilityRole="button"
        accessibilityLabel={`Days before due: ${describeDaysBeforeDue(value)}`}
        activeOpacity={PRESSED_OPACITY}
        className={`${boxClass} justify-between`}
      >
        <Text className="font-sans text-ink text-[15px] leading-[22px] flex-1 mr-2" numberOfLines={1}>
          {describeDaysBeforeDue(value)}
        </Text>
        <Ionicons name="chevron-down" size={16} color={palette.gold} />
      </TouchableOpacity>

      <Modal
        visible={modalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setModalVisible(false)}
      >
        <View className="flex-1 justify-end" style={{ backgroundColor: palette.scrim }}>
          <Sheet title="Notify before due" onClose={() => setModalVisible(false)}>
            <DaysBeforeDuePicker value={value} onChange={onChange} />

            <View className="mt-6">
              <SilverButton label="Done" onPress={() => setModalVisible(false)} full />
            </View>
          </Sheet>
        </View>
      </Modal>
    </>
  );
}
