import { AddAssetModal } from "@/components/asset/add-asset";
import { GoalSheet } from "@/components/goals/goal-sheet";
import { AddDebtModal } from "@/components/liability/add-liability";
import { AddTransactionModal } from "@/components/transactions/add-transaction-modal";
import { duration, easeOut, haptic } from "@/constants/motion";
import { palette } from "@/constants/palette";
import { useEffect, useState } from "react";
import { LayoutChangeEvent, Modal, Pressable, Text, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from "react-native-reanimated";
import { SheetDragContext } from "./sheet";
import { useSheetDrag } from "./sheet-host";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

export type QuickAddMode = "transaction" | "asset" | "commitment" | "goal";
type Mode = QuickAddMode;

const MODES: { value: Mode; label: string }[] = [
  { value: "transaction", label: "Transaction" },
  { value: "asset", label: "Asset" },
  { value: "commitment", label: "Commitment" },
  { value: "goal", label: "Goal" },
];

/**
 * The centre "+" popup. Opens on the form for the current page (Home → asset,
 * Activity → transaction, Commitment → commitment); the strip under the title
 * switches between the transaction, asset, commitment and goal forms. Each form
 * is the app's existing add sheet — only one is open at a time.
 */
export function QuickAdd({
  visible,
  onClose,
  initialMode = "transaction",
}: {
  visible: boolean;
  onClose: () => void;
  initialMode?: Mode;
}) {
  const [mode, setMode] = useState<Mode>(initialMode);
  const insets = useSafeAreaInsets();
  const reduce = useReducedMotion();
  const { gesture: dragGesture, style: dragStyle } = useSheetDrag(visible, onClose);
  const [trackWidth, setTrackWidth] = useState(0);
  const index = useSharedValue(0);
  const segWidth = trackWidth > 0 ? (trackWidth - 6) / MODES.length : 0;

  useEffect(() => {
    const i = MODES.findIndex((m) => m.value === mode);
    index.value = reduce ? i : withTiming(i, { duration: duration.base, easing: easeOut });
  }, [mode, reduce, index]);

  const pillStyle = useAnimatedStyle(() => ({ transform: [{ translateX: index.value * segWidth }] }));

  // Start on the form that matches the page the popup was opened from.
  useEffect(() => {
    if (visible) setMode(initialMode);
  }, [visible, initialMode]);

  const switcher = (
    <View
      accessibilityRole="tablist"
      onLayout={(e: LayoutChangeEvent) => setTrackWidth(e.nativeEvent.layout.width)}
      style={{
        flexDirection: "row",
        padding: 3,
        borderRadius: 14,
        backgroundColor: palette.ground,
        borderWidth: 1,
        borderColor: palette.hairlineSoft,
      }}
    >
      {segWidth > 0 ? (
        <Animated.View
          pointerEvents="none"
          style={[
            { position: "absolute", top: 3, left: 3, width: segWidth, bottom: 3, borderRadius: 11, backgroundColor: palette.verdigrisDeep },
            pillStyle,
          ]}
        />
      ) : null}
      {MODES.map((m) => {
        const selected = mode === m.value;
        return (
          <Pressable
            key={m.value}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            onPress={() => {
              if (selected) return;
              haptic.select();
              setMode(m.value);
            }}
            style={{
              flex: 1,
              minHeight: 40,
              alignItems: "center",
              justifyContent: "center",
              borderRadius: 11,
            }}
          >
            <Text
              maxFontSizeMultiplier={1.2}
              numberOfLines={1}
              style={{
                fontSize: 13,
                fontWeight: selected ? "600" : "400",
                color: selected ? palette.inkBright : palette.inkSoft,
              }}
            >
              {m.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );

  // One Modal for the whole popup; switching modes only swaps the sheet inside it,
  // so nothing closes and reopens. The three forms stay mounted to keep their state.
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <GestureHandlerRootView style={{ flex: 1 }}>
      <KeyboardAvoidingView behavior="padding" className="flex-1">
        <View
          className="flex-1 justify-end"
          style={{ paddingTop: insets.top + 24, backgroundColor: palette.scrim }}
        >
          <SheetDragContext.Provider value={dragGesture}>
          <Animated.View style={[{ flexShrink: 1, minHeight: 0 }, dragStyle]}>
          <AddTransactionModal embedded visible={visible && mode === "transaction"} onClose={onClose} switcher={switcher} />
          <AddAssetModal embedded visible={visible && mode === "asset"} onClose={onClose} switcher={switcher} />
          <AddDebtModal
            embedded
            visible={visible && mode === "commitment"}
            onClose={onClose}
            switcher={switcher}
            initialCategory="Commitment"
          />
          <GoalSheet embedded visible={visible && mode === "goal"} onClose={onClose} switcher={switcher} />
          </Animated.View>
          </SheetDragContext.Provider>
        </View>
      </KeyboardAvoidingView>
      </GestureHandlerRootView>
    </Modal>
  );
}
