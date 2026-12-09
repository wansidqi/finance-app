import { HeroCard } from "@/components/silver/hero-card";
import { VerdictFigure } from "@/components/silver/verdict-figure";
import { palette } from "@/constants/palette";
import { Text, View } from "react-native";

type Props = {
  netAmount: string;
  netFlow: number;
  totalIn: number;
  totalOut: number;
  /** Formats an amount for display (honours the hide-amounts setting). */
  formatAmount: (n: number) => string;
};

/** What the period came to: the net figure, how in and out split, and both totals, all in view at once. */
export function FlowSummary({ netAmount, netFlow, totalIn, totalOut, formatAmount }: Props) {
  const total = totalIn + totalOut;
  const empty = total === 0;
  // Each side keeps a sliver so a tiny amount is still visible against a large one.
  const inShare = empty ? 0.5 : Math.min(0.97, Math.max(0.03, totalIn / total));

  const verdict = empty
    ? "Nothing came in or went out."
    : netFlow < 0
      ? "More went out than came in."
      : netFlow > 0
        ? "More came in than went out."
        : "What came in matched what went out.";

  return (
    <HeroCard>
      <View accessible accessibilityLabel={`Net flow ${netAmount}. ${verdict}`}>
        <Text className="font-sans-medium text-[14px] leading-5 text-ink">Net flow</Text>
        <View className="mt-1">
          <VerdictFigure amount={netAmount} />
        </View>
      </View>

      <View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        className="mt-5 flex-row overflow-hidden rounded-full"
        style={{ height: 6, gap: 2, opacity: empty ? 0.4 : 1 }}
      >
        <View style={{ flex: inShare, backgroundColor: palette.verdigrisLt }} />
        <View style={{ flex: 1 - inShare, backgroundColor: palette.trackOff }} />
      </View>

      <View className="mt-4 flex-row">
        <Total label="Came in" amount={formatAmount(totalIn)} swatch={palette.verdigrisLt} />
        <View className="mx-4 w-px self-stretch" style={{ backgroundColor: palette.hairlineSoft }} />
        <Total label="Went out" amount={formatAmount(totalOut)} swatch={palette.trackOff} />
      </View>
    </HeroCard>
  );
}

function Total({ label, amount, swatch }: { label: string; amount: string; swatch: string }) {
  return (
    <View className="flex-1" accessible accessibilityLabel={`${label} ${amount}`}>
      <View className="flex-row items-center gap-2">
        <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: swatch }} />
        <Text maxFontSizeMultiplier={1.3} className="font-sans text-[13px] leading-[18px] text-ink-soft">
          {label}
        </Text>
      </View>
      <Text
        numberOfLines={1}
        adjustsFontSizeToFit
        maxFontSizeMultiplier={1.3}
        className="mt-1 font-sans-semibold text-[18px] leading-6 text-ink-bright"
        style={{ fontVariant: ["tabular-nums"] }}
      >
        {amount}
      </Text>
    </View>
  );
}
