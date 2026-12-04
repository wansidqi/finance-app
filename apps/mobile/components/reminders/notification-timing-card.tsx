import { Plate } from "@/components/silver/plate";
import { SilverButton } from "@/components/silver/silver-button";
import { chipClass, chipTextClass } from "@/components/silver/field-styles";
import { haptic, PRESSED_OPACITY } from "@/constants/motion";
import { palette } from "@/constants/palette";
import { TimeField } from "@/components/time-field";
import { ReminderNotificationMode } from "@/interface/reminder";
import {
  useReminderNotificationSettings,
  useSetReminderNotificationSettings,
} from "@/services/reminder";
import { useState } from "react";
import { Text, TouchableOpacity, View } from "react-native";
import { DaysBeforeDueField, withDueDayIncluded } from "./days-before-due-picker";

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

/** Settings card controlling the app-wide default for when reminder notifications fire (7/3/1/0 days at 9:00 AM, or a custom offsets/time schedule) — individual reminders can still override this with their own timing. */
export function NotificationTimingCard() {
  const { data: settings } = useReminderNotificationSettings();
  const { mutateAsync: save, isPending } = useSetReminderNotificationSettings();

  const [draft, setDraft] = useState<{
    mode: ReminderNotificationMode;
    offsets: number[];
    hour: number;
    minute: number;
  } | null>(null);

  const startEditing = () => {
    if (!settings) return;
    setDraft({
      mode: settings.mode,
      offsets: withDueDayIncluded(settings.offsets_days),
      hour: settings.hour,
      minute: settings.minute,
    });
  };

  const handleSave = async () => {
    if (!draft) return;

    if (draft.mode === "default") {
      await save({ mode: "default", offsetsDays: [], hour: 0, minute: 0 });
      haptic.success();
      setDraft(null);
      return;
    }

    await save({ mode: "custom", offsetsDays: draft.offsets, hour: draft.hour, minute: draft.minute });
    haptic.success();
    setDraft(null);
  };

  if (!settings) return null;

  return (
    <Plate>
      <View
        className="flex-row items-center justify-between pb-3"
        style={{ borderBottomWidth: 1, borderBottomColor: palette.hairlineSoft }}
      >
        <Text className="font-sans-semibold text-[16px] leading-6 text-ink-bright">Notification timing</Text>
        {!draft && (
          <TouchableOpacity onPress={startEditing} accessibilityRole="button" accessibilityLabel="Edit notification timing" hitSlop={12} activeOpacity={PRESSED_OPACITY} className="min-h-11 justify-center">
            <Text className="font-sans-semibold text-[14px] leading-5 text-gold">Edit</Text>
          </TouchableOpacity>
        )}
      </View>

      {!draft ? (
        <Text className="mt-3 font-sans text-[14px] leading-5 text-ink-soft">
          {settings.mode === "default" ? "Default: " : "Custom: "}
          {describeOffsets(settings.offsets_days)} at {formatTime(settings.hour, settings.minute)}
        </Text>
      ) : (
        <View className="mt-3">
          <View className="flex-row gap-2 mb-3">
            {(["default", "custom"] as ReminderNotificationMode[]).map((mode) => (
              <TouchableOpacity
                key={mode}
                accessibilityRole="button"
                accessibilityLabel={mode === "default" ? "Default timing" : "Custom timing"}
                accessibilityState={{ selected: draft.mode === mode }}
                onPress={() => {
                  if (mode !== draft.mode) haptic.select();
                  setDraft({ ...draft, mode });
                }}
                activeOpacity={PRESSED_OPACITY}
                className={chipClass(draft.mode === mode)}
              >
                <Text maxFontSizeMultiplier={1.3}
                  className={chipTextClass(draft.mode === mode)}
                >
                  {mode === "default" ? "Default (7/3/1/0 @ 9:00 AM)" : "Custom"}
                </Text>
              </TouchableOpacity>
            ))}
          </View>

          {draft.mode === "custom" && (
            <>
              <Text className="font-sans text-[14px] leading-5 text-ink-soft mb-2">
                Notify this many days before due
              </Text>
              <View className="mb-3">
                <DaysBeforeDueField
                  value={draft.offsets}
                  onChange={(offsets) => setDraft({ ...draft, offsets })}
                />
              </View>

              <Text className="font-sans text-[14px] leading-5 text-ink-soft mb-2">Time</Text>
              <View className="mb-3">
                <TimeField
                  hour={draft.hour}
                  minute={draft.minute}
                  onChange={(h, m) => setDraft({ ...draft, hour: h, minute: m })}
                />
              </View>
            </>
          )}

          <View className="gap-3">
            <SilverButton label={isPending ? "Saving..." : "Save"} onPress={handleSave} disabled={isPending} full />
            <SilverButton label="Cancel" variant="secondary" onPress={() => setDraft(null)} disabled={isPending} full />
          </View>
        </View>
      )}
    </Plate>
  );
}
