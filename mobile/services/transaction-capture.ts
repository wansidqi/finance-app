import { TransactionInterface } from "@/interface/transaction";
import { getCaptureRulesForAccount, getLinkableAccounts, learnAccountRule } from "@/local/capture-account-service";
import { parseCapturedEvent } from "@/local/capture-parser";
import { linkWaitingCaptures, recordCapture } from "@/local/capture-recorder";
import { isServerMode } from "@/local/data-source";
import * as remoteCapture from "@/local/remote/capture";
import { asFakeBankAlert } from "@/local/dev-capture-samples";
import { ackQueue, peekQueue } from "@/modules/transaction-capture";
import { useQuery } from "@tanstack/react-query";

export const LINKABLE_ACCOUNTS_KEY = ["assets/linkable-accounts"];

let running: Promise<number> | null = null;

/**
 * Records the payments the native side captured (Android alerts, iOS
 * shortcut runs) as transactions. Each is removed from the native queue only
 * once it has been recorded or judged not a payment, so nothing is lost if
 * the app is killed midway. Returns how many transactions were recorded or linked.
 *
 * Server mode: the raw alert is POSTed to /api/capture/events and the server
 * parses/records it (the native queue is the offline queue — a failed POST
 * leaves the event queued for the next sync, and a retry after a lost ack
 * dedupes server-side by fingerprint). Every status (recorded/skipped/
 * unreadable) is a terminal server decision, so the event is acked. Device
 * mode parses and records locally as before. Mode is re-checked per event so
 * a mid-drain switch to Server applies to the rest of the batch.
 */
export function ingestCapturedEvents(): Promise<number> {
  if (!running) {
    running = (async () => {
      // Payments captured before there was an account to put them in.
      let recorded = await linkWaitingCaptures();
      const failed = new Set<string>();
      // Alerts that land while a batch is being recorded are picked up by the next pass.
      for (let pass = 0; pass < 5; pass++) {
        const events = peekQueue().filter((e) => !failed.has(e.id));
        if (events.length === 0) break;
        const handled: string[] = [];
        // Oldest first, so a transfer's second half finds its first half.
        for (const event of [...events].sort((a, b) => a.postedAt - b.postedAt)) {
          try {
            const alert = asFakeBankAlert(event);
            if (isServerMode()) {
              const res = await remoteCapture.ingestEvent(alert);
              if (res.status === "recorded") recorded++;
            } else {
              const parsed = parseCapturedEvent(alert);
              if (parsed && (await recordCapture(event.source, parsed))) recorded++;
            }
            handled.push(event.id);
          } catch (err) {
            // Leave it queued; the next sync tries again.
            failed.add(event.id);
            console.warn("Failed to record captured payment", err);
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
