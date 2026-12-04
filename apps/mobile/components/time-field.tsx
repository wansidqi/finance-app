import { Ionicons } from "@expo/vector-icons";
import DateTimePicker, { DateTimePickerAndroid } from "@react-native-community/datetimepicker";
import { useState } from "react";
import { palette } from "@/constants/palette";
import { haptic, PRESSED_OPACITY } from "@/constants/motion";
import { Modal, Platform, Pressable, Text, View } from "react-native";
import { boxClass } from "@/components/silver/field-styles";
import { Sheet } from "@/components/silver/sheet";
import { SilverButton } from "@/components/silver/silver-button";

function pad(n: number) {
  return n.toString().padStart(2, "0");
}

function formatTime(hour: number, minute: number): string {
  const period = hour >= 12 ? "PM" : "AM";
  const displayHour = hour % 12 === 0 ? 12 : hour % 12;
  return `${displayHour}:${pad(minute)} ${period}`;
}

function timeToDate(hour: number, minute: number): Date {
  const d = new Date();
  d.setHours(hour, minute, 0, 0);
  return d;
}

type Props = {
  hour: number;
  minute: number;
  onChange: (hour: number, minute: number) => void;
  accentColor?: string;
};

/** Tappable field that opens the platform's native time picker — mirrors DateField's Android-dialog/iOS-modal split. */
export function TimeField({ hour, minute, onChange, accentColor = palette.gold }: Props) {
  const [iosPickerVisible, setIosPickerVisible] = useState(false);
  const [focused, setFocused] = useState(false);
  const [draftTime, setDraftTime] = useState<Date>(timeToDate(hour, minute));

  const openPicker = () => {
    const base = timeToDate(hour, minute);
    if (Platform.OS === "android") {
      DateTimePickerAndroid.open({
        value: base,
        mode: "time",
        is24Hour: false,
        onChange: (event, selected) => {
          setFocused(false);
          if (event.type === "set" && selected) {
            onChange(selected.getHours(), selected.getMinutes());
          }
        },
      });
    } else {
      setDraftTime(base);
      setIosPickerVisible(true);
    }
  };

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Choose time, ${formatTime(hour, minute)}`}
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
          <Ionicons name="time-outline" size={17} color={accentColor} />
          <Text className="text-ink text-[15px] leading-5 font-sans">{formatTime(hour, minute)}</Text>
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
              title="Choose time"
              onClose={() => {
                setIosPickerVisible(false);
                setFocused(false);
              }}
            >
            <View>
              <DateTimePicker
                value={draftTime}
                mode="time"
                display="spinner"
                themeVariant="dark"
                accentColor={palette.gold}
                onChange={(_event, selected) => {
                  if (selected) setDraftTime(selected);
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
                      onChange(draftTime.getHours(), draftTime.getMinutes());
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
