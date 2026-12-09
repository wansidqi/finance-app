// Dev-only button that fires fake payment alerts (built from the seed data)
// through auto-capture and reports what was recorded. Renders nothing
// in release builds.
import { DevToolRow } from "@/components/dev/dev-tools";
import { haptic } from "@/constants/motion";
import { captureMode } from "@/modules/transaction-capture";
import { CaptureTestMode, runCaptureTest } from "@/services/dev-capture-test";
import { invalidateTransactionQueries } from "@/services/transaction";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Alert, Platform } from "react-native";

export function CaptureTestButton() {
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);

  if (!__DEV__) return null;

  const platform = Platform.OS === "ios" ? "ios" : "android";

  const run = async (mode: CaptureTestMode) => {
    if (busy) return;
    setBusy(true);
    try {
      const { passed, total, lines } = await runCaptureTest(mode, platform);
      invalidateTransactionQueries(queryClient);
      if (passed === total) haptic.success();
      else haptic.error();
      Alert.alert(`Capture test: ${passed}/${total} passed`, lines.join("\n"));
    } catch (err: any) {
      haptic.error();
      Alert.alert("Capture test failed", err?.message ?? "Unknown error");
    } finally {
      setBusy(false);
    }
  };

  const open = () => {
    if (!captureMode()) {
      Alert.alert("Not available", "Auto-capture needs a native dev build (not Expo Go or web).");
      return;
    }
    if (platform === "android") {
      Alert.alert(
        "Test auto-capture",
        "Real alerts: posts fake bank alerts as notifications, so the listener catches them (needs notification access).\n\nQueue only: skips the notification and feeds the capture queue directly.",
        [
          { text: "Cancel", style: "cancel" },
          { text: "Queue only", onPress: () => run("queue") },
          { text: "Real alerts", onPress: () => run("notification") },
        ],
      );
    } else {
      Alert.alert(
        "Test auto-capture",
        "Simulates 4 Apple Pay payments as if the Log Card Payment shortcut ran. To test the shortcut itself, run Log Card Payment by hand in the Shortcuts app, then come back.",
        [
          { text: "Cancel", style: "cancel" },
          { text: "Simulate Apple Pay", onPress: () => run("queue") },
        ],
      );
    }
  };

  return (
    <DevToolRow
      icon="bug-outline"
      label="Test auto-capture"
      description="Fire fake payment alerts through auto-capture"
      onPress={open}
      disabled={busy}
    />
  );
}
