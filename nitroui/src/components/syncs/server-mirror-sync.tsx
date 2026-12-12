import { useEffect } from "react";
import { checkApiVersion } from "@/local/api-version";
import { onServerSessionChange } from "@/local/server-session";
import { ensureAccountActivated, refreshServerMirror } from "@/services/server-export";
import { addAppStateListener } from "@/platform/app-state";

/**
 * The app is server-first: on launch and on sign-in, make sure the
 * signed-in account is activated (seeded — or a newcomer with no local
 * data, auto-activated), then keep this phone's SQLite mirror fresh
 * (services/server-export.ts) so offline reads can fall back to it.
 * Unseeded installs WITH local data are left alone (their data still needs
 * the guided one-time seed push via Backup).
 *
 * Also kicks on every return to the foreground (`AppState` "active"),
 * immediately (only the cold-launch kick is deferred).
 */
export function ServerMirrorSync() {
  useEffect(() => {
    let live = true;
    const kick = async () => {
      // Advisory version probe (local/api-version.ts): fire-and-forget, never blocks the mirror.
      void checkApiVersion();
      if (!(await ensureAccountActivated().catch(() => false))) return;
      if (live) await refreshServerMirror().catch(() => {});
    };
    // Defer the cold-launch kick a few seconds so the mirror pull/outbox flush
    // don't compete with the first screen loads; sign-in kicks stay immediate.
    const initial = setTimeout(kick, 3000);
    const offSession = onServerSessionChange((s) => {
      if (s) kick();
    });
    const subscription = addAppStateListener((state) => {
      if (state === "active") kick();
    });
    return () => {
      live = false;
      clearTimeout(initial);
      offSession();
      subscription.remove();
    };
  }, []);

  return null;
}
