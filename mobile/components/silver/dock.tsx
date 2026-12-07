import { MoreSheet } from "@/components/silver/more-sheet";
import { QuickAdd } from "@/components/silver/quick-add";
import { duration, easeOut, haptic, PRESSED_OPACITY } from "@/constants/motion";
import { palette } from "@/constants/palette";
import { Ionicons } from "@expo/vector-icons";
import { BottomTabBarProps } from "@react-navigation/bottom-tabs";
import { useEffect, useState } from "react";
import { InteractionManager, Pressable, Text, View } from "react-native";
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

type Meta = { label: string; icon: keyof typeof Ionicons.glyphMap; iconFocused: keyof typeof Ionicons.glyphMap };
const META: Record<string, Meta> = {
  index: { label: "Home", icon: "home-outline", iconFocused: "home" },
  transactions: { label: "Activity", icon: "swap-horizontal-outline", iconFocused: "swap-horizontal" },
  liability: { label: "Commitment", icon: "card-outline", iconFocused: "card" },
};

/** Which add form the centre "+" opens on each page. */
const ADD_MODE: Record<string, "transaction" | "asset" | "commitment"> = {
  index: "asset",
  transactions: "transaction",
  liability: "commitment",
};

/** Icon that lifts slightly when its tab becomes active. */
function TabIcon({ focused, name, outline }: { focused: boolean; name: keyof typeof Ionicons.glyphMap; outline: keyof typeof Ionicons.glyphMap }) {
  const reduce = useReducedMotion();
  const scale = useSharedValue(focused ? 1.12 : 1);
  const lift = useSharedValue(focused ? -2 : 0);
  useEffect(() => {
    const d = reduce ? 0 : duration.base;
    scale.value = withTiming(focused ? 1.12 : 1, { duration: d, easing: easeOut });
    lift.value = withTiming(focused ? -2 : 0, { duration: d, easing: easeOut });
  }, [focused, reduce, scale, lift]);
  const style = useAnimatedStyle(() => ({ transform: [{ translateY: lift.value }, { scale: scale.value }] }));
  return (
    <Animated.View style={style}>
      <Ionicons name={focused ? name : outline} size={22} color={focused ? palette.verdigrisLt : palette.inkSoft} />
    </Animated.View>
  );
}

const BAR_HEIGHT = 64;
const ADD_SIZE = 56;

/**
 * Full-width bottom bar: icon-over-label tabs with a raised round "add
 * transaction" button in the middle. It is a standard tab bar underneath
 * (selected state, accessible names, tab events). The hidden zakat-tracker
 * route is not listed and shows no bar.
 */
export function Dock({ state, navigation }: BottomTabBarProps) {
  const insets = useSafeAreaInsets();
  const [addVisible, setAddVisible] = useState(false);
  const [moreVisible, setMoreVisible] = useState(false);
  const reduce = useReducedMotion();
  const addScale = useSharedValue(1);
  const addStyle = useAnimatedStyle(() => ({ transform: [{ scale: addScale.value }] }));
  const currentName = state.routes[state.index]?.name ?? "";
  const routes = state.routes.filter((r) => META[r.name]);
  // Hidden routes (e.g. zakat-tracker) are pushed-style screens: no dock.
  if (!META[state.routes[state.index]?.name]) return null;

  const left = routes.slice(0, 2);
  const right = routes.slice(2);

  const renderMore = () => (
    <Pressable
      key="more"
      accessibilityRole="button"
      accessibilityLabel="More"
      onPress={() => {
        haptic.select();
        setMoreVisible(true);
      }}
      style={({ pressed }) => ({
        flex: 1,
        height: BAR_HEIGHT,
        alignItems: "center",
        justifyContent: "center",
        gap: 3,
        opacity: pressed ? PRESSED_OPACITY : 1,
      })}
    >
      <Ionicons name="grid-outline" size={22} color={palette.inkSoft} />
      <Text maxFontSizeMultiplier={1.2} numberOfLines={1} style={{ fontSize: 11, lineHeight: 14, color: palette.inkSoft }}>
        More...
      </Text>
    </Pressable>
  );

  const renderTab = (route: (typeof routes)[number]) => {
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
          flex: 1,
          height: BAR_HEIGHT,
          alignItems: "center",
          justifyContent: "center",
          gap: 3,
          opacity: pressed ? PRESSED_OPACITY : 1,
        })}
      >
        <TabIcon focused={focused} name={meta.iconFocused} outline={meta.icon} />
        <Text
          maxFontSizeMultiplier={1.2}
          numberOfLines={1}
          style={{
            fontSize: 11,
            lineHeight: 14,
            fontWeight: focused ? "600" : "400",
            color: focused ? palette.verdigrisLt : palette.inkSoft,
          }}
        >
          {meta.label}
        </Text>
      </Pressable>
    );
  };

  return (
    <>
      <View
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          bottom: 0,
          paddingBottom: insets.bottom,
          backgroundColor: palette.plate,
          borderTopWidth: 1,
          borderTopColor: palette.hairlineSoft,
          shadowColor: "#000",
          shadowOpacity: 0.5,
          shadowRadius: 14,
          shadowOffset: { width: 0, height: -6 },
          elevation: 12,
        }}
      >
        <View accessibilityRole="tablist" style={{ height: BAR_HEIGHT, flexDirection: "row", alignItems: "center" }}>
          {left.map(renderTab)}

          <View style={{ width: ADD_SIZE + 20, height: BAR_HEIGHT, alignItems: "center" }}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Add"
              onPressIn={() => {
                addScale.value = withTiming(reduce ? 1 : 0.88, { duration: duration.fast, easing: easeOut });
              }}
              onPressOut={() => {
                addScale.value = withTiming(1, { duration: duration.base, easing: easeOut });
              }}
              onPress={() => {
                haptic.select();
                // Presenting a native Modal while a tab transition is still running can be
                // silently dropped, so wait for navigation interactions to finish first.
                InteractionManager.runAfterInteractions(() => requestAnimationFrame(() => setAddVisible(true)));
              }}
              style={({ pressed }) => ({
                position: "absolute",
                top: -ADD_SIZE / 2 + 8,
                width: ADD_SIZE,
                height: ADD_SIZE,
                borderRadius: ADD_SIZE / 2,
                alignItems: "center",
                justifyContent: "center",
                backgroundColor: palette.verdigris,
                borderWidth: 4,
                borderColor: palette.ground,
                opacity: pressed ? 0.9 : 1,
                shadowColor: palette.verdigris,
                shadowOpacity: 0.45,
                shadowRadius: 10,
                shadowOffset: { width: 0, height: 4 },
                elevation: 8,
              })}
            >
              <Animated.View style={addStyle}>
                <Ionicons name="add" size={30} color={palette.inkBright} />
              </Animated.View>
            </Pressable>
          </View>

          {right.map(renderTab)}
          {renderMore()}
        </View>
      </View>

      <QuickAdd visible={addVisible} onClose={() => setAddVisible(false)} initialMode={ADD_MODE[currentName] ?? "transaction"} />
      <MoreSheet visible={moreVisible} onClose={() => setMoreVisible(false)} />
    </>
  );
}
