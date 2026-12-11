import { palette } from "@/constants/palette";
import { getApiVersionState, subscribeApiVersion } from "@/local/api-version";
import { getLastMirrorAt, getLastOfflineFallbackAt, subscribeOfflineFallback } from "@/local/remote/offline";
import { refreshServerMirror } from "@/services/server-export";
import { Ionicons } from "@expo/vector-icons";
import { useEffect, useState } from "react";
import { AppState, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString("en-MY", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });
}

/**
 * Shown while server-mode reads are being served from this phone's SQLite
 * mirror because the server could not be reached. Clears itself when a
 * round-trip succeeds again (remote/offline.ts) or a mirror refresh lands.
 */
export function OfflineBanner() {
  const insets = useSafeAreaInsets();
  const [mirrorAt, setMirrorAt] = useState<string | null>(null);
  const [visible, setVisible] = useState(false);
  const [updateNeeded, setUpdateNeeded] = useState(false);

  useEffect(() => {
    let live = true;
    const check = async () => {
      const fallbackAt = getLastOfflineFallbackAt();
      const mirror = await getLastMirrorAt();
      if (!live) return;
      setMirrorAt(mirror);
      setVisible(fallbackAt !== null);
      setUpdateNeeded(getApiVersionState().incompatible);
    };
    check();
    const unsubscribe = subscribeOfflineFallback(check);
    const unsubscribeVersion = subscribeApiVersion(check);
    const subscription = AppState.addEventListener("change", (state) => {
      if (state !== "active") return;
      // Back in the foreground: try to reach the server again, then re-evaluate.
      refreshServerMirror()
        .catch(() => false)
        .finally(check);
    });
    return () => {
      live = false;
      unsubscribe();
      unsubscribeVersion();
      subscription.remove();
    };
  }, []);

  if (!visible && !updateNeeded) return null;

  const barStyle = {
    backgroundColor: palette.trackOff,
    paddingBottom: 10,
    paddingHorizontal: 16,
  };

  return (
    <>
      {updateNeeded ? (
        <View
          accessibilityRole="alert"
          pointerEvents="none"
          style={{ ...barStyle, paddingTop: visible ? 8 : insets.top + 8 }}
        >
          <View className="flex-row items-center gap-2">
            <Ionicons name="arrow-up-circle-outline" size={16} color="#fff" />
            <Text className="flex-1 font-sans-semibold text-[13px] leading-[18px] text-white">
              Update needed — this app version is too old for your data server. Your data on this phone is safe;
              update the app to keep syncing.
            </Text>
          </View>
        </View>
      ) : null}
      {visible ? (
        <View
          accessibilityRole="alert"
          pointerEvents="none"
          style={{ ...barStyle, paddingTop: updateNeeded ? 8 : insets.top + 8 }}
        >
          <View className="flex-row items-center gap-2">
            <Ionicons name="cloud-offline-outline" size={16} color="#fff" />
            <Text className="flex-1 font-sans-semibold text-[13px] leading-[18px] text-white">
              Offline — showing this phone&apos;s last synced data
              {mirrorAt ? ` (as of ${formatDateTime(mirrorAt)})` : " (nothing synced yet)"}. New transactions queue on
              this phone and sync when the server is back.
            </Text>
          </View>
        </View>
      ) : null}
    </>
  );
}
