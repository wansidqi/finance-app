import { haptic, PRESSED_OPACITY } from "@/constants/motion";
import { palette } from "@/constants/palette";
import { Ionicons } from "@expo/vector-icons";
import { Pressable, Text, View } from "react-native";

type Props = {
  onAddTransaction: () => void;
  onSetTotal: () => void;
  /** Hidden when every line is priced live (nothing to type a total into). */
  canSetTotal: boolean;
};

function ActionButton({
  label,
  icon,
  primary,
  onPress,
}: {
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  primary?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() => {
        haptic.select();
        onPress();
      }}
      style={({ pressed }) => ({ opacity: pressed ? PRESSED_OPACITY : 1 })}
      className={`min-h-[52px] flex-1 flex-row items-center justify-center gap-2 rounded-2xl border px-4 ${
        primary ? "border-gold bg-gold" : "border-gold"
      }`}
    >
      <Ionicons name={icon} size={20} color={primary ? palette.ground : palette.ink} />
      <Text
        className={`font-sans-bold text-[15px] leading-5 ${primary ? "text-ground" : "text-ink"}`}
        numberOfLines={1}
        maxFontSizeMultiplier={1.3}
      >
        {label}
      </Text>
    </Pressable>
  );
}

/**
 * The two things done to an account most often, one tap from its screen:
 * Add transaction is the screen's one filled action, Set total sits beside it
 * as the outlined one. Transfers are a type inside Add transaction.
 */
export function AccountActions({ onAddTransaction, onSetTotal, canSetTotal }: Props) {
  return (
    <View className="mb-9 mt-6 flex-row gap-3">
      <View style={{ flex: canSetTotal ? 1.25 : 1 }} className="flex-row">
        <ActionButton label="Add transaction" icon="add-circle-outline" primary onPress={onAddTransaction} />
      </View>
      {canSetTotal && (
        <View style={{ flex: 1 }} className="flex-row">
          <ActionButton label="Set total" icon="calculator-outline" onPress={onSetTotal} />
        </View>
      )}
    </View>
  );
}
