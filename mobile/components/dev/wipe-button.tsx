// TEMPORARY dev-only button that deletes all user data. Renders nothing in release builds.
import { DevToolRow } from "@/components/dev/dev-tools";
import { haptic } from "@/constants/motion";
import { wipeAllData } from "@/local/dev-seed";
import { ackQueue, peekQueue } from "@/modules/transaction-capture";
import { syncReminderNotifications } from "@/services/reminder-notifications";
import { syncZakatReminders } from "@/services/zakat-notifications";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Alert } from "react-native";

/** Deletes every account, transaction, liability, goal, reminder, receipt and document on this device. */
export function WipeButton() {
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);

  if (!__DEV__) return null;

  const run = async () => {
    if (busy) return;
    setBusy(true);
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
      Alert.alert("All data deleted", `Removed ${rows} rows. Settings were kept.`);
    } catch (err: any) {
      haptic.error();
      Alert.alert("Delete failed", err?.message ?? "Unknown error");
    } finally {
      setBusy(false);
    }
  };

  const confirm = () =>
    Alert.alert(
      "Delete all data?",
      "Removes every account, transaction, liability, goal, reminder, receipt and document on this device. Settings stay. This can't be undone (dev only).",
      [
        { text: "Cancel", style: "cancel" },
        { text: "Delete all", style: "destructive", onPress: run },
      ],
    );

  return (
    <DevToolRow
      icon="trash-outline"
      label="Delete all data"
      description="Remove everything on this device; settings stay"
      onPress={confirm}
      disabled={busy}
      destructive
    />
  );
}
