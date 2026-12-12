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
 *
 * On return to the foreground it also drains any background tasks whose
 * native periodic workers fired while the app was closed
 * (`drainPendingBackgroundTasks` — NitroUI has no headless JS runtime, so
 * that work can only run here in the foreground).
 */
import { useEffect } from "react";
import { addAppStateListener } from "@/platform/app-state";
import { drainPendingBackgroundTasks } from "@/platform/background-tasks";
import { backupNow } from "@/services/backup";
import { shouldBackupNow } from "@/services/backup-background-task";

// After a failed attempt, don't retry on every app switch — `last_backup_at`
// is only updated on success, so without this a persistent failure (no
// network, Drive auth expired) would retry each time the app is backgrounded.
const MIN_MS_BETWEEN_ATTEMPTS = 15 * 60 * 1000;

let running = false;
let lastAttemptAt = 0;

async function maybeBackup(): Promise<void> {
  if (running) return;
  if (Date.now() - lastAttemptAt < MIN_MS_BETWEEN_ATTEMPTS) return;
  running = true;
  try {
    if (!(await shouldBackupNow())) return;
    lastAttemptAt = Date.now();
    await backupNow();
  } catch (err) {
    console.warn("Backup on leaving the app failed", err);
  } finally {
    running = false;
  }
}

export function BackupForegroundSync() {
  useEffect(() => {
    const subscription = addAppStateListener((state) => {
      if (state === "background") {
        void maybeBackup();
      } else if (state === "active") {
        drainPendingBackgroundTasks().catch((err) =>
          console.warn("Failed to drain pending background tasks", err),
        );
      }
    });
    return () => subscription.remove();
  }, []);

  return null;
}
