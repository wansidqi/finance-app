import { MALAYSIA_STATE_LABELS } from "@/interface/nisab-state";
import { getLastNotifiedNisab, recordNotifiedNisab, ResolvedNisab } from "@/local/nisab-resolver";
import * as Notifications from "@/platform/notifications";
import { ensureAndroidChannel, ensureNotificationPermissions } from "./notifications-core";

const ANDROID_CHANNEL_ID = "zakat-nisab-updates";
const NOTIFICATION_IDENTIFIER = "zakat-nisab-updated";

async function ensureChannel() {
  await ensureAndroidChannel({ id: ANDROID_CHANNEL_ID, name: "Zakat Nisab Updates", color: "#10b981" });
}

function describe(nisabRM: number, source: ResolvedNisab["source"]): string {
  const amount = `RM${nisabRM.toLocaleString()}`;
  if (source.kind === "state") {
    return `${amount}, based on ${MALAYSIA_STATE_LABELS[source.state]}'s official rate`;
  }
  if (source.kind === "ai_fallback") {
    return `${amount}, based on an AI-summarized rate for ${MALAYSIA_STATE_LABELS[source.state]}`;
  }
  return `${amount}, based on PPZ-MAIWP's published rate`;
}

/**
 * Fires a local notification when the resolved nisab differs from what the
 * user was last notified about, so this is safe to call from every global
 * sync pass (foreground on app open, or the periodic background task)
 * without spamming a repeat alert for an unchanged figure. The very first
 * time this runs (no prior baseline recorded), it just establishes the
 * baseline silently — a brand-new install shouldn't announce "nisab
 * changed" for a figure the user has never seen before.
 */
export async function notifyIfNisabChanged(resolved: ResolvedNisab): Promise<void> {
  // Nothing to compare or announce when nisab is currently unavailable —
  // don't record this as a "last notified" state either, so the next
  // successful resolution is always treated as fresh news once it returns.
  if (resolved.nisabRM === null) return;
  const nisabRM = resolved.nisabRM;

  const last = await getLastNotifiedNisab();
  const currentState =
    resolved.source.kind === "state" || resolved.source.kind === "ai_fallback" ? resolved.source.state : null;

  const unchanged =
    last !== null &&
    last.nisabRM === nisabRM &&
    last.sourceKind === resolved.source.kind &&
    last.sourceState === currentState;

  if (unchanged) return;

  if (last !== null) {
    const granted = await ensureNotificationPermissions();
    if (granted) {
      await ensureChannel();
      await Notifications.scheduleNotificationAsync({
        identifier: NOTIFICATION_IDENTIFIER,
        content: {
          title: "Zakat Nisab Updated",
          body: `Your Zakat nisab is now ${describe(nisabRM, resolved.source)}.`,
          sound: true,
        },
        trigger: null,
      });
    }
  }

  await recordNotifiedNisab(resolved);
}
