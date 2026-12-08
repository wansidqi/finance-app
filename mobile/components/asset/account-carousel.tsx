import { BrushedMetal } from "@/components/asset/brushed-metal";
import { VerdictFigure } from "@/components/silver/verdict-figure";
import { duration, easeOut, haptic } from "@/constants/motion";
import { categoryColor, CONTENT_INSET, palette } from "@/constants/palette";
import { useFormatRM } from "@/hooks/use-format-rm";
import { AssetCategory } from "@/interface/asset";
import { EditIcon } from "@/components/asset/edit-icon";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PanResponder, Pressable, Text, TextStyle, TouchableOpacity, useWindowDimensions, View } from "react-native";
import Animated, {
  Extrapolation,
  interpolate,
  runOnJS,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
  SharedValue,
} from "react-native-reanimated";

export type AccountCardData = {
  assetId: number;
  name: string;
  platform: string | null;
  /** Value of the account's is_mine allocations, all categories. */
  total: number;
  zakatableTotal: number;
  notMineTotal: number;
  profitPercent: number | null;
  allocationCount: number;
  categories: AssetCategory[];
};

const CATEGORY_LABEL: Record<AssetCategory, string> = {
  CASH: "Cash",
  GOLD: "Gold",
  CRYPTO: "Crypto",
  STOCK: "Stocks",
};

const TABULAR: TextStyle = { fontVariant: ["tabular-nums"] };
/** Text on the coloured metal faces is always white, whatever the app theme. */
const ON_METAL = "#FFFFFF";
const ON_METAL_SOFT = "rgba(255,255,255,0.72)";
/** Horizontal offset of each card behind the front one. */
export const STEP = 14;
export const CARD_H = 196;
const SHADOW_PAD = 12;
const MAX_DOTS = 7;
/** Cards deeper than this fade out of the stack. */
const VISIBLE_DEPTH = 2;

type Props = {
  cards: AccountCardData[];
  onOpen: (assetId: number) => void;
  onEditAmount: (card: AccountCardData) => void;
  /** The card now in front, once a swipe or scrub settles on it. */
  onIndexChange?: (index: number) => void;
};

/** Width of the name bubble that follows the finger while scrubbing the indicator. */
const BUBBLE_W = 220;
/** Horizontal padding inside the indicator row that maps to the first/last account. */
const SCRUB_PAD = 12;

export const EDIT_SIZE = 36;
/** Right inset of the edit button inside a card (matches the card's horizontal padding). */
export const EDIT_INSET = 18;

/**
 * Accounts as a stack of cards: the front card is full size and the next ones
 * sit behind it, nudged right and shorter, each a little darker. Swiping slides
 * the front card away and the next one comes forward. An invisible paging
 * scroll view on top drives the animation and carries the taps.
 */
export function AccountCarousel({ cards, onOpen, onEditAmount, onIndexChange }: Props) {
  const { width } = useWindowDimensions();
  const pageW = width - CONTENT_INSET * 2;
  const cardW = pageW - STEP * VISIBLE_DEPTH;
  const scrollX = useSharedValue(0);
  // 0 = cards spread down like the list, 1 = stacked; runs once when the stack appears.
  const reduced = useReducedMotion();
  const intro = useSharedValue(reduced ? 1 : 0);
  useEffect(() => {
    if (!reduced) intro.value = withTiming(1, { duration: duration.focal, easing: easeOut });
  }, [intro, reduced]);
  const [index, setIndex] = useState(0);
  // Vertical centre of each card's amount row, reported by the card so the tap target lines up with it.
  const [amountY, setAmountY] = useState<Record<number, number>>({});
  const reportAmountY = useCallback((assetId: number, cy: number) => {
    setAmountY((prev) => (prev[assetId] === cy ? prev : { ...prev, [assetId]: cy }));
  }, []);

  const scrollRef = useRef<Animated.ScrollView>(null);
  const indexRef = useRef(0);
  const syncIndex = useCallback(
    (next: number) => {
      indexRef.current = next;
      setIndex(next);
      onIndexChange?.(next);
    },
    [onIndexChange],
  );

  const onScroll = useAnimatedScrollHandler({
    onScroll: (e) => {
      scrollX.value = e.contentOffset.x;
    },
    onMomentumEnd: (e) => {
      runOnJS(syncIndex)(Math.round(e.contentOffset.x / pageW));
    },
  });

  // Scrubbing: press and slide along the indicator to move through the accounts quickly.
  const rowRef = useRef<View>(null);
  const rowBox = useRef({ left: 0, width: 1 });
  const [scrubbing, setScrubbing] = useState(false);

  const goTo = useCallback(
    (next: number, animated: boolean) => {
      syncIndex(next);
      scrollRef.current?.scrollTo({ x: next * pageW, animated });
    },
    [pageW, syncIndex],
  );

  const scrubTo = (pageX: number) => {
    const { left, width } = rowBox.current;
    const usable = Math.max(width - SCRUB_PAD * 2, 1);
    const x = Math.min(Math.max(pageX - left - SCRUB_PAD, 0), usable);
    const n = cards.length;
    const next = n <= 1 ? 0 : Math.round((x / usable) * (n - 1));
    if (next !== indexRef.current) {
      haptic.select();
      goTo(next, false);
    }
  };
  // The pan responder is created once; it always calls the latest closure.
  const scrubRef = useRef(scrubTo);
  scrubRef.current = scrubTo;

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: (e) => {
          const px = e.nativeEvent.pageX;
          rowRef.current?.measureInWindow((x, _y, w) => {
            rowBox.current = { left: x, width: Math.max(w, 1) };
            setScrubbing(true);
            scrubRef.current(px);
          });
        },
        onPanResponderMove: (e) => scrubRef.current(e.nativeEvent.pageX),
        onPanResponderRelease: () => setScrubbing(false),
        onPanResponderTerminate: () => setScrubbing(false),
      }),
    [],
  );

  return (
    <View>
      <View style={{ height: CARD_H + SHADOW_PAD * 2 }}>
        {/* Visual stack (not touchable). */}
        <View pointerEvents="none" style={{ position: "absolute", top: SHADOW_PAD, left: 0, width: pageW, height: CARD_H }}>
          {cards.map((card, i) =>
            // Only the cards around the front one are mounted; the rest are not visible anyway.
            i < index - 1 || i > index + VISIBLE_DEPTH + 2 ? null : (
              <StackedCard key={card.assetId} i={i} count={cards.length} pageW={pageW} scrollX={scrollX} intro={intro} width={cardW}>
                <AccountCard card={card} onAmountY={reportAmountY} />
              </StackedCard>
            ),
          )}
        </View>

        {/* Paging layer: one transparent page per card, holding the taps. */}
        <Animated.ScrollView
          ref={scrollRef}
          horizontal
          pagingEnabled
          decelerationRate="fast"
          bounces={false}
          overScrollMode="never"
          showsHorizontalScrollIndicator={false}
          onScroll={onScroll}
          scrollEventThrottle={16}
          style={{ position: "absolute", top: 0, left: 0, width: pageW, height: CARD_H + SHADOW_PAD * 2 }}
          accessibilityLabel={`${cards.length} accounts. Swipe for more.`}
        >
          {cards.map((card) => (
            <View key={card.assetId} style={{ width: pageW, height: CARD_H + SHADOW_PAD * 2, paddingTop: SHADOW_PAD }}>
              <Pressable
                onPress={() => onOpen(card.assetId)}
                accessibilityRole="button"
                accessibilityLabel={`${card.name}, ${card.allocationCount} allocations`}
                style={{ width: cardW, height: CARD_H }}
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
                  className="absolute rounded-full"
                  style={{
                    width: EDIT_SIZE,
                    height: EDIT_SIZE,
                    top: SHADOW_PAD + amountY[card.assetId] - EDIT_SIZE / 2,
                    left: cardW - EDIT_INSET - EDIT_SIZE,
                  }}
                />
              )}
            </View>
          ))}
        </Animated.ScrollView>
      </View>

      <View
        ref={rowRef}
        {...panResponder.panHandlers}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel="Account"
        accessibilityValue={{ text: `${cards[index]?.name ?? ""}, ${index + 1} of ${cards.length}` }}
        accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
        onAccessibilityAction={(e) => {
          const next = e.nativeEvent.actionName === "increment" ? index + 1 : index - 1;
          if (next >= 0 && next < cards.length) goTo(next, true);
        }}
        className="mt-1 flex-row items-center justify-center gap-2"
        style={{ minHeight: 44, zIndex: 10 }}
      >
        {/* While scrubbing, the bubble takes the indicator's place: it sits on the row, never over the card. */}
        <View className="flex-row items-center justify-center gap-2" style={{ opacity: scrubbing ? 0 : 1 }}>
          {cards.length > MAX_DOTS ? (
            <Text className="font-sans-medium text-[13px] leading-5 text-ink-soft" style={TABULAR}>
              {index + 1} / {cards.length}
            </Text>
          ) : (
            cards.map((card, i) => (
              <View
                key={card.assetId}
                style={{
                  height: 8,
                  width: i === index ? 26 : 8,
                  borderRadius: 4,
                  backgroundColor: i === index ? palette.gold : palette.hairline,
                }}
              />
            ))
          )}
        </View>
        {scrubbing && (
          <Animated.View
            pointerEvents="none"
            style={{ position: "absolute", top: 4, left: 0, right: 0, alignItems: "center" }}
          >
            <View
              className="flex-row items-center rounded-full px-4"
              style={{
                height: 36,
                maxWidth: BUBBLE_W,
                backgroundColor: palette.gold,
                shadowColor: "#000",
                shadowOpacity: 0.35,
                shadowRadius: 8,
                shadowOffset: { width: 0, height: 3 },
                elevation: 6,
              }}
            >
              <Text className="shrink font-sans-semibold text-[14px]" style={{ color: "#000" }} numberOfLines={1}>
                {cards[index]?.name}
              </Text>
              <Text className="ml-2 font-sans text-[12px]" style={[TABULAR, { color: "rgba(0,0,0,0.6)" }]}>
                {index + 1}/{cards.length}
              </Text>
            </View>
          </Animated.View>
        )}
      </View>
    </View>
  );
}

function StackedCard({
  i,
  count,
  pageW,
  scrollX,
  intro,
  width,
  children,
}: {
  i: number;
  count: number;
  pageW: number;
  scrollX: SharedValue<number>;
  intro: SharedValue<number>;
  width: number;
  children: React.ReactNode;
}) {
  const style = useAnimatedStyle(() => {
    // 0 = this card is in front, 1 = swiped away, -n = n cards behind the front.
    const pos = scrollX.value / pageW - i;
    const depth = Math.max(-pos, 0);
    const away = Math.min(Math.max(pos, 0), 1);
    return {
      transform: [
        // While appearing, cards below the front one start spread down, as in the list.
        { translateY: (1 - intro.value) * Math.max(i - Math.round(scrollX.value / pageW), 0) * (CARD_H + 14) * 0.5 },
        { translateX: depth * STEP - away * pageW },
        { scaleY: 1 - Math.min(depth, VISIBLE_DEPTH + 1) * 0.08 },
      ],
      opacity: interpolate(depth, [0, VISIBLE_DEPTH, VISIBLE_DEPTH + 1], [1, 1, 0], Extrapolation.CLAMP),
    };
  });
  const scrim = useAnimatedStyle(() => {
    const depth = Math.min(Math.max(-(scrollX.value / pageW - i), 0), VISIBLE_DEPTH + 1);
    return { opacity: depth * 0.22 };
  });
  return (
    <Animated.View
      // Cache each card as a texture so moving/scaling it never re-draws gradients, shadows or text.
      renderToHardwareTextureAndroid
      shouldRasterizeIOS
      style={[{ position: "absolute", top: 0, left: 0, width, height: CARD_H, zIndex: count - i }, style]}
    >
      {children}
      <Animated.View
        pointerEvents="none"
        style={[{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, borderRadius: 20, backgroundColor: "#000" }, scrim]}
      />
    </Animated.View>
  );
}

export const AccountCard = memo(function AccountCard({
  card,
  onAmountY,
}: {
  card: AccountCardData;
  onAmountY: (assetId: number, cy: number) => void;
}) {
  const { formatRM } = useFormatRM();
  const [midTop, setMidTop] = useState<number | null>(null);
  const [figureH, setFigureH] = useState<number | null>(null);
  const amountCy = midTop !== null && figureH !== null ? midTop + figureH / 2 : null;
  useEffect(() => {
    if (amountCy !== null) onAmountY(card.assetId, amountCy);
  }, [amountCy, card.assetId, onAmountY]);
  const { name, platform, total, zakatableTotal, notMineTotal, profitPercent, allocationCount, categories } = card;
  const notZakatable = total - zakatableTotal;
  const empty = allocationCount === 0;

  const caption = [
    platform?.trim() || null,
    profitPercent !== null ? `${profitPercent >= 0 ? "+" : "−"}${Math.abs(profitPercent).toFixed(1)}%` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  const initials = name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? "").join("") || "?";

  return (
    <BrushedMetal height={CARD_H}>
      <View
        style={{
          height: CARD_H,
          paddingHorizontal: 18,
          paddingTop: 16,
          paddingBottom: 14,
          justifyContent: "space-between",
        }}
      >
        <View className="flex-row items-center">
          <View
            className="items-center justify-center rounded-xl"
            style={{ width: 40, height: 40, backgroundColor: "rgba(255,255,255,0.94)" }}
          >
            <Text className="font-sans-semibold text-[15px]" style={{ color: "#1a1a1a" }} allowFontScaling={false}>
              {initials}
            </Text>
          </View>
          <View className="ml-3 flex-1 pr-3">
            <Text className="font-sans-semibold text-[17px] leading-6" style={{ color: ON_METAL }} numberOfLines={1}>
              {name}
            </Text>
            {caption !== "" && (
              <Text className="font-sans text-[13px] leading-5" style={[TABULAR, { color: ON_METAL_SOFT }]} numberOfLines={1}>
                {caption}
              </Text>
            )}
          </View>
        </View>

        <View className="my-2" onLayout={(e) => setMidTop(e.nativeEvent.layout.y)}>
          <View onLayout={(e) => setFigureH(e.nativeEvent.layout.height)}>
            <VerdictFigure amount={formatRM(total + notMineTotal, { decimals: true })} size={32} color={ON_METAL} unitColor={ON_METAL_SOFT} />
          </View>
          <View className="mt-1.5 flex-row items-center gap-2" style={{ minHeight: 16 }}>
            {empty ? (
              <Text className="font-sans text-[12px] leading-4" style={{ color: ON_METAL_SOFT }}>
                No allocations yet
              </Text>
            ) : (
              categories.map((c) => (
                <View key={c} className="flex-row items-center gap-1">
                  <View
                    style={{ backgroundColor: categoryColor(c), borderWidth: 1, borderColor: "rgba(255,255,255,0.6)" }}
                    className="h-2.5 w-2.5 rounded-full"
                  />
                  <Text className="font-sans text-[12px] leading-4" style={{ color: ON_METAL_SOFT }}>
                    {CATEGORY_LABEL[c]}
                  </Text>
                </View>
              ))
            )}
          </View>
        </View>

        <View className="flex-row pt-3">
          <View className="flex-1">
            <Text className="font-sans text-[12px] leading-4" style={{ color: ON_METAL_SOFT }}>
              Zakatable
            </Text>
            <Text className="mt-0.5 font-sans-semibold text-[15px] leading-5" style={[TABULAR, { color: ON_METAL }]}>
              {formatRM(zakatableTotal, { decimals: true })}
            </Text>
          </View>
          <View style={{ width: 1, backgroundColor: "rgba(255,255,255,0.28)", marginVertical: 2 }} />
          <View className="flex-1 pl-4">
            <Text className="font-sans text-[12px] leading-4" style={{ color: ON_METAL_SOFT }}>
              {notMineTotal > 0 && notZakatable <= 0 ? "Held for others" : "Not zakatable"}
            </Text>
            <Text className="mt-0.5 font-sans-semibold text-[15px] leading-5" style={[TABULAR, { color: ON_METAL }]}>
              {formatRM(notMineTotal > 0 && notZakatable <= 0 ? notMineTotal : notZakatable, { decimals: true })}
            </Text>
          </View>
        </View>

        {!empty && amountCy !== null && (
          <View
            className="absolute items-center justify-center"
            style={{
              width: EDIT_SIZE,
              height: EDIT_SIZE,
              top: amountCy - EDIT_SIZE / 2,
              right: EDIT_INSET,
            }}
          >
            <EditIcon size={20} color={ON_METAL} />
          </View>
        )}
      </View>
    </BrushedMetal>
  );
});
