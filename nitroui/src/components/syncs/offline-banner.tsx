import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { TapGestureRecognizer, Text, View, useSafeAreaInsets, type StyleProps, type ViewProps } from "nitro-ui-renderer";
import { palette } from "@/constants/palette";
import { SilverIcon } from "@/components/silver/silver-icon";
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

/** Mobile Pressable row: a View carrying a tap recognizer. */
function TapBox({
  onPress,
  layout,
  style,
  disabled,
  children,
}: {
  onPress: () => void;
  layout?: ViewProps["layout"];
  style?: StyleProps;
  disabled?: boolean;
  children?: ReactNode;
}) {
  const latest = useRef({ onPress, disabled });
  latest.current = { onPress, disabled };
  const tap = useMemo(() => {
    const recognizer = new TapGestureRecognizer();
    recognizer.onTap = () => {
      if (!latest.current.disabled) latest.current.onPress();
    };
    return recognizer;
  }, []);
  return (
    <View isUserInteractionEnabled={!disabled} layout={layout} style={style} gestureRecognizers={[tap]}>
      {children}
    </View>
  );
}

/**
 * Shown while server-mode reads are being served from this phone's SQLite
 * mirror because the server could not be reached. Clears itself when a
 * round-trip succeeds again (remote/offline.ts) or a mirror refresh lands.
 * Suppressed while any query is on its first load: a fallback noted during
 * startup (a read failing before the session/queries settle) must not flash
 * the bar over the loading skeleton — it appears only once loading has
 * settled with mirror data actually in place.
 *
 * Port note: as on mobile, the first bar pads by the top safe-area inset
 * (+8) so its text clears the status bar; later bars pad 8 (mobile parity,
 * incl. the leading icons). On return to the foreground it re-runs
 * `refreshServerMirror()` (as mobile did via `AppState`) and then
 * re-evaluates its displayed state. The Retry pill (nitro addition — mobile
 * has no button) runs that same recheck on demand.
 */
export function OfflineBanner() {
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const [mirrorAt, setMirrorAt] = useState<string | null>(null);
  const [visible, setVisible] = useState(false);
  const [updateNeeded, setUpdateNeeded] = useState(false);
  const [checking, setChecking] = useState(false);
  const [isInitialLoading, setIsInitialLoading] = useState(false);
  const mountedRef = useRef(true);
  const checkingRef = useRef(false);

  // True while any query is fetching its first result (status pending —
  // disabled queries sit pending but never fetch, hence the fetchStatus
  // check). Background refetches keep status success, so the bar stays up
  // while settled mirror data is on screen being refreshed.
  useEffect(() => {
    const compute = () => {
      const loading = queryClient
        .getQueryCache()
        .getAll()
        .some((q) => q.state.status === "pending" && q.state.fetchStatus === "fetching");
      setIsInitialLoading((prev) => (prev === loading ? prev : loading));
    };
    compute();
    return queryClient.getQueryCache().subscribe(compute);
  }, [queryClient]);

  const check = useCallback(async () => {
    const fallbackAt = getLastOfflineFallbackAt();
    const mirror = await getLastMirrorAt();
    if (!mountedRef.current) return;
    setMirrorAt(mirror);
    setVisible(fallbackAt !== null);
    setUpdateNeeded(getApiVersionState().incompatible);
  }, []);

  const recheck = useCallback(async () => {
    if (checkingRef.current) return;
    checkingRef.current = true;
    setChecking(true);
    try {
      // Try to reach the server again, then re-evaluate.
      await refreshServerMirror().catch(() => false);
      await check();
    } finally {
      checkingRef.current = false;
      if (mountedRef.current) setChecking(false);
    }
  }, [check]);
  const recheckRef = useRef(recheck);
  recheckRef.current = recheck;

  useEffect(() => {
    mountedRef.current = true;
    check();
    const unsubscribe = subscribeOfflineFallback(check);
    const unsubscribeVersion = subscribeApiVersion(check);
    const subscription = addAppStateListener((state) => {
      if (state !== "active") return;
      void recheckRef.current();
    });
    return () => {
      mountedRef.current = false;
      unsubscribe();
      unsubscribeVersion();
      subscription.remove();
    };
  }, [check]);

  if (isInitialLoading) return null;
  if (!visible && !updateNeeded) return null;

  const barLayout = { paddingBottom: 10, paddingHorizontal: 16 };

  return (
    <>
      {updateNeeded ? (
        <View
          layout={{ ...barLayout, paddingTop: visible ? 8 : insets.top + 8, flexDirection: "row", alignItems: "center", gap: 8 }}
          style={{ background: palette.trackOff }}
        >
          <SilverIcon name="arrow-up-circle-outline" size={16} color="#ffffff" />
          <Text color="#ffffff" fontSize={13} lineHeight={18} fontWeight="semibold" layout={{ flex: 1 }}>
            Update needed — this app version is too old for your data server. Your data on this phone is safe;
            update the app to keep syncing.
          </Text>
        </View>
      ) : null}
      {visible ? (
        <View
          layout={{ ...barLayout, paddingTop: updateNeeded ? 8 : insets.top + 8, flexDirection: "row", alignItems: "center", gap: 8 }}
          style={{ background: palette.trackOff }}
        >
          <SilverIcon name="cloud-offline-outline" size={16} color="#ffffff" />
          <Text color="#ffffff" fontSize={13} lineHeight={18} fontWeight="semibold" layout={{ flex: 1 }}>
            Offline — showing this phone&apos;s last synced data
            {mirrorAt ? ` (as of ${formatDateTime(mirrorAt)})` : " (nothing synced yet)"}. New transactions queue on
            this phone and sync when the server is back.
          </Text>
          <TapBox
            onPress={() => void recheck()}
            disabled={checking}
            layout={{ minHeight: 40, justifyContent: "center", paddingHorizontal: 14, borderWidth: 1 }}
            style={{ borderColor: palette.hairline, background: "rgba(255,255,255,0.12)", cornerRadius: 999, opacity: checking ? 0.6 : 1 }}
          >
            <Text color="#ffffff" fontSize={12} lineHeight={16} fontWeight="semibold">
              {checking ? "Checking…" : "Retry"}
            </Text>
          </TapBox>
        </View>
      ) : null}
    </>
  );
}
