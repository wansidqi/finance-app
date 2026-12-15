// TEMPORARY dev-only tools for the phone -> server seed flow. Renders nothing in release builds.
// The resets need the server running with AUTH_DEV_USER_HEADER=1 (they 404 otherwise).
import { View } from "nitro-ui-renderer";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { AppText } from "@/components/silver/app-text";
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
import { palette } from "@/constants/palette";

type Action = "seed" | "delete" | "flag";

/** Delete-all + flag-reset + seed-again flow for retrying the one-time phone -> server seed. */
export function ServerDevTools() {
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState<Action | null>(null);
  const [armed, setArmed] = useState<Action | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!__DEV__) return null;

  const run = async (what: string, fn: () => Promise<string>) => {
    if (busy) return;
    setBusy(what as Action);
    setError(null);
    setResult(null);
    try {
      const message = await fn();
      await queryClient.invalidateQueries();
      haptic.success();
      setResult(message);
    } catch (err: any) {
      haptic.error();
      setError(err?.message ?? "Unknown error");
    } finally {
      setBusy(null);
      setArmed(null);
    }
  };

  const press = (action: Action, fn: () => Promise<string>) => {
    if (busy) return;
    if (armed !== action) {
      setArmed(action);
      return;
    }
    void run(action, fn);
  };

  const seed = () =>
    press("seed", async () => {
      const report = await runReplaceImport(async () => saveServerOverwriteSnapshot(await downloadServerExport()));
      await ensureAccountActivated().catch(() => false);
      await refreshServerMirror().catch(() => {});
      return `Server replaced from this phone. Previous server data saved as ${report.safetyFile}.`;
    });

  const deleteAll = () =>
    press("delete", async () => {
      const r = await devResetServerData();
      const total = Object.values(r.deleted ?? {}).reduce((a, b) => a + b, 0);
      return `Deleted ${total} server rows. Run Seed to push this phone's data.`;
    });

  const resetFlag = () =>
    press("flag", async () => {
      await devResetSeedFlag();
      return "Seed flag cleared. The Replace/Seed buttons are available again.";
    });

  return (
    <View>
      <DevToolRow
        icon="cloud-upload-outline"
        label={busy === "seed" ? "Seeding…" : armed === "seed" ? "Tap again to seed server" : "Seed server from this phone"}
        description={
          armed === "seed"
            ? "Replaces ALL server data with this phone's (previous data saved on this phone first)"
            : "One-time replace push (needs flag at 0)"
        }
        onPress={seed}
        disabled={busy != null}
        keepOpen
      />
      <DevToolRow
        icon="trash-outline"
        label={busy === "delete" ? "Deleting…" : armed === "delete" ? "Tap again to delete all server data" : "Delete all server data"}
        description={
          armed === "delete"
            ? "Deletes every row of this account on the server. This phone is not touched. Can't be undone."
            : "Wipe this account on the server + seed flag"
        }
        onPress={deleteAll}
        disabled={busy != null}
        destructive
        keepOpen
      />
      <DevToolRow
        icon="refresh-outline"
        label={busy === "flag" ? "Resetting…" : armed === "flag" ? "Tap again to reset seed flag" : "Reset seed flag to 0"}
        description={
          armed === "flag"
            ? "Clears the seed flag so Replace can be tried again. Server data itself is kept."
            : "Allow the seed push again (keeps server data)"
        }
        onPress={resetFlag}
        disabled={busy != null}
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
