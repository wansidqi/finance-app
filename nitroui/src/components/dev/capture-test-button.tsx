// Dev-only button that fires fake payment alerts (built from the seed data)
// through auto-capture and reports what was recorded. Renders nothing
// in release builds.
import { View } from "nitro-ui-renderer";
import { Platform } from "nitro-ui-core";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { AppText } from "@/components/silver/app-text";
import { DevToolRow } from "@/components/dev/dev-tools";
import { haptic } from "@/constants/motion";
import { captureMode } from "@/transaction-capture";
import { runCaptureTest, type CaptureTestMode } from "@/services/dev-capture-test";
import { invalidateTransactionQueries } from "@/services/transaction";
import { palette } from "@/constants/palette";

export function CaptureTestButton() {
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [result, setResult] = useState<{ passed: number; total: number; lines: string[] } | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!__DEV__) return null;

  const platform = Platform.OS === "ios" ? "ios" : "android";

  const run = async (mode: CaptureTestMode) => {
    if (busy) return;
    if (!captureMode()) {
      setError("Auto-capture needs a native dev build (not Expo Go or web).");
      return;
    }
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const res = await runCaptureTest(mode, platform);
      invalidateTransactionQueries(queryClient);
      if (res.passed === res.total) haptic.success();
      else haptic.error();
      setResult(res);
    } catch (err: any) {
      haptic.error();
      setError(err?.message ?? "Unknown error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <View>
      <DevToolRow
        icon="bug-outline"
        label={busy ? "Running capture test…" : "Test auto-capture"}
        description="Fire fake payment alerts through auto-capture"
        onPress={() => setExpanded((v) => !v)}
        disabled={busy}
        keepOpen
      />
      {expanded && platform === "android" ? (
        <>
          <DevToolRow
            icon="notifications-outline"
            label="Real alerts"
            description="Posts fake bank alerts as notifications; the listener catches them (needs notification access)"
            onPress={() => void run("notification")}
            disabled={busy}
            keepOpen
          />
          <DevToolRow
            icon="flask-outline"
            label="Queue only"
            description="Skips the notification and feeds the capture queue directly"
            onPress={() => void run("queue")}
            disabled={busy}
            keepOpen
          />
        </>
      ) : null}
      {expanded && platform === "ios" ? (
        <DevToolRow
          icon="flask-outline"
          label="Simulate Apple Pay"
          description="Simulates 4 Apple Pay payments as if the Log Card Payment shortcut ran"
          onPress={() => void run("queue")}
          disabled={busy}
          keepOpen
        />
      ) : null}
      {result ? (
        <View layout={{ marginTop: 4, marginBottom: 8 }}>
          <AppText fontWeight="semibold" fontSize={13} lineHeight={18} color={palette.ink}>
            {`Capture test: ${result.passed}/${result.total} passed`}
          </AppText>
          <AppText fontSize={12} lineHeight={16} color={palette.inkSoft}>
            {result.lines.join("\n")}
          </AppText>
        </View>
      ) : null}
      {error ? (
        <AppText fontSize={12} lineHeight={16} color={palette.ember} layout={{ marginTop: 4 }}>
          {error}
        </AppText>
      ) : null}
    </View>
  );
}
