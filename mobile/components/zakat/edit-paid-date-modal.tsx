import { calendarDateToIso, DateField, isoToCalendarDate, today } from "@/components/date-field";
import { Sheet } from "@/components/silver/sheet";
import { SilverButton } from "@/components/silver/silver-button";
import { palette } from "@/constants/palette";
import { useEffect, useState } from "react";
import { Modal, View } from "react-native";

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
  const [date, setDate] = useState<Date>(today());

  useEffect(() => {
    if (!visible) return;
    setDate(initialDate ? isoToCalendarDate(initialDate) : today());
  }, [visible, initialDate]);

  const handleConfirm = () => {
    onConfirm(calendarDateToIso(date));
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onCancel}
    >
      <View className="flex-1 justify-end" style={{ backgroundColor: palette.scrim }}>
        <Sheet
          title={`${category} — ${titleSuffix}`}
          subtitle={subtitle}
          onClose={onCancel}
        >
          <DateField value={date} onChange={setDate} accentColor={palette.verdigrisLt} maximumDate={today()} />

          <View className="mt-6 gap-3">
            <SilverButton
              label={isLoading ? "Saving..." : "Save"}
              variant="primary"
              full
              disabled={isLoading}
              onPress={handleConfirm}
            />
            <SilverButton
              label="Cancel"
              variant="secondary"
              full
              disabled={isLoading}
              onPress={onCancel}
            />
          </View>
        </Sheet>
      </View>
    </Modal>
  );
}
