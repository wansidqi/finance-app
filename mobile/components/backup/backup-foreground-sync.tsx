import { backupNow } from "@/services/backup";
import { shouldBackupNow } from "@/services/backup-background-task";
import { useEffect } from "react";
import { AppState } from "react-native";

// After a failed attempt, don't retry on every app switch — `last_backup_at`
// is only updated on success, so without this a persistent failure (no
// network, Drive auth expired) would retry each time the app is backgrounded.
const MIN_MS_BETWEEN_ATTEMPTS = 15 * 60 * 1000;

/**
 * Catches up on a missed automatic backup when the user leaves the app,
 * independent of whether they ever open the Backup & Restore screen.
 *
 * The OS-scheduled background task (`registerBackupBackgroundTask`) is only
 * a best-effort floor — Android Doze/App Standby and iOS's BGTaskScheduler
 * can defer or skip it for a day or more, especially right after install.
 * Leaving the app is the best moment to back up: the user's edits have just
 * stopped, and the heavy snapshot/encrypt/upload never competes with the
 * screen they're looking at (it used to run at cold launch and slow it down).
 * Same overdue check as the background task, so it stays a no-op when a
 * recent backup exists.
 */
export function BackupForegroundSync() {
  useEffect(() => {
    let running = false;
    let lastAttemptAt = 0;

    const subscription = AppState.addEventListener("change", (state) => {
      if (state !== "background" || running) return;
      if (Date.now() - lastAttemptAt < MIN_MS_BETWEEN_ATTEMPTS) return;

      running = true;
      (async () => {
        if (!(await shouldBackupNow())) return;
        lastAttemptAt = Date.now();
        await backupNow();
      })()
        .catch((err) => console.warn("Backup on leaving the app failed", err))
        .finally(() => {
          running = false;
        });
    });

    return () => subscription.remove();
  }, []);

  return null;
}
