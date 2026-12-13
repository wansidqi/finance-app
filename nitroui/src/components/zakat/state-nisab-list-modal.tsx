import { ScrollView, ScrollViewContent, View } from "nitro-ui-renderer";
import { formatFriendlyDate } from "../../constants/format";
import { palette } from "../../constants/palette";
import { MALAYSIA_STATES, MALAYSIA_STATE_LABELS, type MalaysiaStateKey, type StateNisabRate } from "../../interface/nisab-state";
import { AppText } from "../silver/app-text";
import { Sheet } from "../silver/sheet";
import { SheetHost } from "../silver/sheet-host";

// Port of mobile/components/zakat/state-nisab-list-modal.tsx: "Nisab by
// state" sheet listing every state's rate (public figures — always shown,
// never masked by hide-amounts, exactly as mobile renders them here).
// Mobile has no current-state highlight; `currentState` is an optional
// nitro-only addition (the detected state, when the screen knows it),
// styled with the design system's selected-state gold. Omitting it renders
// mobile's plain list. Loading swaps mobile's ActivityIndicator (no
// renderer equivalent) for a centered "Loading…" line.

interface StateNisabListModalProps {
  visible: boolean;
  onClose: () => void;
  rates: StateNisabRate[] | undefined;
  isLoading: boolean;
  /** The user's detected state, highlighted gold. Optional. */
  currentState?: MalaysiaStateKey | null;
}

export function StateNisabListModal({ visible, onClose, rates, isLoading, currentState }: StateNisabListModalProps) {
  const rateByState = new Map((rates ?? []).map((r) => [r.state, r]));

  return (
    <SheetHost visible={visible} onClose={onClose}>
      <Sheet fill title="Nisab by state" onClose={onClose}>
        <AppText color={palette.inkSoft} fontSize={12} lineHeight={16} layout={{ marginBottom: 16 }}>
          Live rates scraped from each state&apos;s zakat authority, with a Gemini-estimated fallback where scraping isn&apos;t available
        </AppText>

        {isLoading ? (
          <View layout={{ alignItems: "center", paddingVertical: 40 }}>
            <AppText color={palette.inkSoft} fontSize={14} lineHeight={20} numberOfLines={1} iosRenderer="core-text">
              Loading…
            </AppText>
          </View>
        ) : (
          <ScrollView showsVerticalScrollIndicator={false} layout={{ flex: 1 }}>
            <ScrollViewContent>
              {MALAYSIA_STATES.map((stateKey) => {
                const rate = rateByState.get(stateKey);
                const isCurrent = currentState != null && currentState === stateKey;

                return (
                  <View key={stateKey}>
                    <View layout={{ paddingVertical: 14 }}>
                      <View layout={{ flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between" }}>
                        <View layout={{ flex: 1, paddingRight: 12 }}>
                          <AppText
                            color={isCurrent ? palette.gold : palette.ink}
                            fontWeight="semibold"
                            fontSize={15}
                            lineHeight={20}
                            numberOfLines={1}
                            ellipsizeMode="tail"
                            iosRenderer="core-text"
                          >
                            {MALAYSIA_STATE_LABELS[stateKey]}
                          </AppText>
                          {rate?.zakatAgency ? (
                            <AppText color={palette.inkSoft} fontSize={12} lineHeight={16} layout={{ marginTop: 2 }} numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
                              {rate.zakatAgency}
                            </AppText>
                          ) : null}
                        </View>

                        {rate ? (
                          <View layout={{ alignItems: "flex-end" }}>
                            <AppText
                              color={isCurrent ? palette.gold : palette.ink}
                              fontWeight="semibold"
                              fontSize={15}
                              lineHeight={20}
                              numberOfLines={1}
                              iosRenderer="core-text"
                            >
                              {`RM${rate.nisabRM.toLocaleString()}`}
                            </AppText>
                            <AppText color={palette.inkSoft} fontSize={12} lineHeight={16} layout={{ marginTop: 2 }} numberOfLines={1} iosRenderer="core-text">
                              {rate.isScraped ? `Checked ${formatFriendlyDate(rate.asOf)}` : `AI estimate · ${formatFriendlyDate(rate.asOf)}`}
                            </AppText>
                          </View>
                        ) : (
                          <AppText color={palette.inkSoft} fontSize={14} lineHeight={20} numberOfLines={1} iosRenderer="core-text">
                            Unavailable
                          </AppText>
                        )}
                      </View>

                      {rate?.goldUrufWornGrams != null ? (
                        <AppText color={palette.inkSoft} fontSize={12} lineHeight={16} layout={{ marginTop: 8 }}>
                          {`Worn-jewelry (uruf) exemption: ${rate.goldUrufWornGrams}g`}
                        </AppText>
                      ) : null}
                      {!rate ? (
                        <AppText color={palette.inkSoft} fontSize={12} lineHeight={16} layout={{ marginTop: 8 }}>
                          Not available yet — falling back to PPZ-MAIWP&apos;s rate
                        </AppText>
                      ) : null}
                      {rate && !rate.isScraped ? (
                        <AppText color={palette.inkSoft} fontSize={12} lineHeight={16} layout={{ marginTop: 8 }}>
                          No live scrape for this state — figure is Google Gemini&apos;s web-search-grounded estimate, refreshed monthly
                        </AppText>
                      ) : null}
                    </View>
                    <View layout={{ height: 1, width: "100%" }} style={{ background: palette.hairlineSoft }} />
                  </View>
                );
              })}
            </ScrollViewContent>
          </ScrollView>
        )}
      </Sheet>
    </SheetHost>
  );
}
