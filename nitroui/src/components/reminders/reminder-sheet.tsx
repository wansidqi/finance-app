import { useEffect, useState } from "react";
import { ScrollView, ScrollViewContent, TextInput, View } from "nitro-ui-renderer";
import { ErrorModal } from "../modal/error-modal";
import { useErrorModal } from "../modal/useErrorModal";
import { AppText } from "../silver/app-text";
import { DateField } from "../silver/date-field";
import { Dropdown, type DropdownOption } from "../silver/dropdown";
import { fieldBoxLayout, fieldBoxStyle, fieldLabelText, hintText } from "../silver/field-styles";
import { Sheet } from "../silver/sheet";
import { SheetHost } from "../silver/sheet-host";
import { SilverButton } from "../silver/silver-button";
import { palette } from "../../constants/palette";
import type { ReminderInterface, ReminderRecurrence, ReminderTimingMode } from "../../interface/reminder";
import {
  clampHour,
  clampMinute,
  DEFAULT_REMINDER_HOUR,
  DEFAULT_REMINDER_MINUTE,
  DEFAULT_REMINDER_OFFSETS_DAYS,
  sanitizeOffsets,
} from "../../local/reminder-notification-settings-service";
import { useCreateReminder, useGetReminders, useUpdateReminder } from "../../services/reminder";
import { syncReminderNotifications } from "../../services/reminder-notifications";
import { DaysBeforeDueField, withDueDayIncluded } from "./days-before-due-picker";

// Pixel-exact port of mobile/components/reminders/add-reminder-modal.tsx:
// a fill sheet (66% window — the mobile scroll cap) whose content scrolls
// with the Save / Cancel buttons stacked inside the scroll, as mobile ships.
// (fill+flex:1 is the nitro pattern that actually bounds the ScrollView;
// a non-fill maxHeight-only ScrollView collapses to zero height in-sheet.)
// Mobile's DateField is kept (mobile's due-date field is a DateField, not a
// text input), and the days-before-due picker is the shared
// DaysBeforeDueField, also as in mobile.
// Nitro adaptations kept: recurrence / timing mode are Dropdowns instead of
// mobile's chip rows, and the time is two numeric hour/minute fields instead
// of mobile's native TimeField picker. Delete lives on the screen's row
// footer (mobile has no delete button in this sheet).

type Props = {
  visible: boolean;
  onClose: () => void;
  /** When set, the sheet edits this reminder instead of creating a new one. */
  reminder?: ReminderInterface | null;
  onSaved?: () => void;
};

// Mirror mobile/components/reminders/reminder-options.ts.
const RECURRENCE_OPTIONS: DropdownOption<ReminderRecurrence>[] = [
  { value: "one_time", label: "One-time" },
  { value: "daily", label: "Daily" },
  { value: "weekly", label: "Weekly" },
  { value: "monthly", label: "Monthly" },
  { value: "quarterly", label: "Quarterly" },
  { value: "yearly", label: "Annually" },
  { value: "custom", label: "Custom" },
];

const TIMING_OPTIONS: DropdownOption<ReminderTimingMode>[] = [
  { value: "global", label: "Use global setting" },
  { value: "custom", label: "Customize" },
];

function isValidIsoDate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00`);
  if (Number.isNaN(d.getTime())) return false;
  const [y, m, day] = s.split("-").map(Number);
  return d.getFullYear() === y && d.getMonth() + 1 === m && d.getDate() === day;
}

/** Local today as YYYY-MM-DD (mobile's today() calendar day). */
function todayIsoDate(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** YYYY-MM-DD -> UTC-midnight ISO, matching mobile's calendarDateToIso. */
function calendarDayToIso(isoDate: string): string {
  const [y, m, day] = isoDate.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, day)).toISOString();
}

/** Stored ISO timestamp -> its YYYY-MM-DD calendar day (mobile's isoToCalendarDate, date part only). */
function isoToCalendarDay(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso).slice(0, 10);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

export function ReminderSheet({ visible, onClose, reminder, onSaved }: Props) {
  const isEditing = !!reminder;
  const { error, isVisible, hideError, showError } = useErrorModal();

  // Mobile parity (add-reminder-modal.tsx): writes go through the react-query
  // mutations, which invalidate ["reminders"]; the refetch below only feeds
  // the manual notification sync the nitro sheet keeps.
  const { mutateAsync: createReminder, isPending: isCreating } = useCreateReminder();
  const { mutateAsync: updateReminder, isPending: isUpdating } = useUpdateReminder();
  const { refetch: refetchReminders } = useGetReminders();
  const busy = isCreating || isUpdating;

  const [name, setName] = useState("");
  const [note, setNote] = useState("");
  const [recurrence, setRecurrence] = useState<ReminderRecurrence>("monthly");
  const [intervalDays, setIntervalDays] = useState("30");
  const [dueDate, setDueDate] = useState("");

  const [timingMode, setTimingMode] = useState<ReminderTimingMode>("global");
  const [offsets, setOffsets] = useState<number[]>(DEFAULT_REMINDER_OFFSETS_DAYS);
  const [hourText, setHourText] = useState(String(DEFAULT_REMINDER_HOUR));
  const [minuteText, setMinuteText] = useState(String(DEFAULT_REMINDER_MINUTE));

  const [seedKey, setSeedKey] = useState(0);
  const [attempted, setAttempted] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setName(reminder?.name ?? "");
    setNote(reminder?.note ?? "");
    setRecurrence(reminder?.recurrence ?? "monthly");
    setIntervalDays(reminder?.recurrence_interval_days?.toString() ?? "30");
    setDueDate(reminder ? isoToCalendarDay(reminder.next_due_date) : todayIsoDate());
    setTimingMode(reminder?.notification_mode ?? "global");
    setOffsets(withDueDayIncluded(reminder?.notification_offsets_days ?? DEFAULT_REMINDER_OFFSETS_DAYS));
    setHourText(String(reminder?.notification_hour ?? DEFAULT_REMINDER_HOUR));
    setMinuteText(String(reminder?.notification_minute ?? DEFAULT_REMINDER_MINUTE));
    setAttempted(false);
    setSeedKey((k) => k + 1);
  }, [visible, reminder]);

  const errors = {
    name: name.trim() ? null : "Name is required",
    dueDate: isValidIsoDate(dueDate.trim()) ? null : "Pick a due date",
  };

  // Best-effort resync of scheduled notifications to the post-mutation list;
  // a sync failure must not undo the mutation UI (same rule as the screen's
  // pause/resume path).
  async function syncNotificationsBestEffort() {
    try {
      const result = await refetchReminders();
      if (result.data) await syncReminderNotifications(result.data);
    } catch {
      // ignored -- notifications resync on next launch/change
    }
  }

  const handleSave = async () => {
    setAttempted(true);
    if (errors.name || errors.dueDate) return;

    const hourNum = Number.parseInt(hourText.trim(), 10);
    const minuteNum = Number.parseInt(minuteText.trim(), 10);
    // Same payload mobile's handleSave builds.
    const data: Partial<ReminderInterface> = {
      name: name.trim(),
      recurrence,
      recurrence_interval_days: recurrence === "custom" ? Number(intervalDays) || 30 : null,
      next_due_date: calendarDayToIso(dueDate.trim()),
      note: note.trim() || null,
      notification_mode: timingMode,
      // Daily reminders fire every day, so "days before due" doesn't apply.
      notification_offsets_days:
        timingMode === "custom" && recurrence !== "daily" ? sanitizeOffsets(withDueDayIncluded(offsets)) : null,
      notification_hour: timingMode === "custom" ? clampHour(Number.isFinite(hourNum) ? hourNum : DEFAULT_REMINDER_HOUR) : null,
      notification_minute:
        timingMode === "custom" ? clampMinute(Number.isFinite(minuteNum) ? minuteNum : DEFAULT_REMINDER_MINUTE) : null,
    };

    try {
      if (reminder) {
        await updateReminder({ id: reminder.id, data });
      } else {
        await createReminder(data);
      }
      await syncNotificationsBestEffort();
      onSaved?.();
      onClose();
    } catch (err) {
      showError({ message: err instanceof Error ? err.message : String(err) });
    }
  };

  return (
    <>
      <SheetHost visible={visible} onClose={onClose}>
        <Sheet
          fill
          title={isEditing ? "Edit reminder" : "Add reminder"}
          subtitle="Anything you want to be reminded about"
          onClose={onClose}
        >
          <ScrollView layout={{ flex: 1 }} showsVerticalScrollIndicator={false}>
            <ScrollViewContent layout={{ paddingBottom: 4 }}>
              <View layout={{ marginBottom: 16 }}>
                <AppText {...fieldLabelText()}>Name</AppText>
                <View layout={fieldBoxLayout()} style={fieldBoxStyle()}>
                  <TextInput
                    key={`name-${seedKey}`}
                    defaultValue={name}
                    placeholder="e.g., Rent, Service Car, Visit Clinic"
                    isUserInteractionEnabled={!busy}
                    layout={{ flex: 1 }}
                    onTextChanged={(change) => setName(change.text)}
                  />
                </View>
                {attempted && errors.name ? (
                  <AppText color={palette.ember} fontSize={12} lineHeight={16} layout={{ marginTop: 6 }}>
                    {errors.name}
                  </AppText>
                ) : null}
              </View>

              <View layout={{ marginBottom: 16 }}>
                <AppText {...fieldLabelText()}>Description (optional)</AppText>
                <View layout={fieldBoxLayout()} style={fieldBoxStyle()}>
                  <TextInput
                    key={`note-${seedKey}`}
                    defaultValue={note}
                    placeholder="Shown here, and used as the notification's message instead of 'Due today.'"
                    isUserInteractionEnabled={!busy}
                    layout={{ flex: 1 }}
                    onTextChanged={(change) => setNote(change.text)}
                  />
                </View>
              </View>

              <Dropdown
                label="Recurrence"
                value={recurrence}
                options={RECURRENCE_OPTIONS}
                onChange={(v) => setRecurrence(v)}
                resetKey={seedKey}
              />

              {recurrence === "custom" ? (
                <View layout={{ marginBottom: 16 }}>
                  <AppText {...fieldLabelText()}>Repeat every (days)</AppText>
                  <View layout={fieldBoxLayout()} style={fieldBoxStyle()}>
                    <TextInput
                      key={`interval-${seedKey}`}
                      defaultValue={intervalDays}
                      placeholder="30"
                      isUserInteractionEnabled={!busy}
                      layout={{ flex: 1 }}
                      onTextChanged={(change) => setIntervalDays(change.text)}
                    />
                  </View>
                  <AppText {...hintText()}>Days between repeats. Blank or invalid saves as 30, as in mobile.</AppText>
                </View>
              ) : null}

              <View layout={{ marginBottom: 16 }}>
                <DateField
                  label={isEditing ? "Next Due Date" : "Due Date"}
                  value={dueDate}
                  onChange={setDueDate}
                  placeholder="2026-12-31"
                  hint="The next date this reminder is due."
                  disabled={busy}
                />
                {attempted && errors.dueDate ? (
                  <AppText color={palette.ember} fontSize={12} lineHeight={16} layout={{ marginTop: 6 }}>
                    {errors.dueDate}
                  </AppText>
                ) : null}
              </View>

              <Dropdown
                label="Notification timing"
                value={timingMode}
                options={TIMING_OPTIONS}
                onChange={(v) => setTimingMode(v)}
                resetKey={seedKey}
              />

              {timingMode === "custom" ? (
                <View layout={{ marginBottom: 24 }}>
                  {recurrence !== "daily" ? (
                    <View layout={{ marginBottom: 16 }}>
                      <AppText fontSize={14} lineHeight={20} color={palette.inkSoft} layout={{ marginBottom: 8 }}>
                        Notify this many days before due
                      </AppText>
                      <View layout={{ marginBottom: 12 }}>
                        <DaysBeforeDueField value={offsets} onChange={setOffsets} disabled={busy} />
                      </View>
                    </View>
                  ) : null}

                  <AppText fontSize={14} lineHeight={20} color={palette.inkSoft} layout={{ marginBottom: 8 }}>
                    Time
                  </AppText>
                  <View layout={{ flexDirection: "row" }}>
                    <View layout={{ flex: 1, marginRight: 8 }}>
                      <AppText {...fieldLabelText()}>Hour (0–23)</AppText>
                      <View layout={fieldBoxLayout()} style={fieldBoxStyle()}>
                        <TextInput
                          key={`hour-${seedKey}`}
                          defaultValue={hourText}
                          placeholder={String(DEFAULT_REMINDER_HOUR)}
                          isUserInteractionEnabled={!busy}
                          layout={{ flex: 1 }}
                          onTextChanged={(change) => setHourText(change.text)}
                        />
                      </View>
                    </View>
                    <View layout={{ flex: 1, marginLeft: 8 }}>
                      <AppText {...fieldLabelText()}>Minute (0–59)</AppText>
                      <View layout={fieldBoxLayout()} style={fieldBoxStyle()}>
                        <TextInput
                          key={`minute-${seedKey}`}
                          defaultValue={minuteText}
                          placeholder={String(DEFAULT_REMINDER_MINUTE)}
                          isUserInteractionEnabled={!busy}
                          layout={{ flex: 1 }}
                          onTextChanged={(change) => setMinuteText(change.text)}
                        />
                      </View>
                    </View>
                  </View>
                </View>
              ) : (
                <View layout={{ marginBottom: 24 }} />
              )}

              <View layout={{ gap: 12 }}>
                <SilverButton
                  label={busy ? "Saving…" : isEditing ? "Save changes" : "Add reminder"}
                  variant="primary"
                  full
                  loading={busy}
                  disabled={busy}
                  onPress={handleSave}
                />
                <SilverButton label="Cancel" variant="secondary" full disabled={busy} onPress={onClose} />
              </View>
            </ScrollViewContent>
          </ScrollView>
        </Sheet>
      </SheetHost>
      <ErrorModal visible={isVisible} error={error} onClose={hideError} />
    </>
  );
}
