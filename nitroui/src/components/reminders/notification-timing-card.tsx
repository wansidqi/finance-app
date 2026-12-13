import { useEffect, useMemo, useRef, useState } from "react";
import { TapGestureRecognizer, View } from "nitro-ui-renderer";
import { haptic } from "../../constants/motion";
import { palette } from "../../constants/palette";
import type { ReminderNotificationMode, ReminderNotificationSettingsInterface } from "../../interface/reminder";
import {
  getReminderNotificationSettings,
  setReminderNotificationSettings,
} from "../../local/reminder-notification-settings-service";
import { getAllReminders } from "../../local/reminder-service";
import { syncReminderNotifications } from "../../services/reminder-notifications";
import { AppText } from "../silver/app-text";
import { chipLayout, chipStyle, chipText, errorText, fieldBoxLayout, fieldBoxStyle } from "../silver/field-styles";
import { IconButton } from "../silver/icon-button";
import { Plate } from "../silver/plate";
import { SilverButton } from "../silver/silver-button";
import { SilverIcon } from "../silver/silver-icon";
import { DaysBeforeDueField, withDueDayIncluded } from "./days-before-due-picker";

// Pixel port of mobile/components/reminders/notification-timing-card.tsx:
// a Plate whose header row (16/24 semibold title, gold semibold "Edit"
// action) is underlined by a hairline, a 14/20 ink-soft summary line, and
// — while editing — the Default/Custom chip row, the days-before-due field
// and the time field (each labelled at 14/20 ink-soft with marginBottom 8
// and marginBottom 12 wrappers), over full-width Save/Cancel actions 12
// apart. Settings load/save go through the nitro local services the mobile
// hooks wrap; after a save the scheduled notifications are rebuilt
// best-effort (same rule as reminder-sheet.tsx), matching mobile's
// REMINDERS_KEY invalidation forcing a resync.
//
// Nitro adaptations:
// - Mobile's TimeField opens the native time picker (Android dialog / iOS
//   sheet); the nitro DatePicker module supports date mode only, so the
//   time row expands an inline hour/minute stepper instead (mobile's iOS
//   sheet Cancel/Done row, kept in the card). Draft hour/minute commit
//   only on Done, as in mobile.
// - TouchableOpacity rows become TapGestureRecognizer Views; the "Edit"
//   action keeps mobile's min-height 44 and gains invisible horizontal
//   padding (margin-compensated) for a ≥44-wide touch target.
// - A failed save keeps the draft open and shows the error inline (mobile
//   surfaces mutation errors at screen level; this card has no modal host).

function pad(n: number) {
  return n.toString().padStart(2, "0");
}

function formatTime(hour: number, minute: number): string {
  const period = hour >= 12 ? "PM" : "AM";
  const displayHour = hour % 12 === 0 ? 12 : hour % 12;
  return `${displayHour}:${pad(minute)} ${period}`;
}

function describeOffsets(offsets: number[]): string {
  return offsets
    .map((d) => (d === 0 ? "due day" : `${d}d before`))
    .join(", ");
}

type Draft = {
  mode: ReminderNotificationMode;
  offsets: number[];
  hour: number;
  minute: number;
};

/** Settings card controlling the app-wide default for when reminder notifications fire (7/3/1/0 days at 9:00 AM, or a custom offsets/time schedule) — individual reminders can still override this with their own timing. */
export function NotificationTimingCard() {
  const [settings, setSettings] = useState<ReminderNotificationSettingsInterface | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [timeOpen, setTimeOpen] = useState(false);
  const [timeHour, setTimeHour] = useState(9);
  const [timeMinute, setTimeMinute] = useState(0);

  useEffect(() => {
    let cancelled = false;
    getReminderNotificationSettings()
      .then((loaded) => {
        if (!cancelled) setSettings(loaded);
      })
      .catch(() => {
        // No settings to show: the card renders nothing, as in mobile
        // while its settings query is pending/failed.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const startEditing = () => {
    if (!settings || saving) return;
    setSaveError(null);
    setTimeOpen(false);
    setDraft({
      mode: settings.mode,
      offsets: withDueDayIncluded(settings.offsets_days),
      hour: settings.hour,
      minute: settings.minute,
    });
  };

  const handleSave = async () => {
    if (!draft || saving) return;
    setSaveError(null);
    setSaving(true);
    try {
      const saved =
        draft.mode === "default"
          ? await setReminderNotificationSettings("default", [], 0, 0)
          : await setReminderNotificationSettings("custom", draft.offsets, draft.hour, draft.minute);
      setSettings(saved);
      // Best-effort resync of scheduled notifications to the new timing;
      // a sync failure must not undo the saved settings UI.
      try {
        const all = await getAllReminders();
        await syncReminderNotifications(all);
      } catch {
        // ignored -- notifications resync on next launch/change
      }
      haptic.success();
      setDraft(null);
      setTimeOpen(false);
    } catch (err) {
      haptic.error();
      setSaveError(err instanceof Error ? err.message : "Couldn't save the timing. Try again.");
    } finally {
      setSaving(false);
    }
  };

  const editLatest = useRef({ onEdit: startEditing });
  editLatest.current = { onEdit: startEditing };
  const editTap = useMemo(() => {
    const recognizer = new TapGestureRecognizer();
    recognizer.onTap = () => editLatest.current.onEdit();
    return recognizer;
  }, []);

  const timeLatest = useRef({ draft, saving });
  timeLatest.current = { draft, saving };
  const timeBoxTap = useMemo(() => {
    const recognizer = new TapGestureRecognizer();
    recognizer.onTap = () => {
      const { draft: current, saving: isSaving } = timeLatest.current;
      if (!current || isSaving) return;
      haptic.select();
      setTimeHour(current.hour);
      setTimeMinute(current.minute);
      setTimeOpen((open) => !open);
    };
    return recognizer;
  }, []);

  if (!settings) return null;

  return (
    <Plate>
      <View
        layout={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          paddingBottom: 12,
        }}
      >
        <AppText fontWeight="semibold" fontSize={16} lineHeight={24} color={palette.inkBright}>
          Notification timing
        </AppText>
        {!draft ? (
          <View
            layout={{ minHeight: 44, justifyContent: "center", paddingHorizontal: 12, marginHorizontal: -12 }}
            gestureRecognizers={[editTap]}
          >
            <AppText fontWeight="semibold" fontSize={14} lineHeight={20} color={palette.gold}>
              Edit
            </AppText>
          </View>
        ) : null}
        {/* Hairline under the header (mobile's borderBottom); drawn as a
            1px divider under the row because the renderer has no
            per-edge border widths. */}
        <View
          isUserInteractionEnabled={false}
          layout={{ position: "absolute", left: 0, right: 0, bottom: 0, height: 1 }}
          style={{ background: palette.hairlineSoft }}
        />
      </View>

      {!draft ? (
        <AppText fontSize={14} lineHeight={20} color={palette.inkSoft} layout={{ marginTop: 12 }}>
          {settings.mode === "default" ? "Default: " : "Custom: "}
          {describeOffsets(settings.offsets_days)} at {formatTime(settings.hour, settings.minute)}
        </AppText>
      ) : (
        <View layout={{ marginTop: 12 }}>
          <View
            layout={{ flexDirection: "row", gap: 8, marginBottom: 12 }}
            style={{ opacity: saving ? 0.5 : 1 }}
          >
            {(["default", "custom"] as ReminderNotificationMode[]).map((mode) => (
              <ModeChip
                key={mode}
                label={mode === "default" ? "Default (7/3/1/0 @ 9:00 AM)" : "Custom"}
                selected={draft.mode === mode}
                disabled={saving}
                onSelect={() => {
                  if (mode !== draft.mode) haptic.select();
                  setDraft({ ...draft, mode });
                }}
              />
            ))}
          </View>

          {draft.mode === "custom" ? (
            <>
              <AppText fontSize={14} lineHeight={20} color={palette.inkSoft} layout={{ marginBottom: 8 }}>
                Notify this many days before due
              </AppText>
              <View layout={{ marginBottom: 12 }}>
                <DaysBeforeDueField
                  value={draft.offsets}
                  onChange={(offsets) => setDraft({ ...draft, offsets })}
                  disabled={saving}
                />
              </View>

              <AppText fontSize={14} lineHeight={20} color={palette.inkSoft} layout={{ marginBottom: 8 }}>
                Time
              </AppText>
              <View layout={{ marginBottom: 12 }}>
                <View
                  layout={{ ...fieldBoxLayout(), justifyContent: "space-between" }}
                  style={{ ...fieldBoxStyle(), opacity: saving ? 0.5 : 1 }}
                  gestureRecognizers={[timeBoxTap]}
                >
                  <View layout={{ flexDirection: "row", alignItems: "center" }}>
                    <SilverIcon name="time-outline" size={17} color={palette.gold} />
                    <AppText fontSize={15} lineHeight={20} color={palette.ink} layout={{ marginLeft: 10 }}>
                      {formatTime(draft.hour, draft.minute)}
                    </AppText>
                  </View>
                  <SilverIcon name="chevron-down" size={15} color={palette.inkSoft} />
                </View>

                {timeOpen ? (
                  <View layout={{ marginTop: 12 }}>
                    <View layout={{ flexDirection: "row", gap: 12 }}>
                      <TimeStepper
                        label="Hour"
                        value={timeHour}
                        min={0}
                        max={23}
                        disabled={saving}
                        onChange={setTimeHour}
                      />
                      <TimeStepper
                        label="Minute"
                        value={timeMinute}
                        min={0}
                        max={59}
                        disabled={saving}
                        onChange={setTimeMinute}
                      />
                    </View>
                    <View layout={{ flexDirection: "row", gap: 12, marginTop: 12 }}>
                      <View layout={{ flex: 1 }}>
                        <SilverButton
                          label="Cancel"
                          variant="text"
                          full
                          disabled={saving}
                          onPress={() => setTimeOpen(false)}
                        />
                      </View>
                      <View layout={{ flex: 1 }}>
                        <SilverButton
                          label="Done"
                          full
                          disabled={saving}
                          onPress={() => {
                            setDraft({ ...draft, hour: timeHour, minute: timeMinute });
                            setTimeOpen(false);
                          }}
                        />
                      </View>
                    </View>
                  </View>
                ) : null}
              </View>
            </>
          ) : null}

          {saveError ? <AppText {...errorText()} layout={{ marginBottom: 12 }}>{saveError}</AppText> : null}

          <View layout={{ gap: 12 }}>
            <SilverButton label="Save" full loading={saving} disabled={saving} onPress={handleSave} />
            <SilverButton
              label="Cancel"
              variant="secondary"
              full
              disabled={saving}
              onPress={() => {
                setDraft(null);
                setTimeOpen(false);
                setSaveError(null);
              }}
            />
          </View>
        </View>
      )}
    </Plate>
  );
}

function ModeChip({
  label,
  selected,
  disabled,
  onSelect,
}: {
  label: string;
  selected: boolean;
  disabled: boolean;
  onSelect: () => void;
}) {
  const latest = useRef({ onSelect, disabled });
  latest.current = { onSelect, disabled };
  const tap = useMemo(() => {
    const recognizer = new TapGestureRecognizer();
    recognizer.onTap = () => {
      if (latest.current.disabled) return;
      latest.current.onSelect();
    };
    return recognizer;
  }, []);

  return (
    <View layout={chipLayout()} style={chipStyle(selected)} gestureRecognizers={[tap]}>
      <AppText {...chipText(selected)}>{label}</AppText>
    </View>
  );
}

function TimeStepper({
  label,
  value,
  min,
  max,
  disabled,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  disabled: boolean;
  onChange: (value: number) => void;
}) {
  const pad2 = (n: number) => n.toString().padStart(2, "0");
  return (
    <View layout={{ flex: 1, alignItems: "center", gap: 8 }}>
      <AppText fontSize={13} lineHeight={16} color={palette.inkSoft} textAlign="center">
        {label}
      </AppText>
      <IconButton
        icon="arrow-up"
        label={`Increase ${label.toLowerCase()}`}
        disabled={disabled || value >= max}
        onPress={() => onChange(Math.min(max, value + 1))}
      />
      <AppText fontWeight="semibold" fontSize={20} lineHeight={28} color={palette.inkBright} textAlign="center">
        {pad2(value)}
      </AppText>
      <IconButton
        icon="arrow-down"
        label={`Decrease ${label.toLowerCase()}`}
        disabled={disabled || value <= min}
        onPress={() => onChange(Math.max(min, value - 1))}
      />
    </View>
  );
}
