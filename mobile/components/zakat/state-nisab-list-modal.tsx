import { Sheet } from "@/components/silver/sheet";
import { palette } from "@/constants/palette";
import { MALAYSIA_STATES, MALAYSIA_STATE_LABELS, StateNisabRate } from "@/interface/nisab-state";
import { ActivityIndicator, Modal, ScrollView, Text, useWindowDimensions, View } from "react-native";

interface StateNisabListModalProps {
  visible: boolean;
  onClose: () => void;
  rates: StateNisabRate[] | undefined;
  isLoading: boolean;
}

function formatAsOf(asOf: string) {
  const parsed = new Date(asOf);
  if (Number.isNaN(parsed.getTime())) return asOf;
  return parsed.toLocaleDateString("en-MY", { day: "numeric", month: "short", year: "numeric" });
}

export function StateNisabListModal({
  visible,
  onClose,
  rates,
  isLoading,
}: StateNisabListModalProps) {
  const { height } = useWindowDimensions();
  const rateByState = new Map((rates ?? []).map((r) => [r.state, r]));

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <View
        className="flex-1 justify-end"
        style={{ backgroundColor: palette.scrim }}
      >
        <Sheet title="Nisab by state" onClose={onClose}>
          <Text className="mb-4 font-sans text-[12px] leading-4 text-ink-soft">
            Live rates scraped from each state&apos;s zakat authority, with a
            Gemini-estimated fallback where scraping isn&apos;t available
          </Text>

          {isLoading ? (
            <View className="items-center py-10">
              <ActivityIndicator color={palette.verdigrisLt} />
            </View>
          ) : (
            <ScrollView showsVerticalScrollIndicator={false} style={{ maxHeight: height * 0.55 }}>
              {MALAYSIA_STATES.map((stateKey) => {
                const rate = rateByState.get(stateKey);

                return (
                  <View key={stateKey} className="border-b py-3.5"
                    style={{ borderBottomColor: palette.hairlineSoft }}>
                    <View className="flex-row items-start justify-between">
                      <View className="flex-1 pr-3">
                        <Text className="font-sans-semibold text-[15px] leading-5 text-ink">
                          {MALAYSIA_STATE_LABELS[stateKey]}
                        </Text>
                        {rate?.zakatAgency && (
                          <Text className="mt-0.5 font-sans text-[12px] leading-4 text-ink-soft">
                            {rate.zakatAgency}
                          </Text>
                        )}
                      </View>

                      {rate ? (
                        <View className="items-end">
                          <Text
                            className="font-sans-semibold text-[15px] leading-5 text-ink"
                            style={{ fontVariant: ["tabular-nums"] }}
                          >
                            RM{rate.nisabRM.toLocaleString()}
                          </Text>
                          <Text className="mt-0.5 font-sans text-[12px] leading-4 text-ink-soft">
                            {rate.isScraped ? "Checked" : "AI estimate ·"} {formatAsOf(rate.asOf)}
                          </Text>
                        </View>
                      ) : (
                        <Text className="font-sans text-[14px] leading-5 text-ink-soft">
                          Unavailable
                        </Text>
                      )}
                    </View>

                    {rate?.goldUrufWornGrams != null && (
                      <Text className="mt-2 font-sans text-[12px] leading-4 text-ink-soft">
                        Worn-jewelry (uruf) exemption: {rate.goldUrufWornGrams}g
                      </Text>
                    )}
                    {!rate && (
                      <Text className="mt-2 font-sans text-[12px] leading-4 text-ink-soft">
                        Not available yet — falling back to PPZ-MAIWP&apos;s
                        rate
                      </Text>
                    )}
                    {rate && !rate.isScraped && (
                      <Text className="mt-2 font-sans text-[12px] leading-4 text-ink-soft">
                        No live scrape for this state — figure is Google
                        Gemini&apos;s web-search-grounded estimate, refreshed
                        monthly
                      </Text>
                    )}
                  </View>
                );
              })}
            </ScrollView>
          )}
        </Sheet>
      </View>
    </Modal>
  );
}
