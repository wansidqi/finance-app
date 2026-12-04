import { calendarDateToIso, DateField, isoToCalendarDate, today } from "@/components/date-field";
import { ErrorModal } from "@/components/modal/error-modal";
import { useErrorModal } from "@/components/modal/useErrorModal";
import { TimeField } from "@/components/time-field";
import { Sheet } from "@/components/silver/sheet";
import { chipClass, chipTextClass, fieldClass, labelClass } from "@/components/silver/field-styles";
import { SilverButton } from "@/components/silver/silver-button";
import { haptic, PRESSED_OPACITY } from "@/constants/motion";
import { palette } from "@/constants/palette";
import { ReminderInterface, ReminderRecurrence, ReminderTimingMode } from "@/interface/reminder";
import {
  DEFAULT_REMINDER_HOUR,
  DEFAULT_REMINDER_MINUTE,
  DEFAULT_REMINDER_OFFSETS_DAYS,
} from "@/local/reminder-notification-settings-service";
import { useCreateReminder, useUpdateReminder } from "@/services/reminder";
import { useEffect, useState } from "react";
import { Modal, ScrollView, Text, TextInput, TouchableOpacity, useWindowDimensions, View } from "react-native";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import { DaysBeforeDueField, withDueDayIncluded } from "./days-before-due-picker";
import { REMINDER_RECURRENCES, REMINDER_RECURRENCE_LABELS } from "./reminder-options";

type Props = {
  visible: boolean;
  onClose: () => void;
  reminder?: ReminderInterface | null;
};

export function AddReminderModal({ visible, onClose, reminder }: Props) {
  const isEditing = !!reminder;

  const [name, setName] = useState("");
  const [note, setNote] = useState("");
  const [recurrence, setRecurrence] = useState<ReminderRecurrence>("monthly");
  const [intervalDays, setIntervalDays] = useState("30");
  const [dueDate, setDueDate] = useState<Date | null>(null);

  const [timingMode, setTimingMode] = useState<ReminderTimingMode>("global");
  const [offsets, setOffsets] = useState<number[]>(DEFAULT_REMINDER_OFFSETS_DAYS);
  const [hour, setHour] = useState(DEFAULT_REMINDER_HOUR);
  const [minute, setMinute] = useState(DEFAULT_REMINDER_MINUTE);

  const { mutateAsync: createReminder, isPending: isCreating } = useCreateReminder();
  const { mutateAsync: updateReminder, isPending: isUpdating } = useUpdateReminder();
  const { error, isVisible, hideError, showError } = useErrorModal();
  const { height } = useWindowDimensions();

  useEffect(() => {
    if (!visible) return;

    setDueDate(reminder ? isoToCalendarDate(reminder.next_due_date) : today());

    setName(reminder?.name ?? "");
    setNote(reminder?.note ?? "");
    setRecurrence(reminder?.recurrence ?? "monthly");
    setIntervalDays(reminder?.recurrence_interval_days?.toString() ?? "30");

    setTimingMode(reminder?.notification_mode ?? "global");
    setOffsets(withDueDayIncluded(reminder?.notification_offsets_days ?? DEFAULT_REMINDER_OFFSETS_DAYS));
    setHour(reminder?.notification_hour ?? DEFAULT_REMINDER_HOUR);
    setMinute(reminder?.notification_minute ?? DEFAULT_REMINDER_MINUTE);
  }, [visible, reminder]);

  const resetAndClose = () => {
    onClose();
  };

  const handleSave = async () => {
    const isoDate = dueDate ? calendarDateToIso(dueDate) : null;
    if (!name.trim() || !isoDate) return;

    // Daily reminders fire every day, so "days before due" doesn't apply —
    // only the time is customizable for them.
    const data: Partial<ReminderInterface> = {
      name: name.trim(),
      recurrence,
      recurrence_interval_days: recurrence === "custom" ? Number(intervalDays) || 30 : null,
      next_due_date: isoDate,
      note: note.trim() || null,
      notification_mode: timingMode,
      notification_offsets_days: timingMode === "custom" && recurrence !== "daily" ? offsets : null,
      notification_hour: timingMode === "custom" ? hour : null,
      notification_minute: timingMode === "custom" ? minute : null,
    };

    try {
      if (isEditing) {
        await updateReminder({ id: reminder.id, data });
      } else {
        await createReminder(data);
      }
      haptic.success();
      resetAndClose();
    } catch (err: any) {
      haptic.error();
      showError(err?.response?.data ?? { message: err?.message ?? "Unknown error" });
    }
  };

  const isSaving = isCreating || isUpdating;
  const isoPreview = dueDate ? calendarDateToIso(dueDate) : null;
  const isComplete = !!name.trim() && !!isoPreview;

  const inputClass = fieldClass + " py-3";

  return (
    <Modal visible={visible} transparent animationType="slide">
      <ErrorModal visible={isVisible} error={error} onClose={hideError} />
      <KeyboardAvoidingView behavior="padding" className="flex-1">
        <View className="flex-1 justify-end" style={{ backgroundColor: palette.scrim }}>
          <Sheet
            title={isEditing ? "Edit reminder" : "Add reminder"}
            subtitle="Anything you want to be reminded about"
            onClose={resetAndClose}
          >
            <ScrollView
              showsVerticalScrollIndicator={false}
              contentContainerStyle={{ paddingBottom: 4 }}
              style={{ maxHeight: height * 0.66 }}
              keyboardShouldPersistTaps="handled"
            >
              <View className="mb-4">
                <Text className={labelClass}>Name</Text>
                <TextInput
                  placeholder="e.g., Rent, Service Car, Visit Clinic"
                  value={name}
                  onChangeText={setName}
                  placeholderTextColor={palette.inkFaint}
                  className={inputClass}
                />
              </View>

              <View className="mb-4">
                <Text className={labelClass}>Description (optional)</Text>
                <TextInput
                  placeholder="Shown here, and used as the notification's message instead of 'Due today.'"
                  value={note}
                  onChangeText={setNote}
                  placeholderTextColor={palette.inkFaint}
                  multiline
                  className={inputClass}
                />
              </View>

              <View className="mb-4">
                <Text className={labelClass}>Recurrence</Text>
                <View className="flex-row flex-wrap gap-2">
                  {REMINDER_RECURRENCES.map((r) => (
                    <TouchableOpacity
                      activeOpacity={PRESSED_OPACITY}
                      key={r}
                      accessibilityRole="button"
                      accessibilityLabel={`Repeats ${REMINDER_RECURRENCE_LABELS[r]}`}
                      accessibilityState={{ selected: recurrence === r }}
                      onPress={() => {
                        if (r !== recurrence) haptic.select();
                        setRecurrence(r);
                      }}
                      className={chipClass(recurrence === r).replace("flex-1 ", "")}
                    >
                      <Text maxFontSizeMultiplier={1.3}
                        className={chipTextClass(recurrence === r)}
                      >
                        {REMINDER_RECURRENCE_LABELS[r]}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>

              {recurrence === "custom" && (
                <View className="mb-4">
                  <Text className={labelClass}>Repeat every (days)</Text>
                  <TextInput
                    placeholder="30"
                    keyboardType="number-pad"
                    value={intervalDays}
                    onChangeText={setIntervalDays}
                    placeholderTextColor={palette.inkFaint}
                    className={inputClass}
                  />
                </View>
              )}

              <View className="mb-4">
                <Text className={labelClass}>{isEditing ? "Next Due Date" : "Due Date"}</Text>
                <DateField value={dueDate} onChange={setDueDate} accentColor={palette.verdigrisLt} />
              </View>

              <View className="mb-6">
                <Text className={labelClass}>Notification timing</Text>
                <View className="flex-row gap-2 mb-3">
                  {(["global", "custom"] as ReminderTimingMode[]).map((mode) => (
                    <TouchableOpacity
                      activeOpacity={PRESSED_OPACITY}
                      key={mode}
                      accessibilityRole="button"
                      accessibilityLabel={mode === "global" ? "Use global notification timing" : "Customize notification timing"}
                      accessibilityState={{ selected: timingMode === mode }}
                      onPress={() => {
                        if (mode !== timingMode) haptic.select();
                        setTimingMode(mode);
                      }}
                      className={chipClass(timingMode === mode)}
                    >
                      <Text maxFontSizeMultiplier={1.3}
                        className={chipTextClass(timingMode === mode)}
                      >
                        {mode === "global" ? "Use global setting" : "Customize"}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>

                {timingMode === "custom" && (
                  <>
                    {recurrence !== "daily" && (
                      <>
                        <Text className="font-sans text-[14px] leading-5 text-ink-soft mb-2">
                          Notify this many days before due
                        </Text>
                        <View className="mb-3">
                          <DaysBeforeDueField value={offsets} onChange={setOffsets} />
                        </View>
                      </>
                    )}

                    <Text className="font-sans text-[14px] leading-5 text-ink-soft mb-2">Time</Text>
                    <TimeField
                      hour={hour}
                      minute={minute}
                      onChange={(h, m) => {
                        setHour(h);
                        setMinute(m);
                      }}
                    />
                  </>
                )}
              </View>

              <View className="gap-3">
                <SilverButton
                  label={isSaving ? "Saving..." : isEditing ? "Save changes" : "Add reminder"}
                  onPress={handleSave}
                  disabled={!isComplete || isSaving}
                  full
                />
                <SilverButton label="Cancel" variant="secondary" onPress={resetAndClose} full />
              </View>
            </ScrollView>
          </Sheet>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
