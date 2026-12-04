import React, { useEffect } from "react";
import { LinearGradient } from "expo-linear-gradient";
import {
  Modal,
  View,
  Text,
  ScrollView,
  StyleSheet,
} from "react-native";
import * as Clipboard from "expo-clipboard";
import Animated, { FadeIn, FadeInDown, useReducedMotion } from "react-native-reanimated";
import { duration, easeOut, haptic } from "@/constants/motion";
import { palette } from "@/constants/palette";
import { SilverButton } from "@/components/silver/silver-button";

interface ErrorModalProps {
  visible: boolean;
  error: unknown;
  onClose: () => void;
}

export const ErrorModal = ({ visible, error, onClose }: ErrorModalProps) => {
  const errorString = JSON.stringify(error, null, 2);
  const reduceMotion = useReducedMotion();
  const entering = reduceMotion
    ? FadeIn.duration(duration.base).easing(easeOut)
    : FadeInDown.duration(duration.base).easing(easeOut);

  useEffect(() => {
    if (!visible) return;
    haptic.error();
    const timer = setTimeout(onClose, 10000);
    return () => clearTimeout(timer);
  }, [visible]);

  const handleCopy = async () => {
    await Clipboard.setStringAsync(errorString);
  };

  return (
    <Modal transparent visible={visible} animationType="fade">
      {/* overlay */}
      <View
        style={{ backgroundColor: palette.scrim }}
        className="flex-1 justify-center px-6"
      >
        <Animated.View entering={entering}>
          <View style={{ borderRadius: 24, overflow: "hidden", backgroundColor: palette.plate }}>
            <LinearGradient colors={[palette.plateHi, palette.ground]} style={StyleSheet.absoluteFill} />
            <View className="p-6">
              {/* header */}
              <View className="mb-4">
                <Text
                  accessibilityRole="header"
                  className="text-ink-bright text-[20px] leading-7 font-sans-semibold"
                >
                  Something went wrong
                </Text>
                <Text className="text-ink-soft text-[14px] leading-5 font-sans mt-1">
                  An unexpected error occurred
                </Text>
              </View>

              {/* error body */}
              <ScrollView
                className="max-h-60 rounded-2xl bg-ground-hi border border-verdigris-deep p-3"
                showsVerticalScrollIndicator={false}
              >
                <Text className="text-ember text-[12px] leading-4 font-sans">
                  {errorString}
                </Text>
              </ScrollView>

              {/* actions */}
              <View className="mt-6 gap-3">
                <SilverButton label="Close" variant="primary" onPress={onClose} full />
                <SilverButton label="Copy" variant="secondary" onPress={handleCopy} full />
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
};
