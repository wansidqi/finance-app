import { haptic, PRESSED_OPACITY } from "@/constants/motion";
import { palette } from "@/constants/palette";
import { ActivityIndicator, Pressable, Text } from "react-native";

type Variant =
  /** The main action: light verdigris fill, ground text. One per screen or sheet. */
  | "primary"
  /** Secondary: silver outline. */
  | "secondary"
  /** Destructive: ember outline and text. */
  | "danger"
  /** Quiet action: underlined silver text, no container. */
  | "text";

const BOX: Record<Variant, string> = {
  primary: "bg-gold border-gold",
  secondary: "border-gold",
  danger: "border-ember",
  text: "border-transparent",
};
const LABEL: Record<Variant, string> = {
  primary: "text-ground",
  secondary: "text-ink",
  danger: "text-ember",
  text: "text-ink underline",
};

type Props = {
  label: string;
  onPress: () => void;
  variant?: Variant;
  disabled?: boolean;
  loading?: boolean;
  /** Stretch to the container's width. */
  full?: boolean;
  accessibilityLabel?: string;
};

export function SilverButton({
  label,
  onPress,
  variant = "primary",
  disabled,
  loading,
  full,
  accessibilityLabel,
}: Props) {
  const inactive = disabled || loading;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: !!inactive, busy: !!loading }}
      disabled={inactive}
      onPress={() => {
        haptic.select();
        onPress();
      }}
      style={({ pressed }) => ({ opacity: inactive ? 0.4 : pressed ? PRESSED_OPACITY : 1 })}
      className={`min-h-[48px] items-center justify-center rounded-2xl border px-5 ${
        full ? "w-full" : "self-start"
      } ${BOX[variant]}`}
    >
      {loading ? (
        <ActivityIndicator color={variant === "primary" ? palette.ground : palette.ink} />
      ) : (
        <Text
          className={`font-sans-bold text-[15px] leading-5 ${LABEL[variant]}`}
          maxFontSizeMultiplier={1.3}
        >
          {label}
        </Text>
      )}
    </Pressable>
  );
}
