import { TransactionInterface } from "@/interface/transaction";
import { getCaptureRulesForAccount, getLinkableAccounts, learnAccountRule } from "@/local/capture-account-service";
import * as remoteCapture from "@/local/remote/capture";
import { asFakeBankAlert } from "@/local/dev-capture-samples";
import { ackQueue, peekQueue } from "@/transaction-capture";
import { isOfflineError } from "@/local/remote/offline";
import { useQuery } from "@tanstack/react-query";

export const LINKABLE_ACCOUNTS_KEY = ["assets/linkable-accounts"];

let running: Promise<number> | null = null;

/**
 * Records the payments the native side captured (Android alerts, iOS
 * shortcut runs) as transactions. Each is removed from the native queue only
 * once it has been recorded or judged not a payment, so nothing is lost if
 * the app is killed midway. Returns how many transactions were recorded or linked.
 *
 * Server-only (retirement phase 2b chunk 3): the raw alert is POSTed to
 * /api/capture/events and the server owns parsing, classification,
 * account-matching and linkWaiting. The native queue is the offline queue —
 * a failed POST leaves the event queued for the next sync, and a retry after
 * a lost ack dedupes server-side by fingerprint. Every status (recorded/
 * skipped/unreadable) is a terminal server decision, so the event is acked.
 *
 * Behavioural consequence (accepted): alerts captured while signed out or
 * offline are deferred, not recorded on-device — they stay in the native
 * queue (not acked) and are ingested on the next sync after sign-in. A failed
 * link-waiting call aborts the drain the same way, leaving the queue intact.
 */
export function ingestCapturedEvents(): Promise<number> {
  if (!running) {
    running = (async () => {
      // Payments captured before there was an account to put them in.
      let recorded = await remoteCapture.linkWaitingCaptures();
      const failed = new Set<string>();
      // Alerts that land while a batch is being recorded are picked up by the next pass.
      for (let pass = 0; pass < 5; pass++) {
        const events = peekQueue().filter((e) => !failed.has(e.id));
        if (events.length === 0) break;
        const handled: string[] = [];
        // Oldest first, so a transfer's second half finds its first half.
        for (const event of [...events].sort((a, b) => a.postedAt - b.postedAt)) {
          try {
            const res = await remoteCapture.ingestEvent(asFakeBankAlert(event));
            if (res.status === "recorded") recorded++;
            handled.push(event.id);
          } catch (err) {
            // Leave it queued; the next sync tries again. Offline (status 0)
            // failures are the designed deferral — stay silent for those.
            failed.add(event.id);
            if (!isOfflineError(err)) console.warn("Failed to record captured payment", err);
          }
        }
        ackQueue(handled);
      }
      return recorded;
    })().finally(() => {
      running = null;
    });
  }
  return running;
}

/** Cash allocations a transaction can be linked to. */
export const useAccountCaptureRules = (assetId: number) =>
  useQuery({
    queryKey: ["assets/capture-rules", assetId],
    queryFn: () => getCaptureRulesForAccount(assetId),
  });

export const useLinkableAccounts = () =>
  useQuery({ queryKey: LINKABLE_ACCOUNTS_KEY, queryFn: getLinkableAccounts });

/**
 * Called after the user saves a captured transaction with an account: remember
 * that account for this app + card, so its next alerts go there.
 */
export async function learnFromLinkedTransaction(txn: TransactionInterface | null): Promise<void> {
  if (!txn?.capture_app || txn.allocation_id == null) return;
  try {
    await learnAccountRule(txn.capture_app, txn.capture_hint, txn.allocation_id);
  } catch (err) {
    // Best-effort (same as the ui-settings setters): the transaction is already
    // saved; a missed rule is simply re-taught by the next link of a captured txn.
    console.warn("Failed to learn capture account rule", err);
  }
}
