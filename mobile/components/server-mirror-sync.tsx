import { registerThisDevice } from "@/services/device-registration";
import { ensureAccountActivated, refreshServerMirror } from "@/services/server-export";
import { checkApiVersion } from "@/local/api-version";
import { onServerSessionChange } from "@/local/server-session";
import { useEffect } from "react";
import { AppState } from "react-native";

/**
 * The app is server-first: on launch, sign-in and every return to the
 * foreground, make sure the signed-in account is activated (seeded — or a
 * newcomer with no local data, auto-activated), then keep this phone's SQLite
 * mirror fresh (services/server-export.ts) so offline reads can fall back to
 * it. Unseeded installs WITH local data are left alone (their data still needs
 * the guided one-time seed push via Backup).
 */
export function ServerMirrorSync() {
  useEffect(() => {
    let live = true;
    const kick = async () => {
      // Advisory version probe (local/api-version.ts): fire-and-forget, never blocks the mirror.
      void checkApiVersion();
      if (!(await ensureAccountActivated().catch(() => false))) return;
      // Register this device for the reminder-notification owner election
      // (services/device-registration.ts): fire-and-forget alongside the
      // mirror refresh — it never throws and must not block the refresh.
      // This kick also runs on sign-in (onServerSessionChange below), so
      // registration happens there too, not just on launch/foreground.
      void registerThisDevice().catch(() => {});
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
