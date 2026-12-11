import { ensureSeededServerMode, refreshServerMirror } from "@/services/server-export";
import { onServerSessionChange } from "@/local/server-session";
import { useEffect } from "react";
import { AppState } from "react-native";

/**
 * Seeded installs are server-first: on launch, sign-in and every return to the
 * foreground, make sure a seeded account is in Server mode, then keep this
 * phone's SQLite mirror fresh (services/server-export.ts) so offline reads can
 * fall back to it. Unseeded installs are left in device mode (their local data
 * still needs the one-time seed push).
 */
export function ServerMirrorSync() {
  useEffect(() => {
    let live = true;
    const kick = async () => {
      if (!(await ensureSeededServerMode().catch(() => false))) return;
      if (live) await refreshServerMirror().catch(() => {});
    };
    kick();
    const offSession = onServerSessionChange((s) => {
      if (s) kick();
    });
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") kick();
    });
    return () => {
      live = false;
      offSession();
      subscription.remove();
    };
  }, []);

  return null;
}
