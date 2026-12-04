import { useEffect } from "react";
import { LinearGradient } from "expo-linear-gradient";
import { Modal, StyleSheet, Text, View } from "react-native";
import Animated, { FadeIn, FadeInDown, useReducedMotion } from "react-native-reanimated";
import { duration, easeOut, haptic } from "@/constants/motion";
import { palette } from "@/constants/palette";
import { SilverButton } from "@/components/silver/silver-button";

interface ConfirmDeleteModalProps {
  visible: boolean;
  title: string;
  description: string;
  onCancel: () => void;
  onConfirm: () => void;
  isLoading?: boolean;
}

export function ConfirmDeleteModal({
  visible,
  title,
  description,
  onCancel,
  onConfirm,
  isLoading = false,
}: ConfirmDeleteModalProps) {
  const reduceMotion = useReducedMotion();

  useEffect(() => {
    if (visible) haptic.select();
  }, [visible]);

  // Slide-and-fade in; the native "fade" Modal handles the faster exit.
  const entering = reduceMotion
    ? FadeIn.duration(duration.base).easing(easeOut)
    : FadeInDown.duration(duration.base).easing(easeOut);

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onCancel}
    >
      <View
        style={{ backgroundColor: palette.scrim }}
        className="flex-1 items-center justify-center px-6"
      >
        <Animated.View entering={entering} className="w-full">
          <View style={{ borderRadius: 24, overflow: "hidden", backgroundColor: palette.plate }}>
            <LinearGradient colors={[palette.plateHi, palette.ground]} style={StyleSheet.absoluteFill} />
            <View className="p-6">
              <Text
                accessibilityRole="header"
                className="text-ink-bright text-[20px] leading-7 font-sans-semibold mb-2"
              >
                {title}
              </Text>
              <Text className="text-ink-soft text-[14px] leading-5 font-sans">
                {description}
              </Text>

              <View className="mt-6 gap-3">
                <SilverButton
                  label={isLoading ? "Deleting..." : "Delete"}
                  variant="danger"
                  onPress={onConfirm}
                  disabled={isLoading}
                  full
                />
                <SilverButton label="Cancel" variant="secondary" onPress={onCancel} disabled={isLoading} full />
              </View>
            </View>
            <View
              pointerEvents="none"
              style={[StyleSheet.absoluteFill, { borderRadius: 24, borderWidth: 1, borderColor: palette.hairline }]}
            />
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
}
