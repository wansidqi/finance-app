import { boxClass, hintClass, labelClass } from "@/components/silver/field-styles";
import { palette } from "@/constants/palette";
import { MoneyInput } from "@/components/silver/money-input";
import { Text, View } from "react-native";

type Props = {
  label: string;
  value: string;
  onChangeText: (v: string) => void;
  placeholder?: string;
  hint?: string;
  /** When set, the field is replaced by this plain explanation (value is derived elsewhere). */
  derivedNote?: string;
  editable?: boolean;
  /** Lets "-" toggle the sign, for entries like withdrawals. */
  allowNegative?: boolean;
};

/**
 * A Ringgit amount entry: an "RM" prefix, tabular figures, one shared look for
 * every money field in every sheet. Entry is cents-first (100 → 1.00).
 */
export function AmountField({
  label,
  value,
  onChangeText,
  placeholder = "0.00",
  hint,
  derivedNote,
  editable = true,
  allowNegative = false,
}: Props) {
  return (
    <View>
      <Text className={labelClass}>{label}</Text>
      {derivedNote ? (
        <View className="min-h-[52px] justify-center rounded-2xl border border-verdigris-deep bg-ground-hi px-4 py-3">
          <Text className="font-sans text-[14px] leading-5 text-ink-soft">{derivedNote}</Text>
        </View>
      ) : (
        <View className={`${boxClass} ${editable ? "" : "opacity-50"}`}>
          <Text className="mr-2 font-sans text-[16px] leading-[22px] text-ink-soft">RM</Text>
          <MoneyInput
            placeholder={placeholder}
            value={value}
            onChangeText={onChangeText}
            editable={editable}
            allowNegative={allowNegative}
            placeholderTextColor={palette.inkFaint}
            selectionColor={palette.verdigrisLt}
            accessibilityLabel={`${label}, in Ringgit`}
            className="flex-1 font-sans-semibold text-[16px] leading-[22px] text-ink"
            style={{ fontVariant: ["tabular-nums"] }}
          />
        </View>
      )}
      {hint ? <Text className={hintClass}>{hint}</Text> : null}
    </View>
  );
}
