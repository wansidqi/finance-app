// TEMPORARY dev-only tool for wiping this account's server data. Renders nothing in release builds.
// (The phone -> server seed push that used to live here is retired — the server is master.)
import { View } from "nitro-ui-renderer";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { AppText } from "@/components/silver/app-text";
import { DevToolRow } from "@/components/dev/dev-tools";
import { haptic } from "@/constants/motion";
import { devResetServerData } from "@/services/server-import";
import { palette } from "@/constants/palette";

/** Delete-all server data for retrying fresh-install activation/mirror pulls. */
export function ServerDevTools() {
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
      const r = await devResetServerData();
      const total = Object.values(r.deleted ?? {}).reduce((a, b) => a + b, 0);
      await queryClient.invalidateQueries();
      haptic.success();
      setResult(`Deleted ${total} server rows.`);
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
        label={busy ? "Deleting…" : armed ? "Tap again to delete all server data" : "Delete all server data"}
        description={
          armed
            ? "Deletes every row of this account on the server (accounts, transactions, files and the seed flag). This phone's data is not touched. Can't be undone."
            : "Wipe this account on the server + seed flag (dev only)"
        }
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
