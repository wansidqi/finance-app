import { TAX_RELIEF_CATEGORIES, TAX_RELIEF_CATEGORY_LABELS, TaxReliefCategoryKey } from "@/interface/tax-relief";
import { palette } from "@/constants/palette";
import { Dropdown, DropdownOption } from "@/components/silver/dropdown";
import { fieldClass, labelClass } from "@/components/silver/field-styles";
import { Text, TextInput, View } from "react-native";

type Props = {
  categoryKey: TaxReliefCategoryKey | null;
  assessmentYear: string;
  onChangeCategory: (key: TaxReliefCategoryKey | null) => void;
  onChangeAssessmentYear: (year: string) => void;
  resetKey?: unknown;
};

const OPTIONS: DropdownOption<TaxReliefCategoryKey | null>[] = [
  { value: null, label: "None" },
  ...TAX_RELIEF_CATEGORIES.map((key) => ({ value: key, label: TAX_RELIEF_CATEGORY_LABELS[key] })),
];

/** Optional LHDN relief tagging for an expense transaction — shown only when the parent form's type is "expense". */
export function TaxReliefPicker({
  categoryKey,
  assessmentYear,
  onChangeCategory,
  onChangeAssessmentYear,
  resetKey,
}: Props) {
  return (
    <View>
      <Dropdown
        label="Tax relief (optional)"
        value={categoryKey}
        options={OPTIONS}
        onChange={onChangeCategory}
        resetKey={resetKey}
      />

      {categoryKey !== null && (
        <View className="mb-4">
          <Text className={labelClass}>Assessment year (YA)</Text>
          <TextInput
            placeholder={String(new Date().getFullYear())}
            keyboardType="number-pad"
            maxLength={4}
            value={assessmentYear}
            onChangeText={onChangeAssessmentYear}
            placeholderTextColor={palette.inkFaint}
            selectionColor={palette.verdigrisLt}
            className={fieldClass}
            style={{ fontVariant: ["tabular-nums"] }}
          />
        </View>
      )}
    </View>
  );
}
