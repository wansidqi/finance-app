import { HeroCard } from "@/components/silver/hero-card";
import { MeasureList, MeasureRow } from "@/components/silver/measure";
import { VerdictFigure } from "@/components/silver/verdict-figure";
import { palette } from "@/constants/palette";
import { useState } from "react";
import { LayoutChangeEvent, NativeScrollEvent, NativeSyntheticEvent, ScrollView, Text, View } from "react-native";

type Props = {
  netAmount: string;
  netFlow: number;
  totalIn: number;
  totalOut: number;
  /** Formats an amount for display (honours the hide-amounts setting). */
  formatAmount: (n: number) => string;
};

const PAGES = ["Net flow", "In and out"];

/** One hero card, two swipeable pages: Net flow, then Total in / Total out. */
export function FlowCarousel({ netAmount, netFlow, totalIn, totalOut, formatAmount }: Props) {
  const [width, setWidth] = useState(0);
  const [page, setPage] = useState(0);
  const max = Math.max(totalIn, totalOut, 1) * 1.15;

  const onLayout = (e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width);
  const onSettle = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (width > 0) setPage(Math.round(e.nativeEvent.contentOffset.x / width));
  };

  return (
    <HeroCard>
      <View onLayout={onLayout}>
        {width > 0 && (
          <ScrollView
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            onMomentumScrollEnd={onSettle}
            accessibilityLabel="Net flow and in and out. Swipe for more."
          >
            <View style={{ width, justifyContent: "center" }}>
              <Text className="font-sans-medium text-[14px] leading-5 text-ink">Net flow</Text>
              <View className="mt-1">
                <VerdictFigure amount={netAmount} />
              </View>
              <Text className="mt-3 font-sans text-[14px] leading-5 text-ink">
                {totalIn === 0 && totalOut === 0
                  ? "Nothing came in or went out."
                  : netFlow < 0
                    ? "More went out than came in."
                    : netFlow > 0
                      ? "More came in than went out."
                      : "What came in matched what went out."}
              </Text>
            </View>

            <View style={{ width }}>
              <Text className="mb-3 font-sans-medium text-[14px] leading-5 text-ink">In and out</Text>
              <MeasureList max={max}>
                <MeasureRow
                  label="Total in"
                  status="Came in"
                  value={totalIn}
                  distance={formatAmount(totalIn)}
                  tone="ok"
                  index={0}
                />
                <MeasureRow
                  label="Total out"
                  status="Went out"
                  value={totalOut}
                  distance={formatAmount(totalOut)}
                  tone="plain"
                  index={1}
                />
              </MeasureList>
            </View>
          </ScrollView>
        )}
      </View>

      <View className="mt-4 flex-row items-center justify-center gap-1.5" accessibilityElementsHidden>
        {PAGES.map((name, i) => (
          <View
            key={name}
            style={{
              height: 6,
              width: i === page ? 18 : 6,
              borderRadius: 3,
              backgroundColor: i === page ? palette.verdigrisLt : palette.hairline,
            }}
          />
        ))}
      </View>
    </HeroCard>
  );
}
