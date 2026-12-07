import { applyCentsEdit, displayMoney } from "@/components/silver/cents";
import { forwardRef } from "react";
import { Platform, TextInput, type TextInputProps } from "react-native";

type Props = Omit<TextInputProps, "value" | "onChangeText" | "keyboardType"> & {
  /** Plain decimal string ("1500.00"), or "" when empty. Unformatted stored values like "1500" are fine too. */
  value: string;
  /** Receives a plain decimal string ("1500.00", "-12.34"), or "" when cleared. */
  onChangeText: (value: string) => void;
  /** Lets "-" toggle the sign, for entries like withdrawals. */
  allowNegative?: boolean;
};

/**
 * A drop-in TextInput for Ringgit amounts with cents-first entry: digits fill
 * from the right (100 → 1.00, 100000 → 1,000.00), like banking apps, so the
 * user never types a decimal point.
 */
export const MoneyInput = forwardRef<TextInput, Props>(function MoneyInput(
  { value, onChangeText, allowNegative = false, ...rest },
  ref,
) {
  return (
    <TextInput
      ref={ref}
      {...rest}
      value={displayMoney(value)}
      onChangeText={(text) => onChangeText(applyCentsEdit(text, allowNegative))}
      keyboardType={
        allowNegative ? Platform.select({ ios: "numbers-and-punctuation", default: "numeric" }) : "number-pad"
      }
    />
  );
});
