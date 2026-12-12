import { Text, View } from "nitro-ui-renderer";
import { palette } from "../../constants/palette";
import { fieldBoxLayout, fieldBoxStyle, fieldLabelText, hintText } from "./field-styles";
import { MoneyInput } from "./money-input";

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
 *
 * Port note: the renderer's TextInput has no font/color/placeholder-color
 * props, so the typed figures render in the native field's system defaults
 * (the "RM" prefix and label keep the Silver look). Tabular-nums fontVariant
 * from mobile has no renderer equivalent.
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
      <Text {...fieldLabelText()}>{label}</Text>
      {derivedNote ? (
        <View layout={{ minHeight: 52, justifyContent: "center", borderWidth: 1, paddingHorizontal: 16, paddingVertical: 12 }} style={fieldBoxStyle()}>
          <Text fontSize={14} lineHeight={20} color={palette.inkSoft}>
            {derivedNote}
          </Text>
        </View>
      ) : (
        <View layout={fieldBoxLayout()} style={{ ...fieldBoxStyle(), opacity: editable ? 1 : 0.5 }}>
          <Text fontSize={16} lineHeight={22} color={palette.inkSoft} layout={{ marginRight: 8 }}>
            RM
          </Text>
          <MoneyInput placeholder={placeholder} value={value} onChangeText={onChangeText} editable={editable} allowNegative={allowNegative} layout={{ flex: 1 }} />
        </View>
      )}
      {hint ? <Text {...hintText()}>{hint}</Text> : null}
    </View>
  );
}
