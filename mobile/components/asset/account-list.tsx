import { AccountCard, AccountCardData, CARD_H, EDIT_INSET, EDIT_SIZE, STEP } from "@/components/asset/account-carousel";
import { duration, easeOut, haptic } from "@/constants/motion";
import { CONTENT_INSET } from "@/constants/palette";
import { useCallback, useEffect, useState } from "react";
import { Pressable, TouchableOpacity, useWindowDimensions, View } from "react-native";
import Animated, {
  Extrapolation,
  interpolate,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";

const GAP = 14;
/** Cards deeper than this stay hidden while they are still piled up. */
const PILE_DEPTH = 2;

type Props = {
  cards: AccountCardData[];
  onOpen: (assetId: number) => void;
  onEditAmount: (card: AccountCardData) => void;
};

/**
 * Accounts as a vertical list of the same full cards as the stack. When it
 * appears the cards start piled up like the stack and slide down into place.
 */
export function AccountList({ cards, onOpen, onEditAmount }: Props) {
  const { width } = useWindowDimensions();
  const cardW = width - CONTENT_INSET * 2;
  const reduced = useReducedMotion();
  const progress = useSharedValue(reduced ? 1 : 0);
  const [amountY, setAmountY] = useState<Record<number, number>>({});
  const reportAmountY = useCallback((assetId: number, cy: number) => {
    setAmountY((prev) => (prev[assetId] === cy ? prev : { ...prev, [assetId]: cy }));
  }, []);

  useEffect(() => {
    if (reduced) return;
    progress.value = withTiming(1, { duration: duration.focal, easing: easeOut });
  }, [progress, reduced]);

  return (
    <View style={{ gap: GAP }}>
      {cards.map((card, i) => (
        <ListCard key={card.assetId} i={i} count={cards.length} progress={progress}>
          <AccountCard card={card} onAmountY={reportAmountY} />
          <Pressable
            onPress={() => onOpen(card.assetId)}
            accessibilityRole="button"
            accessibilityLabel={`${card.name}, ${card.allocationCount} allocations`}
            style={{ position: "absolute", top: 0, left: 0, width: cardW, height: CARD_H }}
          />
          {card.allocationCount > 0 && amountY[card.assetId] !== undefined && (
            <TouchableOpacity
              onPress={() => {
                haptic.select();
                onEditAmount(card);
              }}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={`Edit amount of ${card.name}`}
              style={{
                position: "absolute",
                width: EDIT_SIZE,
                height: EDIT_SIZE,
                top: amountY[card.assetId] - EDIT_SIZE / 2,
                left: cardW - EDIT_INSET - EDIT_SIZE,
              }}
            />
          )}
        </ListCard>
      ))}
    </View>
  );
}

function ListCard({
  i,
  count,
  progress,
  children,
}: {
  i: number;
  count: number;
  progress: { value: number };
  children: React.ReactNode;
}) {
  const style = useAnimatedStyle(() => {
    const apart = progress.value; // 0 = piled like the stack, 1 = in the list
    const depth = Math.min(i, PILE_DEPTH + 1);
    return {
      transform: [
        // Pulled up onto the first card's place, nudged right like the stack.
        { translateY: -(1 - apart) * i * (CARD_H + GAP) },
        { translateX: (1 - apart) * depth * STEP },
      ],
      opacity: interpolate(apart, [0, 1], [i <= PILE_DEPTH ? 1 : 0, 1], Extrapolation.CLAMP),
      zIndex: count - i,
    };
  });
  return (
    <Animated.View style={[{ height: CARD_H }, style]} renderToHardwareTextureAndroid>
      {children}
    </Animated.View>
  );
}
