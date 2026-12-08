import { haptic, PRESSED_OPACITY } from "@/constants/motion";
import { palette } from "@/constants/palette";
import { Ionicons } from "@expo/vector-icons";
import { Pressable, Text, View } from "react-native";

type Props = {
  onSetTotal: () => void;
  /** Hidden when every line is priced live (nothing to type a total into). */
  canSetTotal: boolean;
  onMoveMoney: () => void;
  /** Shown only with two or more lines that hold a typed amount. */
  canMoveMoney: boolean;
};

function ActionButton({
  label,
  icon,
  onPress,
}: {
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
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
      style={({ pressed }) => ({
        opacity: pressed ? PRESSED_OPACITY : 1,
        borderColor: palette.hairline,
        backgroundColor: palette.plate,
      })}
      className="min-h-[52px] flex-1 flex-row items-center justify-center gap-2 rounded-2xl border px-4"
    >
      <Ionicons name={icon} size={20} color={palette.verdigrisLt} />
      <Text className="font-sans-bold text-[15px] leading-5 text-ink" numberOfLines={1} maxFontSizeMultiplier={1.3}>
        {label}
      </Text>
    </Pressable>
  );
}

/**
 * What is done to the account's balance itself, without recording a
 * transaction: Set total and, with two lines to move between, Move money.
 * Adding a transaction lives on the Transactions section's "+".
 */
export function AccountActions({ onSetTotal, canSetTotal, onMoveMoney, canMoveMoney }: Props) {
  // Nothing to offer (every line priced live): keep the section gap under the hero card.
  if (!canSetTotal && !canMoveMoney) return <View className="h-9" />;
  return (
    <View className="mb-9 mt-6 flex-row gap-3">
      {canSetTotal && <ActionButton label="Set total" icon="calculator-outline" onPress={onSetTotal} />}
      {canMoveMoney && <ActionButton label="Move money" icon="swap-horizontal-outline" onPress={onMoveMoney} />}
    </View>
  );
}
