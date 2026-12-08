import { haptic, PRESSED_OPACITY } from "@/constants/motion";
import { palette } from "@/constants/palette";
import { Ionicons } from "@expo/vector-icons";
import { Pressable, View } from "react-native";

type Props = {
  icon: keyof typeof Ionicons.glyphMap;
  /** Required: icon-only buttons need an accessible name. */
  label: string;
  onPress: () => void;
  /** Skip the selection haptic for buttons that fire their own. */
  silent?: boolean;
  disabled?: boolean;
  /** A small ember dot on the plate: something behind this button needs a look. Say what in `label`. */
  alert?: boolean;
};

/**
 * Header icon button: a 34px round plate inside a 44px hit area. The single
 * implementation for every screen; do not hand-roll these.
 */
export function IconButton({ icon, label, onPress, silent, disabled, alert }: Props) {
  return (
    <Pressable
      onPress={() => {
        if (!silent) haptic.select();
        onPress();
      }}
      disabled={disabled}
      hitSlop={4}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      style={({ pressed }) => ({ opacity: disabled ? 0.35 : pressed ? PRESSED_OPACITY : 1 })}
      className="h-11 w-11 items-center justify-center"
    >
      <View
        style={{
          width: 34,
          height: 34,
          borderRadius: 17,
          backgroundColor: palette.plate,
          borderWidth: 1,
          borderColor: palette.hairline,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <Ionicons name={icon} size={18} color={palette.ink} />
        {alert && (
          <View
            style={{
              position: "absolute",
              top: -1,
              right: -1,
              width: 10,
              height: 10,
              borderRadius: 5,
              backgroundColor: palette.ember,
              borderWidth: 2,
              borderColor: palette.ground,
            }}
          />
        )}
      </View>
    </Pressable>
  );
}
