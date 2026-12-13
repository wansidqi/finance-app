import { useMemo, useRef } from "react";
import {
  AnimationCurve,
  GestureRecognizerState,
  LongPressGestureRecognizer,
  TapGestureRecognizer,
  View,
  useSafeAreaInsets,
} from "nitro-ui-renderer";
import { useAtomValue } from "jotai";
import { haptic } from "../../constants/motion";
import { getDestination, normalizeDockSlots, type Destination } from "../../constants/destinations";
import { palette } from "../../constants/palette";
import { dockSlotsAtom } from "../../state/dock.state";
import { TAB_ROUTE_BY_DESTINATION_ID } from "../../hooks/use-destination-nav";
import { AppText } from "./app-text";
import { SilverIcon } from "./silver-icon";

/**
 * Full-width bottom bar, ported from mobile/components/silver/dock.tsx:
 * three user-arranged tabs (More > Customize tab bar) around a raised round
 * "add" button, then a fixed More button. Geometry is mobile's verbatim:
 * bar row 64px (+ bottom inset), centre "+" a 56px circle in a 76px slot
 * lifted 20px above the row, icon 22 with an 11px label under it (gap 3).
 * The focused icon rests at scale 1.12 / lift -2 in verdigrisLt with the
 * filled glyph; unfocused it is inkSoft with the outline glyph. Mobile
 * animates both with Reanimated; the renderer has no shared-value
 * animation, so the focused resting state is applied statically (the
 * press-in scale on "+" below still animates via the view animator).
 *
 * Wiring differs from mobile (see App.tsx): nitro-ui-navigation's
 * createBottomTabNavigator has no custom-tabBar prop and no option to
 * hide the native bar (TabNavigationOptions is title/icon/badge/lazy
 * only), so this Dock is rendered overlay-style by App's custom tab
 * switcher instead of as a BottomTabBarProps component. It therefore
 * takes plain props: the active route name (nitro tab route, or "More"),
 * a tab-press callback, and a centre-press callback (App owns the
 * QuickAddSheet and picks its initial mode from the active tab, as
 * mobile's ADD_MODE did).
 */

/** Route of the More page, the bar's fixed last tab (mobile MORE_TAB). */
export const MORE_TAB = "More";
const BAR_HEIGHT = 64;
const ADD_SIZE = 56;

type DockProps = {
  /** Active nitro tab route name ("Home", "Goals", …, or MORE_TAB). */
  activeRoute: string;
  /** Switch to another tab route (App's custom switcher). */
  onTabPress: (routeName: string) => void;
  /** Centre "+" tapped: App opens its QuickAddSheet. */
  onCentrePress: () => void;
};

function TabButton({
  label,
  icon,
  iconFocused,
  focused,
  onPress,
}: {
  label: string;
  icon: string;
  iconFocused: string;
  focused: boolean;
  onPress: () => void;
}) {
  const latest = useRef(onPress);
  latest.current = onPress;
  const tap = useMemo(() => {
    const recognizer = new TapGestureRecognizer();
    recognizer.onTap = () => {
      haptic.select();
      latest.current();
    };
    return recognizer;
  }, []);
  const color = focused ? palette.verdigrisLt : palette.inkSoft;
  return (
    <View
      layout={{ flex: 1, height: BAR_HEIGHT, alignItems: "center", justifyContent: "center", gap: 3 }}
      gestureRecognizers={[tap]}
    >
      <View style={{ scale: focused ? 1.12 : 1, translateY: focused ? -2 : 0 }}>
        <SilverIcon name={focused ? iconFocused : icon} size={22} color={color} />
      </View>
      <AppText
        fontWeight={focused ? "semibold" : "regular"}
        fontSize={11}
        lineHeight={14}
        color={color}
        numberOfLines={1}
      >
        {label}
      </AppText>
    </View>
  );
}

/** palette.verdigris at mobile's 0.45 shadow opacity (hex parsed live so themes track). */
function verdigrisAt(alpha: number): string {
  const n = parseInt(palette.verdigris.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
}

export function Dock({ activeRoute, onTabPress, onCentrePress }: DockProps) {
  const insets = useSafeAreaInsets();
  const verdigrisShadow = verdigrisAt(0.45);
  const slotIds = normalizeDockSlots(useAtomValue(dockSlotsAtom));
  const slots = slotIds.map(getDestination).filter((d): d is Destination => !!d);
  const onMore = activeRoute === MORE_TAB;

  const centreTap = useMemo(() => {
    const recognizer = new TapGestureRecognizer();
    recognizer.onTap = () => {
      haptic.select();
      onCentrePressRef.current();
    };
    return recognizer;
  }, []);
  const onCentrePressRef = useRef(onCentrePress);
  onCentrePressRef.current = onCentrePress;
  // Press-in shrink (mobile scales the "+" icon to 0.88 on press-in and
  // back to 1 on release): the zero-duration LongPress recognizer drives
  // the view animator, as in IconButton/SilverButton.
  const centrePress = useMemo(() => {
    const recognizer = new LongPressGestureRecognizer();
    recognizer.minimumPressDuration = 0;
    recognizer.onLongPress = (gesture, view) => {
      let scale: number | undefined;
      let opacity: number | undefined;
      if (gesture.state === GestureRecognizerState.Began) {
        scale = 0.88;
        opacity = 0.9;
      } else if (gesture.state === GestureRecognizerState.Ended || gesture.state === GestureRecognizerState.Cancelled) {
        scale = 1;
        opacity = 1;
      }
      if (scale === undefined) return;
      view.animate(0.12, AnimationCurve.EaseOut, () => {
        view.setScale(scale!, scale!, 1);
        if (opacity !== undefined) view.opacity = opacity;
      }).startAnimation();
    };
    return recognizer;
  }, []);

  const renderTab = (dest: Destination) => {
    const route = TAB_ROUTE_BY_DESTINATION_ID[dest.id];
    if (!route) return null;
    return (
      <TabButton
        key={dest.id}
        label={dest.short}
        icon={dest.icon}
        iconFocused={dest.iconFocused}
        focused={activeRoute === route}
        onPress={() => onTabPress(route)}
      />
    );
  };

  const left = slots.slice(0, 2);
  const right = slots.slice(2);

  return (
    <View
      layout={{
        position: "absolute",
        left: 0,
        right: 0,
        bottom: 0,
        paddingBottom: insets.bottom,
        borderWidth: 1,
      }}
      style={{
        background: palette.plate,
        borderColor: palette.hairlineSoft,
        boxShadow: [{ offsetX: 0, offsetY: -6, blurRadius: 14, color: "rgba(0,0,0,0.5)" }],
      }}
    >
      <View layout={{ height: BAR_HEIGHT, flexDirection: "row", alignItems: "center" }}>
        {left.map(renderTab)}

        <View layout={{ width: ADD_SIZE + 20, height: BAR_HEIGHT, alignItems: "center" }}>
          <View
            layout={{
              position: "absolute",
              top: -ADD_SIZE / 2 + 8,
              width: ADD_SIZE,
              height: ADD_SIZE,
              alignItems: "center",
              justifyContent: "center",
              borderWidth: 4,
            }}
            style={{
              background: palette.verdigris,
              borderColor: palette.ground,
              cornerRadius: ADD_SIZE / 2,
              // Mobile: shadowColor verdigris at 0.45 opacity.
              boxShadow: [{ offsetX: 0, offsetY: 4, blurRadius: 10, color: verdigrisShadow }],
            }}
            gestureRecognizers={[centreTap, centrePress]}
          >
            <SilverIcon name="add" size={30} color={palette.inkBright} />
          </View>
        </View>

        {right.map(renderTab)}
        <TabButton
          label="More"
          icon="grid-outline"
          iconFocused="grid"
          focused={onMore}
          onPress={() => onTabPress(MORE_TAB)}
        />
      </View>
    </View>
  );
}
