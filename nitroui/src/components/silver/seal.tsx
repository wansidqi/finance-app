import { Text, View } from "nitro-ui-renderer";
import { palette } from "../../constants/palette";

type Props = {
  /** e.g. "Due 14 Dec". Sentence case. */
  label: string;
  /** Accepted for API parity; the stamp-in animation is not ported (see below). */
  delay?: number;
};

/**
 * The gold hallmark. Used only where zakat is due or overdue, and nowhere else.
 *
 * SIMPLIFICATION vs mobile: the Expo version stamped on once with a
 * Reanimated fade/scale (delayed, reduced-motion aware). This port renders
 * the seal statically at its final state; `delay` is accepted and ignored.
 */
export function Seal({ label, delay }: Props) {
  void delay;
  return (
    <View layout={{ alignSelf: "flex-start", borderWidth: 1, padding: 2 }} style={{ borderColor: palette.gold, cornerRadius: 6 }}>
      <View layout={{ borderWidth: 1, paddingHorizontal: 7, paddingVertical: 2 }} style={{ borderColor: "rgba(224,169,74,0.5)", cornerRadius: 4 }}>
        <Text fontSize={12} lineHeight={16} fontWeight="semibold" color={palette.gold} numberOfLines={1}>
          {label}
        </Text>
      </View>
    </View>
  );
}
