import { palette } from "@/constants/palette";
import { getLastMirrorAt, getLastOfflineFallbackAt, subscribeOfflineFallback } from "@/local/remote/offline";
import { useEffect, useState } from "react";
import { AppState, Text, View } from "react-native";

function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString("en-MY", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });
}

/**
 * Shown while server-mode reads are being served from this phone's SQLite
 * mirror because the server could not be reached. Hides again once a mirror
 * refresh has succeeded after the last fallback.
 */
export function OfflineBanner() {
  const [mirrorAt, setMirrorAt] = useState<string | null>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    let live = true;
    const check = async () => {
      const fallbackAt = getLastOfflineFallbackAt();
      const mirror = await getLastMirrorAt();
      if (!live) return;
      setMirrorAt(mirror);
      setVisible(!!fallbackAt && (!mirror || fallbackAt > mirror));
    };
    check();
    const unsubscribe = subscribeOfflineFallback(check);
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") check();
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
        paddingHorizontal: 16,
        paddingVertical: 8,
      }}
    >
      <Text className="font-sans-semibold text-[13px] leading-[18px] text-white">
        Offline — showing this phone&apos;s last synced data
        {mirrorAt ? ` (as of ${formatDateTime(mirrorAt)})` : " (nothing synced yet)"}. Changes cannot be saved until
        the server is reachable.
      </Text>
    </View>
  );
}
