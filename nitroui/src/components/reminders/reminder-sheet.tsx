import { useEffect, useState } from "react";
import { ScrollView, ScrollViewContent, Text, TextInput, View } from "nitro-ui-renderer";
import { ConfirmDeleteModal } from "../modal/confirm-delete-modal";
import { ErrorModal } from "../modal/error-modal";
import { useErrorModal } from "../modal/useErrorModal";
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
import { createReminder, deleteReminder, getAllReminders, updateReminder } from "../../local/reminder-service";
import { syncReminderNotifications } from "../../services/reminder-notifications";

// Port of mobile/components/reminders/add-reminder-modal.tsx.
// Fields vs mobile: name, description (note), recurrence, custom interval
// days, due date, and notification timing (global vs custom offsets + time)
// — the same fields, in the same order. Differences, per the Nitro port
// conventions already used by goal-sheet/liability-sheet:
// - Recurrence and timing mode were chip rows in mobile; here they are the
//   shared Dropdown (the brief for this sheet asked for Dropdowns).
// - The due date is a validated YYYY-MM-DD text field instead of mobile's
//   native DateField (brief: "DateField not needed"); on save it converts
//   to the same UTC-midnight ISO mobile's calendarDateToIso produces.
//   Mobile has no separate day-of-month field — the day-of-month is simply
//   part of the due date — so none is added.
// - Days-before-due was a chip picker modal in mobile; here it is a
//   comma-separated offsets text field (same values, same "due day always
//   included" rule). The time picker is two numeric hour/minute fields.
// - There is no amount field: ReminderInterface has no amount/category.
// Save goes through reminder-service's createReminder/updateReminder — the
// same remote-first-with-local-fallback functions mobile's
// useCreateReminder/useUpdateReminder hooks wrap (nitro sheets call the
// service directly, like goal-sheet/liability-sheet). After a mutation the
// scheduled notifications are rebuilt best-effort from the full list.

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

/** Mobile's withDueDayIncluded: offset 0 (the due day itself) is always present. */
function withDueDayIncluded(offsets: number[]): number[] {
  return offsets.includes(0) ? offsets : [...offsets, 0];
}

function parseOffsetsText(text: string): number[] {
  const parsed = text
    .split(/[\s,]+/)
    .map((part) => Number.parseInt(part, 10))
    .filter((n) => Number.isFinite(n) && n >= 0);
  return sanitizeOffsets(withDueDayIncluded(parsed));
}

export function ReminderSheet({ visible, onClose, reminder, onSaved }: Props) {
  const isEditing = !!reminder;
  const { error, isVisible, hideError, showError } = useErrorModal();

  const [name, setName] = useState("");
  const [note, setNote] = useState("");
  const [recurrence, setRecurrence] = useState<ReminderRecurrence>("monthly");
  const [intervalDays, setIntervalDays] = useState("30");
  const [dueDate, setDueDate] = useState("");

  const [timingMode, setTimingMode] = useState<ReminderTimingMode>("global");
  const [offsetsText, setOffsetsText] = useState(DEFAULT_REMINDER_OFFSETS_DAYS.join(", "));
  const [hourText, setHourText] = useState(String(DEFAULT_REMINDER_HOUR));
  const [minuteText, setMinuteText] = useState(String(DEFAULT_REMINDER_MINUTE));

  const [seedKey, setSeedKey] = useState(0);
  const [attempted, setAttempted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setName(reminder?.name ?? "");
    setNote(reminder?.note ?? "");
    setRecurrence(reminder?.recurrence ?? "monthly");
    setIntervalDays(reminder?.recurrence_interval_days?.toString() ?? "30");
    setDueDate(reminder ? isoToCalendarDay(reminder.next_due_date) : todayIsoDate());
    setTimingMode(reminder?.notification_mode ?? "global");
    setOffsetsText(
      withDueDayIncluded(reminder?.notification_offsets_days ?? DEFAULT_REMINDER_OFFSETS_DAYS).join(", "),
    );
    setHourText(String(reminder?.notification_hour ?? DEFAULT_REMINDER_HOUR));
    setMinuteText(String(reminder?.notification_minute ?? DEFAULT_REMINDER_MINUTE));
    setAttempted(false);
    setConfirmingDelete(false);
    setSeedKey((k) => k + 1);
  }, [visible, reminder]);

  const errors = {
    name: name.trim() ? null : "Name is required",
    dueDate: isValidIsoDate(dueDate.trim()) ? null : "Enter the due date as YYYY-MM-DD",
  };

  // Best-effort resync of scheduled notifications to the post-mutation list;
  // a sync failure must not undo the mutation UI (same rule as the screen's
  // pause/resume path).
  async function syncNotificationsBestEffort() {
    try {
      const all = await getAllReminders();
      await syncReminderNotifications(all);
    } catch {
      // ignored -- notifications resync on next launch/change
    }
  }

  const handleSave = async () => {
    setAttempted(true);
    if (errors.name || errors.dueDate) return;
    setBusy(true);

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
        timingMode === "custom" && recurrence !== "daily" ? parseOffsetsText(offsetsText) : null,
      notification_hour: timingMode === "custom" ? clampHour(Number.isFinite(hourNum) ? hourNum : DEFAULT_REMINDER_HOUR) : null,
      notification_minute:
        timingMode === "custom" ? clampMinute(Number.isFinite(minuteNum) ? minuteNum : DEFAULT_REMINDER_MINUTE) : null,
    };

    try {
      if (reminder) {
        await updateReminder(reminder.id, data);
      } else {
        await createReminder(data);
      }
      await syncNotificationsBestEffort();
      onSaved?.();
      onClose();
    } catch (err) {
      showError({ message: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    if (!reminder) return;
    setDeleting(true);
    try {
      await deleteReminder(reminder.id);
      await syncNotificationsBestEffort();
      setConfirmingDelete(false);
      onSaved?.();
      onClose();
    } catch (err) {
      setConfirmingDelete(false);
      showError({ message: err instanceof Error ? err.message : String(err) });
    } finally {
      setDeleting(false);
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
          footer={
            <SilverButton
              label={busy ? "Saving…" : isEditing ? "Save changes" : "Add reminder"}
              variant="primary"
              full
              loading={busy}
              disabled={busy}
              onPress={handleSave}
            />
          }
        >
          <ScrollView layout={{ flex: 1 }}>
            <ScrollViewContent layout={{ paddingBottom: 8 }}>
              <View layout={{ marginBottom: 16 }}>
                <Text {...fieldLabelText()}>Name</Text>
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
                  <Text color={palette.ember} fontSize={12} lineHeight={16} layout={{ marginTop: 6 }}>
                    {errors.name}
                  </Text>
                ) : null}
              </View>

              <View layout={{ marginBottom: 16 }}>
                <Text {...fieldLabelText()}>Description (optional)</Text>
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
                  <Text {...fieldLabelText()}>Repeat every (days)</Text>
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
                  <Text {...hintText()}>Days between repeats. Blank or invalid saves as 30, as in mobile.</Text>
                </View>
              ) : null}

              <View layout={{ marginBottom: 16 }}>
                <Text {...fieldLabelText()}>{isEditing ? "Next Due Date (YYYY-MM-DD)" : "Due Date (YYYY-MM-DD)"}</Text>
                <View layout={fieldBoxLayout()} style={fieldBoxStyle()}>
                  <TextInput
                    key={`due-${seedKey}`}
                    defaultValue={dueDate}
                    placeholder="2026-12-31"
                    isUserInteractionEnabled={!busy}
                    layout={{ flex: 1 }}
                    onTextChanged={(change) => setDueDate(change.text)}
                  />
                </View>
                {attempted && errors.dueDate ? (
                  <Text color={palette.ember} fontSize={12} lineHeight={16} layout={{ marginTop: 6 }}>
                    {errors.dueDate}
                  </Text>
                ) : (
                  <Text {...hintText()}>The next date this reminder is due. TODO: native date picker.</Text>
                )}
              </View>

              <Dropdown
                label="Notification timing"
                value={timingMode}
                options={TIMING_OPTIONS}
                onChange={(v) => setTimingMode(v)}
                resetKey={seedKey}
              />

              {timingMode === "custom" ? (
                <View layout={{ marginBottom: 16 }}>
                  {recurrence !== "daily" ? (
                    <View layout={{ marginBottom: 16 }}>
                      <Text {...fieldLabelText()}>Notify these days before due</Text>
                      <View layout={fieldBoxLayout()} style={fieldBoxStyle()}>
                        <TextInput
                          key={`offsets-${seedKey}`}
                          defaultValue={offsetsText}
                          placeholder="7, 3, 1, 0"
                          isUserInteractionEnabled={!busy}
                          layout={{ flex: 1 }}
                          onTextChanged={(change) => setOffsetsText(change.text)}
                        />
                      </View>
                      <Text {...hintText()}>Comma-separated days before the due date. 0 (the due day) is always included.</Text>
                    </View>
                  ) : null}

                  <View layout={{ flexDirection: "row" }}>
                    <View layout={{ flex: 1, marginRight: 8 }}>
                      <Text {...fieldLabelText()}>Hour (0–23)</Text>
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
                      <Text {...fieldLabelText()}>Minute (0–59)</Text>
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
              ) : null}

              {isEditing ? (
                <SilverButton
                  label="Delete reminder"
                  variant="danger"
                  full
                  disabled={busy || deleting}
                  onPress={() => setConfirmingDelete(true)}
                />
              ) : null}
            </ScrollViewContent>
          </ScrollView>
        </Sheet>
      </SheetHost>
      <ErrorModal visible={isVisible} error={error} onClose={hideError} />
      <ConfirmDeleteModal
        visible={confirmingDelete}
        title="Delete this reminder?"
        description="This can't be undone. Any scheduled notifications for it will be cancelled."
        onCancel={() => setConfirmingDelete(false)}
        onConfirm={handleDelete}
        isLoading={deleting}
      />
    </>
  );
}
