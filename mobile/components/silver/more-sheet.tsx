import { haptic, PRESSED_OPACITY } from "@/constants/motion";
import { palette } from "@/constants/palette";
import { DESTINATIONS } from "@/constants/destinations";
import { dockSlotsAtom } from "@/state/dock.state";
import { Ionicons } from "@expo/vector-icons";
import { useRouter, type Href } from "expo-router";
import { useAtomValue } from "jotai";
import { useEffect, useRef } from "react";
import { Animated, Modal, PanResponder, Pressable, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

type Item = { label: string; hint: string; icon: keyof typeof Ionicons.glyphMap; href: Href };

const CUSTOMIZE: Item = {
  label: "Customize tab bar",
  hint: "Choose and arrange the tab bar shortcuts",
  icon: "options-outline",
  href: "/dock-settings",
};

/** Bottom sheet listing every destination not pinned to the tab bar. */
export function MoreSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const router = useRouter();
  const slots = useAtomValue(dockSlotsAtom);
  const items: Item[] = [
    // Pushed versions: opened from here they get a back button and no tab bar.
    ...DESTINATIONS.filter((d) => !slots.includes(d.id)).map((d) => ({ label: d.label, hint: d.hint, icon: d.icon, href: d.href })),
    CUSTOMIZE,
  ];
  const insets = useSafeAreaInsets();
  const translateY = useRef(new Animated.Value(0)).current;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (visible) translateY.setValue(0);
  }, [visible, translateY]);

  // Drag the top of the sheet (handle + title) down to dismiss.
  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: (_, g) => g.dy > 4 && Math.abs(g.dy) > Math.abs(g.dx),
      onPanResponderMove: (_, g) => translateY.setValue(Math.max(0, g.dy)),
      onPanResponderRelease: (_, g) => {
        if (g.dy > 90 || g.vy > 0.8) {
          onCloseRef.current();
        } else {
          Animated.spring(translateY, { toValue: 0, useNativeDriver: true, bounciness: 0 }).start();
        }
      },
      onPanResponderTerminate: () => {
        Animated.spring(translateY, { toValue: 0, useNativeDriver: true, bounciness: 0 }).start();
      },
    }),
  ).current;

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable
        accessibilityLabel="Close menu"
        onPress={onClose}
        style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.55)", justifyContent: "flex-end" }}
      >
        {/* Inner Pressable swallows taps so only the backdrop closes the sheet. */}
        <Animated.View
          style={{
            backgroundColor: palette.plate,
            borderTopLeftRadius: 24,
            borderTopRightRadius: 24,
            paddingTop: 10,
            paddingHorizontal: 16,
            paddingBottom: insets.bottom + 16,
            transform: [{ translateY }],
          }}
        >
          <View {...panResponder.panHandlers} accessibilityLabel="Drag down to close">
            <View
              style={{ alignSelf: "center", width: 40, height: 4, borderRadius: 2, backgroundColor: palette.hairlineSoft, marginBottom: 14 }}
            />
            <Text style={{ fontSize: 18, fontWeight: "600", color: palette.inkBright, marginBottom: 6, paddingHorizontal: 4 }}>More</Text>
          </View>
          {items.map((item) => (
            <Pressable
              key={item.label}
              accessibilityRole="button"
              accessibilityLabel={item.label}
              onPress={() => {
                haptic.select();
                onClose();
                router.push(item.href);
              }}
              style={({ pressed }) => ({
                flexDirection: "row",
                alignItems: "center",
                gap: 14,
                paddingVertical: 12,
                paddingHorizontal: 4,
                opacity: pressed ? PRESSED_OPACITY : 1,
              })}
            >
              <View
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: 12,
                  alignItems: "center",
                  justifyContent: "center",
                  backgroundColor: palette.ground,
                }}
              >
                <Ionicons name={item.icon} size={20} color={palette.verdigrisLt} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 15, fontWeight: "500", color: palette.inkBright }}>{item.label}</Text>
                <Text style={{ fontSize: 12, color: palette.inkSoft, marginTop: 1 }}>{item.hint}</Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={palette.inkSoft} />
            </Pressable>
          ))}
        </Animated.View>
      </Pressable>
    </Modal>
  );
}
