import { ReactNode } from "react";
import { Keyboard, Pressable, StyleProp, ViewStyle } from "react-native";

/**
 * Tapping empty space inside hides the keyboard. Inputs and buttons inside keep
 * their own touches (they claim the responder first), and scrolling still works.
 * Used by `Sheet` and `ScreenFrame` so every form and screen behaves the same.
 */
export function DismissKeyboard({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return (
    <Pressable
      onPress={Keyboard.dismiss}
      accessible={false}
      focusable={false}
      android_ripple={null}
      style={style}
    >
      {children}
    </Pressable>
  );
}
