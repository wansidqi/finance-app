// TEMPORARY dev-only button that deletes all user data. Renders nothing in release builds.
import { View } from "nitro-ui-renderer";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { AppText } from "@/components/silver/app-text";
import { DevToolRow } from "@/components/dev/dev-tools";
import { haptic } from "@/constants/motion";
import { wipeAllData } from "@/local/dev-seed";
import { ackQueue, peekQueue } from "@/transaction-capture";
import { syncReminderNotifications } from "@/services/reminder-notifications";
import { syncZakatReminders } from "@/services/zakat-notifications";
import { palette } from "@/constants/palette";

/** Deletes every account, transaction, liability, goal, reminder, receipt and document on this device. */
export function WipeButton() {
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [armed, setArmed] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!__DEV__) return null;

  const run = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const rows = await wipeAllData();
      // Alerts caught but not yet stored would otherwise come back on the next sync.
      ackQueue(peekQueue().map((e) => e.id));
      // Their reminders are gone, so their scheduled notifications go too.
      await syncReminderNotifications([]);
      await syncZakatReminders([]);
      // Drops every cached result and refetches the ones on screen (clear() would leave mounted screens stale).
      await queryClient.resetQueries();
      haptic.success();
      setResult(`Removed ${rows} rows. Settings were kept.`);
    } catch (err: any) {
      haptic.error();
      setError(err?.message ?? "Unknown error");
    } finally {
      setBusy(false);
      setArmed(false);
    }
  };

  return (
    <View>
      <DevToolRow
        icon="trash-outline"
        label={busy ? "Deleting…" : armed ? "Tap again to delete all data" : "Delete all data"}
        description="Remove everything on this device; settings stay"
        onPress={() => {
          if (!armed) {
            setArmed(true);
            return;
          }
          void run();
        }}
        disabled={busy}
        destructive
        keepOpen
      />
      {result ? (
        <AppText fontSize={12} lineHeight={16} color={palette.verdigrisLt} layout={{ marginTop: 4 }}>
          {result}
        </AppText>
      ) : null}
      {error ? (
        <AppText fontSize={12} lineHeight={16} color={palette.ember} layout={{ marginTop: 4 }}>
          {error}
        </AppText>
      ) : null}
    </View>
  );
}
