import { duration, easeOut } from "@/constants/motion";
import { palette } from "@/constants/palette";
import { ReactNode } from "react";
import { Modal, View, ViewStyle } from "react-native";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import Animated, { FadeIn, FadeInDown, useReducedMotion } from "react-native-reanimated";

type Props = {
  visible: boolean;
  onClose: () => void;
  /** Extra scrim styling (e.g. top padding to keep a tall sheet below the status bar). */
  scrimStyle?: ViewStyle;
  /**
   * Quick-add mode: the parent already provides the Modal, keyboard avoidance
   * and scrim, so this renders only its children (when visible).
   */
  embedded?: boolean;
  children: ReactNode;
};

/** Modal + keyboard avoidance + scrim around a bottom Sheet. */
export function SheetHost({ visible, onClose, scrimStyle, embedded, children }: Props) {
  const reduce = useReducedMotion();
  // Swapping forms inside the quick-add popup: the incoming sheet eases up and in.
  if (embedded) {
    if (!visible) return null;
    return (
      <Animated.View
        entering={reduce ? FadeIn.duration(duration.fast) : FadeInDown.duration(duration.base).easing(easeOut).withInitialValues({ transform: [{ translateY: 14 }] })}
      >
        {children}
      </Animated.View>
    );
  }
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior="padding" className="flex-1">
        <View className="flex-1 justify-end" style={[{ backgroundColor: palette.scrim }, scrimStyle]}>
          {children}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
