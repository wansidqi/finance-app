import { palette } from "@/constants/palette";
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

  useEffect(() => {
    let live = true;
    const check = async () => {
      const fallbackAt = getLastOfflineFallbackAt();
      const mirror = await getLastMirrorAt();
      if (!live) return;
      setMirrorAt(mirror);
      setVisible(fallbackAt !== null);
    };
    check();
    const unsubscribe = subscribeOfflineFallback(check);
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
      subscription.remove();
    };
  }, []);

  if (!visible) return null;

  return (
    <View
      accessibilityRole="alert"
      pointerEvents="none"
      style={{
        backgroundColor: palette.trackOff,
        paddingTop: insets.top + 8,
        paddingBottom: 10,
        paddingHorizontal: 16,
      }}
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
  );
}
