import { palette } from "@/constants/palette";
import { Switch, Text, TouchableOpacity, View } from "react-native";

type Props = {
  title: string;
  description: string;
  value: boolean;
  onValueChange: (v: boolean) => void;
  disabled?: boolean;
};

/** A labelled on/off row for sheets. The whole row is the tap target. */
export function SwitchRow({ title, description, value, onValueChange, disabled }: Props) {
  return (
    <TouchableOpacity
      onPress={() => !disabled && onValueChange(!value)}
      disabled={disabled}
      activeOpacity={0.7}
      accessibilityRole="switch"
      accessibilityLabel={title}
      accessibilityHint={description}
      accessibilityState={{ checked: value, disabled: !!disabled }}
      className={`min-h-[56px] flex-row items-center justify-between rounded-2xl border bg-ground-hi px-4 py-3 ${
        value ? "border-verdigris-lt" : "border-verdigris-deep"
      } ${disabled ? "opacity-50" : ""}`}
    >
      <View className="flex-1 pr-3">
        <Text className="font-sans-semibold text-[14px] leading-5 text-ink">{title}</Text>
        <Text className="mt-0.5 font-sans text-[13px] leading-[18px] text-ink-soft">{description}</Text>
      </View>
      <View pointerEvents="none">
        <Switch
          value={value}
          disabled={disabled}
          trackColor={{ false: palette.trackOff, true: palette.verdigris }}
          thumbColor={palette.ink}
        />
      </View>
    </TouchableOpacity>
  );
}
