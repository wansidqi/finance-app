import { useMemo, useRef } from "react";
import { TapGestureRecognizer, View } from "nitro-ui-renderer";
import { formatFriendlyDate } from "../../constants/format";
import { palette } from "../../constants/palette";
import { MALAYSIA_STATE_LABELS, type DetectedLocation } from "../../interface/nisab-state";
import type { ZakatTrackerDto } from "../../interface/zakat";
import { AppText } from "../silver/app-text";
import { Plate } from "../silver/plate";
import { SilverIcon } from "../silver/silver-icon";

// Port of mobile/components/zakat/nisab-source-banner.tsx: section heading
// "Nisab source", one Plate with the source status and two actions
// (detect my state / nisab by state). The caller supplies section spacing.
// Renderer adaptation: no ActivityIndicator, so a loading action dims the
// whole cell to 50% instead of swapping the icon for a spinner (mobile
// swaps in a small verdigrisLt spinner). Tap targets are TapGesture-
// Recognizers (mobile Pressable, min-h-44) with the icon-button pattern.

function ActionRow({
  label,
  icon,
  onPress,
  loading,
}: {
  label: string;
  icon: string;
  onPress: () => void;
  loading?: boolean;
}) {
  const latest = useRef({ onPress, loading });
  latest.current = { onPress, loading };
  const tap = useMemo(() => {
    const recognizer = new TapGestureRecognizer();
    recognizer.onTap = () => {
      if (latest.current.loading) return;
      latest.current.onPress();
    };
    return recognizer;
  }, []);

  return (
    <View
      isUserInteractionEnabled={!loading}
      layout={{ flex: 1, minHeight: 44, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 }}
      style={{ opacity: loading ? 0.5 : 1 }}
      gestureRecognizers={[tap]}
    >
      <SilverIcon name={icon} size={18} color={palette.gold} />
      <AppText color={palette.verdigrisLt} fontWeight="semibold" fontSize={14} lineHeight={20} numberOfLines={1} iosRenderer="core-text">
        {label}
      </AppText>
    </View>
  );
}

function BannerRow({
  title,
  subtitle,
  onDetect,
  isDetecting,
  onShowStateList,
}: {
  title: string;
  subtitle: string;
  onDetect: () => void;
  isDetecting: boolean;
  onShowStateList: () => void;
}) {
  return (
    <Plate>
      <AppText color={palette.ink} fontWeight="semibold" fontSize={15} lineHeight={20}>
        {title}
      </AppText>
      <AppText color={palette.inkSoft} fontSize={14} lineHeight={20} layout={{ marginTop: 2 }}>
        {subtitle}
      </AppText>
      <View layout={{ marginTop: 12 }}>
        <View layout={{ height: 1, width: "100%" }} style={{ background: palette.hairlineSoft }} />
        <View layout={{ flexDirection: "row", alignItems: "center" }}>
          <ActionRow label="Detect my state" icon="reload" onPress={onDetect} loading={isDetecting} />
          <View layout={{ width: 1, height: 24 }} style={{ background: palette.hairlineSoft }} />
          <ActionRow label="Nisab by state" icon="list" onPress={onShowStateList} />
        </View>
      </View>
    </Plate>
  );
}

const formatChecked = (iso: string) => `Checked ${formatFriendlyDate(iso)}`;

// A section heading, then one card with the source status and its actions.
// The caller supplies the section spacing.
export function NisabSourceBanner({
  source,
  detectedLocation,
  onDetect,
  isDetecting,
  onShowStateList,
}: {
  source: ZakatTrackerDto["nisab_source"] | undefined;
  detectedLocation: DetectedLocation | null;
  onDetect: () => void;
  isDetecting: boolean;
  onShowStateList: () => void;
}) {
  if (!source) return null;
  const actions = { onDetect, isDetecting, onShowStateList };

  const heading = (
    <AppText color={palette.inkBright} fontWeight="semibold" fontSize={17} lineHeight={24} layout={{ marginBottom: 8 }}>
      Nisab source
    </AppText>
  );

  if (source.kind === "state") {
    return (
      <View>
        {heading}
        <BannerRow title={`Nisab from ${MALAYSIA_STATE_LABELS[source.state]}'s zakat authority`} subtitle={formatChecked(source.asOf)} {...actions} />
      </View>
    );
  }

  if (source.kind === "ai_fallback") {
    return (
      <View>
        {heading}
        <BannerRow title={`Nisab from an AI summary for ${MALAYSIA_STATE_LABELS[source.state]}`} subtitle={formatChecked(source.asOf)} {...actions} />
      </View>
    );
  }

  if (source.kind === "ppz_fallback") {
    const detectedState = detectedLocation?.state ? `${MALAYSIA_STATE_LABELS[detectedLocation.state]}'s own rate isn't available yet — using` : "Using";
    return (
      <View>
        {heading}
        <BannerRow title={`${detectedState} PPZ-MAIWP's published rate`} subtitle={formatChecked(source.asOf)} {...actions} />
      </View>
    );
  }

  // "unavailable" — but *why* varies, and the difference matters: never
  // detected vs. detected-but-unsupported look identical from the resolved
  // nisab alone, so without this the banner never visibly changes after
  // tapping "detect", which reads as "the tap did nothing." No computed
  // fallback stands in here — plainly saying nisab isn't available yet.
  let title = "Nisab unavailable";
  let subtitle = "Detect your state, or check back shortly";

  if (detectedLocation) {
    if (detectedLocation.method === "unavailable") {
      title = "Couldn't detect your location";
      subtitle = "Check that location access is allowed for this app, then try again";
    } else if (detectedLocation.state) {
      title = `Detected: ${MALAYSIA_STATE_LABELS[detectedLocation.state]}`;
      subtitle = "Nisab unavailable for this state right now — check back shortly";
    } else {
      title = "Couldn't match your location to a state";
      subtitle = "Nisab unavailable right now — check back shortly";
    }
  }

  return (
    <View>
      {heading}
      <BannerRow title={title} subtitle={subtitle} {...actions} />
    </View>
  );
}
