import { haptic, PRESSED_OPACITY } from "@/constants/motion";
import { palette } from "@/constants/palette";
import { Ionicons } from "@expo/vector-icons";
import { useState } from "react";
import { Text, TouchableOpacity, View } from "react-native";

/** What the default (payment) line is, in one place for the tag, its tooltip and the edit switch. */
export const DEFAULT_LINE_EXPLAINER =
  "This is the account's payment line. Transactions linked to this account, typed in or caught from " +
  "payment alerts, add to or deduct from this line. Anything not tied to a specific line lands here too.";

/**
 * The "Default" tag on an allocation. Tapping it opens a short explanation
 * under the row (tap again to close), so the meaning is one tap away and
 * never covers anything.
 */
export function DefaultLineTag() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <TouchableOpacity
        onPress={() => {
          haptic.select();
          setOpen((o) => !o);
        }}
        activeOpacity={PRESSED_OPACITY}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel="Default payment line. What does this mean?"
        accessibilityState={{ expanded: open }}
        className="flex-row items-center gap-1 rounded-full border px-2 py-0.5"
        style={{ borderColor: palette.verdigrisLt }}
      >
        <Text className="font-sans-semibold text-[11px] leading-4 text-verdigris-lt" maxFontSizeMultiplier={1.3}>
          Default
        </Text>
        <Ionicons name="information-circle-outline" size={12} color={palette.verdigrisLt} />
      </TouchableOpacity>
      {open && (
        <View className="mt-1 w-full rounded-xl px-3 py-2" style={{ backgroundColor: palette.plateHi }}>
          <Text className="font-sans text-[12px] leading-[17px] text-ink-soft" maxFontSizeMultiplier={1.4}>
            {DEFAULT_LINE_EXPLAINER}
          </Text>
        </View>
      )}
    </>
  );
}
