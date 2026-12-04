import { Ionicons } from "@expo/vector-icons";
import DateTimePicker, { DateTimePickerAndroid } from "@react-native-community/datetimepicker";
import { useState } from "react";
import { palette } from "@/constants/palette";
import { haptic, PRESSED_OPACITY } from "@/constants/motion";
import { Modal, Platform, Pressable, Text, View } from "react-native";
import { boxClass } from "@/components/silver/field-styles";
import { Sheet } from "@/components/silver/sheet";
import { SilverButton } from "@/components/silver/silver-button";

/** Reads an ISO timestamp's UTC calendar day into a local noon Date, so the
 * native picker displays the same day regardless of device timezone. */
export function isoToCalendarDate(iso: string): Date {
  const d = new Date(iso);
  return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 12);
}

/** Inverse of isoToCalendarDate — a UTC-midnight ISO timestamp for the picked calendar day. */
export function calendarDateToIso(date: Date): string {
  return new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate())).toISOString();
}

/** Today's date as a local-noon calendar Date, for default field values. */
export function today(): Date {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12);
}

function formatDisplay(date: Date | null): string {
  if (!date) return "Select date";
  return date.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
}

type Props = {
  value: Date | null;
  onChange: (date: Date) => void;
  minimumDate?: Date;
  maximumDate?: Date;
  accentColor?: string;
};

/** Tappable field that opens the platform's native calendar picker. */
export function DateField({ value, onChange, minimumDate, maximumDate, accentColor = palette.gold }: Props) {
  const [iosPickerVisible, setIosPickerVisible] = useState(false);
  const [focused, setFocused] = useState(false);
  const [draftDate, setDraftDate] = useState<Date>(value ?? today());

  const openPicker = () => {
    const base = value ?? today();
    if (Platform.OS === "android") {
      DateTimePickerAndroid.open({
        value: base,
        mode: "date",
        minimumDate,
        maximumDate,
        onChange: (event, selected) => {
          setFocused(false);
          if (event.type === "set" && selected) onChange(selected);
        },
      });
    } else {
      setDraftDate(base);
      setIosPickerVisible(true);
    }
  };

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Choose date, ${formatDisplay(value)}`}
        onPress={() => {
          haptic.select();
          setFocused(true);
          openPicker();
        }}
        style={({ pressed }) => ({
          opacity: pressed ? PRESSED_OPACITY : 1,
          borderColor: focused || iosPickerVisible ? palette.gold : palette.verdigrisDeep,
        })}
        className={`${boxClass} justify-between`}
      >
        <View className="flex-row items-center gap-2.5">
          <Ionicons name="calendar-outline" size={17} color={accentColor} />
          <Text className={value ? "text-ink text-[15px] leading-5 font-sans" : "text-ink-soft text-[15px] leading-5 font-sans"}>
            {formatDisplay(value)}
          </Text>
        </View>
        <Ionicons name="chevron-down" size={15} color={palette.inkSoft} />
      </Pressable>

      {Platform.OS === "ios" && (
        <Modal
          visible={iosPickerVisible}
          transparent
          animationType="fade"
          onRequestClose={() => {
            setIosPickerVisible(false);
            setFocused(false);
          }}
        >
          <View
            style={{ backgroundColor: palette.scrim }}
            className="flex-1 justify-end"
          >
            <Sheet
              title="Choose date"
              onClose={() => {
                setIosPickerVisible(false);
                setFocused(false);
              }}
            >
            <View>
              <DateTimePicker
                value={draftDate}
                mode="date"
                display="inline"
                themeVariant="dark"
                accentColor={palette.gold}
                minimumDate={minimumDate}
                maximumDate={maximumDate}
                onChange={(_event, selected) => {
                  if (selected) setDraftDate(selected);
                }}
              />
              <View className="flex-row gap-3 mt-3">
                <View className="flex-1">
                  <SilverButton
                    label="Cancel"
                    variant="text"
                    onPress={() => {
                      setIosPickerVisible(false);
                      setFocused(false);
                    }}
                    full
                  />
                </View>
                <View className="flex-1">
                  <SilverButton
                    label="Done"
                    onPress={() => {
                      onChange(draftDate);
                      setIosPickerVisible(false);
                      setFocused(false);
                    }}
                    full
                  />
                </View>
              </View>
            </View>
            </Sheet>
          </View>
        </Modal>
      )}
    </>
  );
}
