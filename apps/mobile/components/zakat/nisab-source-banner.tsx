import { Plate } from "@/components/silver/plate";
import { PRESSED_OPACITY } from "@/constants/motion";
import { palette } from "@/constants/palette";
import { DetectedLocation, MALAYSIA_STATE_LABELS } from "@/interface/nisab-state";
import { ZakatTrackerDto } from "@/interface/zakat";
import { Ionicons } from "@expo/vector-icons";
import { ActivityIndicator, Pressable, Text, View } from "react-native";

function ActionRow({
  label,
  icon,
  onPress,
  loading,
}: {
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  onPress: () => void;
  loading?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={loading}
      hitSlop={4}
      className="min-h-[44px] flex-1 flex-row items-center justify-center gap-2"
      style={({ pressed }) => ({ opacity: pressed ? PRESSED_OPACITY : 1 })}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      {loading ? (
        <ActivityIndicator size="small" color={palette.verdigrisLt} />
      ) : (
        <Ionicons name={icon} size={18} color={palette.gold} />
      )}
      <Text className="font-sans-semibold text-[14px] leading-5 text-verdigris-lt">{label}</Text>
    </Pressable>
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
      <Text className="font-sans-semibold text-[15px] leading-5 text-ink">{title}</Text>
      <Text className="mt-0.5 font-sans text-[14px] leading-5 text-ink-soft">{subtitle}</Text>
      <View
        className="mt-3 flex-row items-center"
        style={{ borderTopWidth: 1, borderTopColor: palette.hairlineSoft }}
      >
        <ActionRow label="Detect my state" icon="reload" onPress={onDetect} loading={isDetecting} />
        <View style={{ width: 1, height: 24, backgroundColor: palette.hairlineSoft }} />
        <ActionRow label="Nisab by state" icon="list" onPress={onShowStateList} />
      </View>
    </Plate>
  );
}

const formatChecked = (iso: string) =>
  `Checked ${new Date(iso).toLocaleDateString("en-MY", {
    day: "numeric",
    month: "short",
    year: "numeric",
  })}`;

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
    <Text className="mb-2 font-sans-semibold text-[17px] leading-6 text-ink-bright">Nisab source</Text>
  );

  if (source.kind === "state") {
    return (
      <View>
        {heading}
        <BannerRow
          title={`Nisab from ${MALAYSIA_STATE_LABELS[source.state]}'s zakat authority`}
          subtitle={formatChecked(source.asOf)}
          {...actions}
        />
      </View>
    );
  }

  if (source.kind === "ai_fallback") {
    return (
      <View>
        {heading}
        <BannerRow
          title={`Nisab from an AI summary for ${MALAYSIA_STATE_LABELS[source.state]}`}
          subtitle={formatChecked(source.asOf)}
          {...actions}
        />
      </View>
    );
  }

  if (source.kind === "ppz_fallback") {
    const detectedState = detectedLocation?.state
      ? `${MALAYSIA_STATE_LABELS[detectedLocation.state]}'s own rate isn't available yet — using`
      : "Using";
    return (
      <View>
        {heading}
        <BannerRow
          title={`${detectedState} PPZ-MAIWP's published rate`}
          subtitle={formatChecked(source.asOf)}
          {...actions}
        />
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
