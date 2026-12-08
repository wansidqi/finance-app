import { palette, CONTENT_INSET } from "@/constants/palette";
import { useDestinationNav } from "@/hooks/use-destination-nav";
import { useScreenMode } from "./screen-mode";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { DismissKeyboard } from "./dismiss-keyboard";
import { Spine } from "./spine";
import { Veins } from "./veins";

/** Bottom padding a scrolling list needs to clear the floating dock. */
export const DOCK_CLEARANCE = 112;

/** Height of the dock's row of tabs, above the bottom safe-area inset. */
export const DOCK_BAR_HEIGHT = 64;

type Props = {
  title: string;
  /** Pushed screens: shows a back control left of the title. */
  onBack?: () => void;
  /** Header controls (IconButton), right of the title. */
  right?: ReactNode;
  /** The verdict or total at the top, at the spine's content offset. */
  hero?: ReactNode;
  /** Draw the engraved ruler down the left edge (default false). */
  spine?: boolean;
  /** Tab screens leave room for the floating dock; pushed screens do not. */
  dock?: boolean;
  children: ReactNode;
};

/**
 * Screen frame for Oxidised Silver Filigree: a blackened ground with a soft
 * lift at the top, a wordmark row, an optional verdict, and the engraved spine.
 * Children are laid out at CONTENT_INSET from the left, clear of the spine.
 */
export function ScreenFrame({ title, onBack: onBackProp, right, hero, spine = false, dock: dockProp = true, children }: Props) {
  const insets = useSafeAreaInsets();
  const headerTop = insets.top + 4;
  const mode = useScreenMode();
  const nav = useDestinationNav();
  // A configurable destination follows how it is shown, not how it was written:
  // as a tab it has no back control and sits above the bar; pushed, it gets a back control.
  const onBack = mode === "tab" ? undefined : (onBackProp ?? (mode === "pushed" ? nav.back : undefined));
  const dock = mode === "tab" ? true : mode === "pushed" ? false : dockProp;
  // Screens built as pushed pages pad their lists for no bar; keep their ends clear of it.
  const barReserve = mode === "tab" && !dockProp ? DOCK_BAR_HEIGHT + insets.bottom : 0;
  return (
    <View className="flex-1 bg-ground">
      <LinearGradient
        pointerEvents="none"
        colors={[palette.groundHi, palette.ground]}
        style={{ position: "absolute", top: 0, left: 0, right: 0, height: 440 }}
      />
      <Veins strength={hero ? 1 : 0.7} />
      <View style={{ paddingTop: headerTop }}>
        <View
          className="min-h-[48px] flex-row items-center justify-between pr-5"
          style={{ paddingLeft: onBack ? 12 : CONTENT_INSET }}
        >
          <View className="flex-1 flex-row items-center gap-1">
            {onBack ? (
              <Pressable
                onPress={onBack}
                hitSlop={4}
                accessibilityRole="button"
                accessibilityLabel="Back"
                className="h-11 w-11 items-center justify-center"
              >
                <Ionicons name="chevron-back" size={22} color={palette.ink} />
              </Pressable>
            ) : null}
            <Text
              numberOfLines={1}
              maxFontSizeMultiplier={1.2}
              accessibilityRole="header"
              className="flex-1 font-sans-semibold text-[22px] leading-7 text-ink-bright"
            >
              {title}
            </Text>
          </View>
          {right ? <View className="flex-row items-center gap-2.5">{right}</View> : null}
        </View>
        {hero ? <View className="pb-2 pr-5 pt-3" style={{ paddingLeft: CONTENT_INSET }}>{hero}</View> : null}
      </View>
      {spine && <Spine top={headerTop + 52} bottom={dock ? 104 + insets.bottom : 24} />}
      <DismissKeyboard style={[{ flex: 1 }, barReserve ? { paddingBottom: barReserve } : null]}>
        {children}
      </DismissKeyboard>
    </View>
  );
}
