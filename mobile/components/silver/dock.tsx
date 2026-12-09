import { QuickAdd, type QuickAddMode } from "@/components/silver/quick-add";
import { DOCK_BAR_HEIGHT } from "@/components/silver/screen-frame";
import { getDestination, type Destination } from "@/constants/destinations";
import { dockSlotsAtom } from "@/state/dock.state";
import { TabActions } from "@react-navigation/native";
import { useAtomValue } from "jotai";
import { duration, easeOut, haptic, PRESSED_OPACITY } from "@/constants/motion";
import { palette } from "@/constants/palette";
import { Ionicons } from "@expo/vector-icons";
import { BottomTabBarProps } from "@react-navigation/bottom-tabs";
import { useEffect, useState } from "react";
import { InteractionManager, Pressable, Text, View } from "react-native";
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

/** Which quick-add form the centre "+" starts on per page; others start on transaction (see page-add.tsx). */
const ADD_MODE: Record<string, QuickAddMode> = {
  index: "asset",
  transactions: "transaction",
  liability: "commitment",
  "tab-goals": "goal",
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

/** Route of the More page, the bar's fixed last tab. */
export const MORE_TAB = "tab-more";
const BAR_HEIGHT = DOCK_BAR_HEIGHT;
const ADD_SIZE = 56;

/**
 * Full-width bottom bar: three user-arranged tabs (More > Customize tab bar)
 * around a raised round "add" button, then a fixed More button. Every slot is
 * a real tab (selected state, accessible names, tab events).
 */
export function Dock({ state, navigation }: BottomTabBarProps) {
  const insets = useSafeAreaInsets();
  const slotIds = useAtomValue(dockSlotsAtom);
  const [addVisible, setAddVisible] = useState(false);
  const reduce = useReducedMotion();
  const addScale = useSharedValue(1);
  const addStyle = useAnimatedStyle(() => ({ transform: [{ scale: addScale.value }] }));
  const currentName = state.routes[state.index]?.name ?? "";
  const slots = slotIds.map(getDestination).filter((d): d is Destination => !!d);
  const onMore = currentName === MORE_TAB;
  const pinned = onMore || slots.some((d) => d.tab === currentName);
  const firstTab = slots[0]?.tab;

  // The current tab was just unpinned (e.g. from the settings screen above it):
  // move to the first slot. The bar stays drawn meanwhile (with no tab
  // highlighted) so that, if the jump is ever dropped, the user is never left
  // on a screen with no way to navigate.
  useEffect(() => {
    if (!pinned && firstTab) navigation.dispatch(TabActions.jumpTo(firstTab));
  }, [pinned, firstTab, navigation]);

  const left = slots.slice(0, 2);
  const right = slots.slice(2);

  const renderMore = () => {
    const route = state.routes.find((r) => r.name === MORE_TAB);
    return (
      <Pressable
        key="more"
        accessibilityRole="tab"
        accessibilityLabel="More"
        accessibilityState={{ selected: onMore }}
        onPress={() => {
          haptic.select();
          if (!route) return;
          const event = navigation.emit({ type: "tabPress", target: route.key, canPreventDefault: true });
          if (!onMore && !event.defaultPrevented) navigation.navigate(route.name, route.params);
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
        <TabIcon focused={onMore} name="grid" outline="grid-outline" />
        <Text
          maxFontSizeMultiplier={1.2}
          numberOfLines={1}
          style={{ fontSize: 11, lineHeight: 14, fontWeight: onMore ? "600" : "400", color: onMore ? palette.verdigrisLt : palette.inkSoft }}
        >
          More
        </Text>
      </Pressable>
    );
  };

  const renderTab = (dest: Destination) => {
    const route = state.routes.find((r) => r.name === dest.tab);
    const focused = !!route && state.routes[state.index]?.key === route.key;
    return (
      <Pressable
        key={dest.id}
        accessibilityRole="tab"
        accessibilityLabel={dest.label}
        accessibilityState={{ selected: focused }}
        onPress={() => {
          haptic.select();
          if (!route) return;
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
        <TabIcon focused={focused} name={dest.iconFocused} outline={dest.icon} />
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
          {dest.short}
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
    </>
  );
}
