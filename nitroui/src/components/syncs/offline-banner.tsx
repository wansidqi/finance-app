import { useEffect, useState } from "react";
import { Text, View } from "nitro-ui-renderer";
import { palette } from "@/constants/palette";
import { getApiVersionState, subscribeApiVersion } from "@/local/api-version";
import {
  getLastMirrorAt,
  getLastOfflineFallbackAt,
  subscribeOfflineFallback,
} from "@/local/remote/offline";
import { addAppStateListener } from "@/platform/app-state";
import { refreshServerMirror } from "@/services/server-export";

function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString("en-MY", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

/**
 * Shown while server-mode reads are being served from this phone's SQLite
 * mirror because the server could not be reached. Clears itself when a
 * round-trip succeeds again (remote/offline.ts) or a mirror refresh lands.
 *
 * Port note: simplified for NitroUI — no safe-area insets (fixed top
 * padding), no icons (text only). On return to the foreground it re-runs
 * `refreshServerMirror()` (as mobile did via `AppState`) and then
 * re-evaluates its displayed state.
 */
export function OfflineBanner() {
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
    const subscription = addAppStateListener((state) => {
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

  return (
    <>
      {updateNeeded ? (
        <View
          layout={{ paddingTop: visible ? 8 : 16, paddingBottom: 10, paddingHorizontal: 16 }}
          style={{ background: palette.trackOff }}
        >
          <Text color="#ffffff" fontSize={13} lineHeight={18} fontWeight="semibold">
            Update needed — this app version is too old for your data server. Your data on this phone is safe;
            update the app to keep syncing.
          </Text>
        </View>
      ) : null}
      {visible ? (
        <View
          layout={{ paddingTop: updateNeeded ? 8 : 16, paddingBottom: 10, paddingHorizontal: 16 }}
          style={{ background: palette.trackOff }}
        >
          <Text color="#ffffff" fontSize={13} lineHeight={18} fontWeight="semibold">
            Offline — showing this phone&apos;s last synced data
            {mirrorAt ? ` (as of ${formatDateTime(mirrorAt)})` : " (nothing synced yet)"}. New transactions queue on
            this phone and sync when the server is back.
          </Text>
        </View>
      ) : null}
    </>
  );
}
