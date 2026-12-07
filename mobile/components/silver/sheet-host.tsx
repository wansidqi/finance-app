import { duration, easeOut } from "@/constants/motion";
import { palette } from "@/constants/palette";
import { ReactNode, useEffect } from "react";
import { Modal, View, ViewStyle, useWindowDimensions } from "react-native";
import { Gesture, GestureHandlerRootView } from "react-native-gesture-handler";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import Animated, {
  FadeIn,
  FadeInDown,
  runOnJS,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { SheetDragContext } from "./sheet";

/**
 * Drag-down-to-dismiss for a bottom sheet: the gesture follows the finger, then
 * either flies off (far or fast enough, calling `onClose`) or settles back.
 * Attach `gesture` via `SheetDragContext` and apply `style` to the sheet wrapper.
 */
export function useSheetDrag(visible: boolean, onClose: () => void) {
  const { height: screenHeight } = useWindowDimensions();
  const dragY = useSharedValue(0);

  const gesture = Gesture.Pan()
    .activeOffsetY(8)
    .failOffsetX([-24, 24])
    .onUpdate((e) => {
      dragY.value = Math.max(0, e.translationY);
    })
    .onEnd((e) => {
      if (e.translationY > 110 || e.velocityY > 900) {
        dragY.value = withTiming(screenHeight, { duration: duration.base, easing: easeOut }, (done) => {
          if (done) runOnJS(onClose)();
        });
      } else {
        dragY.value = withTiming(0, { duration: duration.base, easing: easeOut });
      }
    });
  const style = useAnimatedStyle(() => ({ transform: [{ translateY: dragY.value }] }));

  // Fresh position every time the sheet opens.
  useEffect(() => {
    if (visible) dragY.value = 0;
  }, [visible, dragY]);

  return { gesture, style };
}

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

/** Modal + keyboard avoidance + scrim around a bottom Sheet; drag the sheet header down to close. */
export function SheetHost({ visible, onClose, scrimStyle, embedded, children }: Props) {
  const reduce = useReducedMotion();
  const drag = useSheetDrag(visible, onClose);
  // Swapping forms inside the quick-add popup: the incoming sheet eases up and in.
  if (embedded) {
    if (!visible) return null;
    return (
      <Animated.View
        style={{ flexShrink: 1, minHeight: 0 }}
        entering={reduce ? FadeIn.duration(duration.fast) : FadeInDown.duration(duration.base).easing(easeOut).withInitialValues({ transform: [{ translateY: 14 }] })}
      >
        {children}
      </Animated.View>
    );
  }
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <GestureHandlerRootView style={{ flex: 1 }}>
        <KeyboardAvoidingView behavior="padding" className="flex-1">
          <View className="flex-1 justify-end" style={[{ backgroundColor: palette.scrim }, scrimStyle]}>
            <SheetDragContext.Provider value={drag.gesture}>
              <Animated.View style={[{ flexShrink: 1, minHeight: 0 }, drag.style]}>{children}</Animated.View>
            </SheetDragContext.Provider>
          </View>
        </KeyboardAvoidingView>
      </GestureHandlerRootView>
    </Modal>
  );
}
