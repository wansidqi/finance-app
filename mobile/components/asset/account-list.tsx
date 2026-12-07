import { Plate } from "@/components/silver/plate";
import { haptic } from "@/constants/motion";
import { categoryColor, palette } from "@/constants/palette";
import { useFormatRM } from "@/hooks/use-format-rm";
import type { AccountCardData } from "@/components/asset/account-carousel";
import { Ionicons } from "@expo/vector-icons";
import { Pressable, Text, TextStyle, TouchableOpacity, View } from "react-native";

const TABULAR: TextStyle = { fontVariant: ["tabular-nums"] };

type Props = {
  cards: AccountCardData[];
  onOpen: (assetId: number) => void;
  onEditAmount: (card: AccountCardData) => void;
};

/** Accounts as a compact vertical list, one row per account. */
export function AccountList({ cards, onOpen, onEditAmount }: Props) {
  const { formatRM } = useFormatRM();
  return (
    <Plate padded={false}>
      {cards.map((card, i) => {
        const caption = [
          card.platform?.trim() || null,
          card.profitPercent !== null
            ? `${card.profitPercent >= 0 ? "+" : "−"}${Math.abs(card.profitPercent).toFixed(1)}%`
            : null,
        ]
          .filter(Boolean)
          .join(" · ");
        return (
          <View
            key={card.assetId}
            className="flex-row items-center"
            style={i < cards.length - 1 ? { borderBottomWidth: 1, borderBottomColor: palette.hairlineSoft } : undefined}
          >
            <Pressable
              onPress={() => onOpen(card.assetId)}
              accessibilityRole="button"
              accessibilityLabel={`${card.name}, ${card.allocationCount} allocations`}
              className="flex-1 px-4 py-3"
            >
              <Text className="font-sans-semibold text-[15px] leading-5 text-ink-bright" numberOfLines={1}>
                {card.name}
              </Text>
              <View className="mt-0.5 flex-row items-center gap-2">
                {card.allocationCount === 0 ? (
                  <Text className="font-sans text-[12px] leading-4 text-ink-soft">No allocations yet</Text>
                ) : (
                  card.categories.map((c) => (
                    <View
                      key={c}
                      style={{ backgroundColor: categoryColor(c), borderWidth: 1, borderColor: palette.hairline }}
                      className="h-2.5 w-2.5 rounded-full"
                    />
                  ))
                )}
                {caption !== "" && (
                  <Text className="font-sans text-[12px] leading-4 text-ink-soft" style={TABULAR} numberOfLines={1}>
                    {caption}
                  </Text>
                )}
              </View>
            </Pressable>
            <Text className="font-sans-semibold text-[15px] leading-5 text-ink" style={TABULAR}>
              {formatRM(card.total, { decimals: true })}
            </Text>
            {card.allocationCount > 0 ? (
              <TouchableOpacity
                onPress={() => {
                  haptic.select();
                  onEditAmount(card);
                }}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel={`Edit amount of ${card.name}`}
                className="mx-3 h-9 w-9 items-center justify-center rounded-full"
                style={{ borderWidth: 1, borderColor: palette.hairline }}
              >
                <Ionicons name="pencil-outline" size={16} color={palette.ink} />
              </TouchableOpacity>
            ) : (
              <View className="mx-3 h-9 w-9" />
            )}
          </View>
        );
      })}
    </Plate>
  );
}
