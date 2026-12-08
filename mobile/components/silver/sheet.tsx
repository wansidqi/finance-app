import { palette } from "@/constants/palette";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { createContext, ReactNode, useContext } from "react";
import { GestureDetector, GestureType } from "react-native-gesture-handler";
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { DismissKeyboard } from "./dismiss-keyboard";

/** When provided (by the quick-add popup), dragging the sheet header moves the sheet and can dismiss it. */
export const SheetDragContext = createContext<GestureType | null>(null);

type Props = {
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: ReactNode;
  /** Optional strip between the title row and the content (e.g. a mode switcher). */
  header?: ReactNode;
  /** Pinned under the content (primary action), so it never scrolls away. */
  footer?: ReactNode;
  /**
   * Form mode: the sheet takes the one shared form height (`useFormSheetHeight`)
   * whatever its content, so switching between forms never makes it jump. Give
   * the body ScrollView `flex: 1` so it fills the space between header and footer.
   */
  fill?: boolean;
};

/**
 * The one height every add/edit form sheet uses: two thirds of the window, never
 * closer than 24pt to the status bar. It shrinks (flexShrink) when the
 * keyboard takes the room.
 */
export function useFormSheetHeight() {
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  return Math.round(Math.min((height * 2) / 3, height - insets.top - 24));
}

/**
 * The bottom sheet frame for every form and picker: rounded top, a teal
 * gradient, a fine gold top edge, a grab handle and a title row with a close
 * control. Render it inside the scrim's `flex-1 justify-end` view; it supplies
 * its own horizontal padding and the bottom safe-area inset.
 */
export function Sheet({ title, subtitle, onClose, children, header, footer, fill }: Props) {
  const insets = useSafeAreaInsets();
  const drag = useContext(SheetDragContext);
  const formHeight = useFormSheetHeight();
  return (
    <View
      style={[
        {
          borderTopLeftRadius: 28,
          borderTopRightRadius: 28,
          overflow: "hidden",
          backgroundColor: palette.plate,
        },
        fill && { height: formHeight, flexShrink: 1, minHeight: 0 },
      ]}
    >
      <LinearGradient colors={[palette.plateHi, palette.ground]} style={StyleSheet.absoluteFill} />
      <View
        pointerEvents="none"
        style={[
          StyleSheet.absoluteFill,
          {
            borderTopLeftRadius: 28,
            borderTopRightRadius: 28,
            borderWidth: 1,
            borderBottomWidth: 0,
            borderColor: palette.hairline,
          },
        ]}
      />
      <DismissKeyboard
        style={[
          { paddingHorizontal: 22, paddingTop: fill ? 8 : 10, paddingBottom: insets.bottom + (fill ? 12 : 16) },
          fill && { flex: 1 },
        ]}
      >
        <GrabArea drag={drag}>
        <View
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={{
            alignSelf: "center",
            width: 40,
            height: 4,
            borderRadius: 2,
            backgroundColor: palette.hairline,
            marginBottom: fill ? 10 : 14,
          }}
        />
        <View className={`${fill ? "mb-3" : "mb-4"} flex-row items-start justify-between`}>
          <View className="flex-1 pr-3">
            <Text
              accessibilityRole="header"
              className="font-sans-semibold text-[20px] leading-7 text-ink-bright"
            >
              {title}
            </Text>
            {subtitle ? (
              <Text className="mt-0.5 font-sans text-[14px] leading-5 text-ink-soft">{subtitle}</Text>
            ) : null}
          </View>
          <Pressable
            onPress={onClose}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Close"
            className="h-11 w-11 items-center justify-center"
          >
            <Ionicons name="close" size={22} color={palette.ink} />
          </Pressable>
        </View>
        </GrabArea>
        {header ? <View className={fill ? "mb-3" : "mb-4"}>{header}</View> : null}
        {fill ? <View style={{ flex: 1, minHeight: 0 }}>{children}</View> : children}
        {footer ? (
          <View className="pt-3" style={{ borderTopWidth: 1, borderTopColor: palette.hairlineSoft, marginTop: 8 }}>
            {footer}
          </View>
        ) : null}
      </DismissKeyboard>
    </View>
  );
}

/** The handle and title row; a drag handle for the quick-add popup when one is provided. */
function GrabArea({ drag, children }: { drag: GestureType | null; children: ReactNode }) {
  if (!drag) return <>{children}</>;
  return (
    <GestureDetector gesture={drag}>
      <View collapsable={false}>{children}</View>
    </GestureDetector>
  );
}
