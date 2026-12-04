import { TAX_RELIEF_CATEGORIES, TAX_RELIEF_CATEGORY_LABELS, TaxReliefCategoryKey } from "@/interface/tax-relief";
import { haptic, PRESSED_OPACITY } from "@/constants/motion";
import { palette } from "@/constants/palette";
import { chipClass, chipTextClass, fieldClass, labelClass } from "@/components/silver/field-styles";
import { useEffect, useState } from "react";
import { Text, TextInput, TouchableOpacity, View } from "react-native";

type Props = {
  categoryKey: TaxReliefCategoryKey | null;
  assessmentYear: string;
  onChangeCategory: (key: TaxReliefCategoryKey | null) => void;
  onChangeAssessmentYear: (year: string) => void;
};

// Number of categories shown before the "More" pill collapses the rest.
const COLLAPSED_COUNT = 4;

/** Optional LHDN relief tagging for an expense transaction — shown only when the parent form's type is "expense". */
export function TaxReliefPicker({
  categoryKey,
  assessmentYear,
  onChangeCategory,
  onChangeAssessmentYear,
}: Props) {
  const [expanded, setExpanded] = useState(false);

  // Auto-expand when editing a transaction already tagged with a category
  // that's hidden behind "More", so the active selection is never invisible.
  useEffect(() => {
    if (categoryKey && TAX_RELIEF_CATEGORIES.indexOf(categoryKey) >= COLLAPSED_COUNT) {
      setExpanded(true);
    }
  }, [categoryKey]);

  const visibleCategories = expanded ? TAX_RELIEF_CATEGORIES : TAX_RELIEF_CATEGORIES.slice(0, COLLAPSED_COUNT);

  return (
    <View className="mb-4">
      <Text className={labelClass}>Tax relief (optional)</Text>
      <View className="flex-row flex-wrap gap-2">
        <TouchableOpacity activeOpacity={PRESSED_OPACITY}
          onPress={() => { haptic.select(); onChangeCategory(null); }}
          accessibilityRole="button"
          accessibilityLabel="No tax relief category"
          accessibilityState={{ selected: categoryKey === null }}
          className={`${chipClass(categoryKey === null)} flex-none`}
        >
          <Text className={chipTextClass(categoryKey === null)}>
            None
          </Text>
        </TouchableOpacity>
        {visibleCategories.map((key) => (
          <TouchableOpacity activeOpacity={PRESSED_OPACITY}
            key={key}
            onPress={() => { haptic.select(); onChangeCategory(key); }}
            accessibilityRole="button"
            accessibilityLabel={TAX_RELIEF_CATEGORY_LABELS[key]}
            accessibilityState={{ selected: categoryKey === key }}
            className={`${chipClass(categoryKey === key)} flex-none`}
          >
            <Text className={chipTextClass(categoryKey === key)}>
            {TAX_RELIEF_CATEGORY_LABELS[key]}
          </Text>
          </TouchableOpacity>
        ))}
        {!expanded && (
          <TouchableOpacity activeOpacity={PRESSED_OPACITY}
            onPress={() => setExpanded(true)}
            accessibilityRole="button"
            accessibilityLabel="Show more tax relief categories"
            className="min-h-11 justify-center rounded-full px-3"
          >
            <Text className="font-sans-bold text-[15px] leading-5 text-gold">
              More ({TAX_RELIEF_CATEGORIES.length - COLLAPSED_COUNT})
            </Text>
          </TouchableOpacity>
        )}
      </View>

      {categoryKey !== null && (
        <View className="mt-3">
          <Text className={labelClass}>Assessment year (YA)</Text>
          <TextInput
            placeholder={String(new Date().getFullYear())}
            keyboardType="number-pad"
            maxLength={4}
            value={assessmentYear}
            onChangeText={onChangeAssessmentYear}
            placeholderTextColor={palette.inkFaint}
            className={`${fieldClass} focus:border-gold`}
            style={{ fontVariant: ["tabular-nums"] }}
          />
        </View>
      )}
    </View>
  );
}
