import { palette } from "@/constants/palette";
import { useFormatRM } from "@/hooks/use-format-rm";
import { AssetAllocation } from "@/interface/asset";
import { Text, TextStyle, View } from "react-native";

const TABULAR: TextStyle = { fontVariant: ["tabular-nums"] };

/** The expanded part of an account card: its allocations in one category. */
export function AllocationList({
  allocations,
  accountName,
}: {
  allocations: AssetAllocation[];
  accountName: string;
}) {
  const { formatRM } = useFormatRM();

  return (
    <View className="mb-2 mt-1 rounded-xl px-3 py-2" style={{ backgroundColor: palette.plateHi }}>
      {allocations.map((a) => {
        const title = a.label.trim() || accountName;
        const detail = a.quantity !== null ? `${a.quantity}${a.unit ? ` ${a.unit}` : ""}` : null;
        return (
          <View key={a.id} className="min-h-9 flex-row items-center justify-between py-1">
            <View className="flex-1 pr-2">
              <View className="flex-row items-center">
                <Text className="shrink font-sans text-[13px] leading-5 text-ink" numberOfLines={1}>
                  {title}
                </Text>
                {a.is_default && allocations.length > 1 && (
                  <View className="ml-2 rounded-full px-2" style={{ borderWidth: 1, borderColor: palette.verdigrisLt }}>
                    <Text className="font-sans-semibold text-[11px] leading-4 text-verdigris-lt" maxFontSizeMultiplier={1.3}>
                      Default
                    </Text>
                  </View>
                )}
                {!a.is_mine && a.is_zakatable && (
                  <View className="ml-2 rounded-full px-2" style={{ borderWidth: 1, borderColor: palette.hairline }}>
                    <Text className="font-sans text-[11px] leading-4 text-ink-soft" maxFontSizeMultiplier={1.3}>
                      Not mine
                    </Text>
                  </View>
                )}
              </View>
              {(detail || !a.is_zakatable) && (
                <Text
                  className="font-sans text-[11px] leading-4 text-ink-soft"
                  style={TABULAR}
                  maxFontSizeMultiplier={1.3}
                >
                  {[detail, !a.is_zakatable ? "Not zakatable" : null].filter(Boolean).join(" · ")}
                </Text>
              )}
            </View>
            <Text
              className={`font-sans text-[13px] leading-5 ${a.is_mine ? "text-ink" : "text-ink-soft"}`}
              style={TABULAR}
            >
              {formatRM(a.amount, { decimals: true })}
            </Text>
          </View>
        );
      })}
    </View>
  );
}
