// TEMPORARY dev-only tools for the phone -> server seed flow. Renders nothing in release builds.
// The resets need the server running with AUTH_DEV_USER_HEADER=1 (they 404 otherwise).
import { DevToolRow } from "@/components/dev/dev-tools";
import { haptic } from "@/constants/motion";
import { saveServerOverwriteSnapshot } from "@/services/backup";
import { ensureAccountActivated, refreshServerMirror } from "@/services/server-export";
import {
  devResetSeedFlag,
  devResetServerData,
  downloadServerExport,
  runReplaceImport,
} from "@/services/server-import";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Alert } from "react-native";

/** Delete-all + flag-reset + seed-again flow for retrying the one-time phone -> server seed. */
export function ServerDevTools() {
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);

  if (!__DEV__) return null;

  const run = async (what: string, fn: () => Promise<string>) => {
    if (busy) return;
    setBusy(true);
    try {
      const message = await fn();
      await queryClient.invalidateQueries();
      haptic.success();
      Alert.alert(what, message);
    } catch (err: any) {
      haptic.error();
      Alert.alert(`${what} failed`, err?.message ?? "Unknown error");
    } finally {
      setBusy(false);
    }
  };

  const confirm = (title: string, body: string, action: string, fn: () => Promise<string>) =>
    Alert.alert(title, body, [
      { text: "Cancel", style: "cancel" },
      { text: action, style: "destructive", onPress: () => run(title, fn) },
    ]);

  const seed = () =>
    confirm(
      "Seed server from this phone?",
      "Replaces ALL server data for this account with this phone's data (a copy of the server's current data is saved on this phone first). Needs the seed flag reset (below) if already seeded.",
      "Seed",
      async () => {
        const report = await runReplaceImport(async () => saveServerOverwriteSnapshot(await downloadServerExport()));
        await ensureAccountActivated().catch(() => false);
        await refreshServerMirror().catch(() => {});
        return `Server replaced from this phone. Previous server data saved as ${report.safetyFile}.`;
      },
    );

  const deleteAll = () =>
    confirm(
      "Delete all server data?",
      "Deletes every row of this account on the server (accounts, transactions, files and the seed flag). This phone's data is not touched. Can't be undone.",
      "Delete all",
      async () => {
        const r = await devResetServerData();
        const total = Object.values(r.deleted ?? {}).reduce((a, b) => a + b, 0);
        return `Deleted ${total} server rows. Run Seed to push this phone's data.`;
      },
    );

  const resetFlag = () =>
    confirm(
      "Reset seed flag to 0?",
      "Clears the one-time seed flag on the server so Replace can be tried again. Server data itself is kept.",
      "Reset flag",
      async () => {
        await devResetSeedFlag();
        return "Seed flag cleared. The Replace/Seed buttons are available again.";
      },
    );

  return (
    <>
      <DevToolRow
        icon="cloud-upload-outline"
        label="Seed server from this phone"
        description="One-time replace push (needs flag at 0)"
        onPress={seed}
        disabled={busy}
      />
      <DevToolRow
        icon="trash-outline"
        label="Delete all server data"
        description="Wipe this account on the server + seed flag"
        onPress={deleteAll}
        disabled={busy}
        destructive
      />
      <DevToolRow
        icon="refresh-outline"
        label="Reset seed flag to 0"
        description="Allow the seed push again (keeps server data)"
        onPress={resetFlag}
        disabled={busy}
        destructive
      />
    </>
  );
}
