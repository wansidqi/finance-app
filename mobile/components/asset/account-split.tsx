import { CATEGORY_LABEL } from "@/components/asset/add-asset";
import { categoryColor } from "@/constants/palette";
import { useFormatRM } from "@/hooks/use-format-rm";
import { AssetCategory } from "@/interface/asset";
import { Text, View } from "react-native";

const SOFT = "rgba(255,255,255,0.72)";

/**
 * What the account holds, by category: a thin bar split in proportion, with
 * each category's name and amount written out (colour is never the only cue).
 * Only worth showing when the account mixes categories.
 */
export function AccountSplit({ parts }: { parts: { category: AssetCategory; value: number }[] }) {
  const { formatRM } = useFormatRM();
  const shown = parts.filter((p) => p.value > 0).sort((a, b) => b.value - a.value);
  const total = shown.reduce((s, p) => s + p.value, 0);
  if (shown.length < 2 || total <= 0) return null;
  return (
    <View className="mt-4">
      <View
        accessible
        accessibilityLabel={shown.map((p) => `${CATEGORY_LABEL[p.category]} ${((p.value / total) * 100).toFixed(0)} percent`).join(", ")}
        style={{ height: 10, borderRadius: 5, overflow: "hidden", flexDirection: "row", backgroundColor: "rgba(255,255,255,0.12)" }}
      >
        {shown.map((p, i) => (
          <View
            key={p.category}
            style={{
              flex: p.value / total,
              backgroundColor: categoryColor(p.category),
              borderRightWidth: i < shown.length - 1 ? 2 : 0,
              borderRightColor: "rgba(0,0,0,0.35)",
            }}
          />
        ))}
      </View>
      <View className="mt-2 flex-row flex-wrap gap-x-4 gap-y-1">
        {shown.map((p) => (
          <View key={p.category} className="flex-row items-center gap-1.5">
            <View className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: categoryColor(p.category), borderWidth: 1, borderColor: "rgba(255,255,255,0.6)" }} />
            <Text className="font-sans text-[12px] leading-4" style={{ color: SOFT, fontVariant: ["tabular-nums"] }} maxFontSizeMultiplier={1.3}>
              {CATEGORY_LABEL[p.category]} {formatRM(p.value)}
            </Text>
          </View>
        ))}
      </View>
    </View>
  );
}
