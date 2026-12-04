import { haptic, PRESSED_OPACITY } from "@/constants/motion";
import { palette } from "@/constants/palette";
import { Ionicons } from "@expo/vector-icons";
import { BottomTabBarProps } from "@react-navigation/bottom-tabs";
import { LinearGradient } from "expo-linear-gradient";
import { Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

type Meta = { label: string; icon: keyof typeof Ionicons.glyphMap };
const META: Record<string, Meta> = {
  index: { label: "Home", icon: "home-outline" },
  asset: { label: "Assets", icon: "wallet-outline" },
  transactions: { label: "Transactions", icon: "swap-horizontal-outline" },
  liability: { label: "Liabilities", icon: "card-outline" },
  "document-vault": { label: "Vault", icon: "lock-closed-outline" },
};

/**
 * The floating dock: an inset plate holding the five destinations. It is a
 * standard tab bar underneath (selected state, accessible names, tab events);
 * only its shape is custom. The hidden zakat-tracker route is not listed.
 */
export function Dock({ state, navigation }: BottomTabBarProps) {
  const insets = useSafeAreaInsets();
  const routes = state.routes.filter((r) => META[r.name]);
  // Hidden routes (e.g. zakat-tracker) are pushed-style screens: no dock.
  if (!META[state.routes[state.index]?.name]) return null;
  return (
    <View
      pointerEvents="box-none"
      style={{ position: "absolute", left: 24, right: 24, bottom: Math.max(insets.bottom, 12) + 8 }}
    >
      <View
        style={{
          height: 64,
          borderRadius: 22,
          backgroundColor: palette.plate,
          shadowColor: "#000",
          shadowOpacity: 0.65,
          shadowRadius: 18,
          shadowOffset: { width: 0, height: 12 },
          elevation: 10,
        }}
      >
        <View style={{ flex: 1, borderRadius: 22, overflow: "hidden" }}>
          <LinearGradient colors={[palette.plateHi, palette.plate]} style={StyleSheet.absoluteFill} />
          <View
            pointerEvents="none"
            style={{ position: "absolute", top: 0, left: 0, right: 0, height: 1, backgroundColor: palette.highlight }}
          />
          <View accessibilityRole="tablist" className="flex-1 flex-row items-center justify-around">
            {routes.map((route) => {
              const meta = META[route.name];
              const focused = state.routes[state.index]?.key === route.key;
              return (
                <Pressable
                  key={route.key}
                  accessibilityRole="tab"
                  accessibilityLabel={meta.label}
                  accessibilityState={{ selected: focused }}
                  onPress={() => {
                    haptic.select();
                    const event = navigation.emit({ type: "tabPress", target: route.key, canPreventDefault: true });
                    if (!focused && !event.defaultPrevented) navigation.navigate(route.name, route.params);
                  }}
                  style={({ pressed }) => ({
                    width: 48,
                    height: 48,
                    borderRadius: 14,
                    alignItems: "center",
                    justifyContent: "center",
                    opacity: pressed ? PRESSED_OPACITY : 1,
                    backgroundColor: focused ? palette.ground : "transparent",
                    borderWidth: 1,
                    borderColor: focused ? palette.verdigris : "transparent",
                  })}
                >
                  <Ionicons
                    name={meta.icon}
                    size={22}
                    color={focused ? palette.verdigrisLt : palette.inkSoft}
                  />
                </Pressable>
              );
            })}
          </View>
          <View
            pointerEvents="none"
            style={[StyleSheet.absoluteFill, { borderRadius: 22, borderWidth: 1, borderColor: palette.hairlineSoft }]}
          />
        </View>
      </View>
    </View>
  );
}
