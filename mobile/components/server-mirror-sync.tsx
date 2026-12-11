import { ensureSeededServerMode, refreshServerMirror } from "@/services/server-export";
import { checkApiVersion } from "@/local/api-version";
import { onServerSessionChange } from "@/local/server-session";
import { useEffect } from "react";
import { AppState } from "react-native";

/**
 * Seeded installs are server-first: on launch, sign-in and every return to the
 * foreground, make sure a seeded account is in Server mode, then keep this
 * phone's SQLite mirror fresh (services/server-export.ts) so offline reads can
 * fall back to it. Phase 2a: a signed-in, unseeded account with no local user
 * data auto-activates into Server mode on these same kicks; unseeded installs
 * WITH local data are left in device mode (their data still needs the guided
 * one-time seed push via Backup).
 */
export function ServerMirrorSync() {
  useEffect(() => {
    let live = true;
    const kick = async () => {
      // Advisory version probe (local/api-version.ts): fire-and-forget, never blocks the mirror.
      void checkApiVersion();
      if (!(await ensureSeededServerMode().catch(() => false))) return;
      if (live) await refreshServerMirror().catch(() => {});
    };
    // Defer the cold-launch kick a few seconds so the mirror pull/outbox flush
    // don't compete with the first screen loads; foreground/sign-in kicks stay immediate.
    const initial = setTimeout(kick, 3000);
    const offSession = onServerSessionChange((s) => {
      if (s) kick();
    });
    const subscription = AppState.addEventListener("change", (state) => {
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
